// Provider layer, the same contract as Quadra's lib/ai: every generation backend implements
//   streamResponse({ system, messages, maxOutputTokens, temperature }, signal) -> async iterable of { type:'text', text } | { type:'done', model, inputTokens, outputTokens, refused }
// so the answer engine never depends on a vendor. Backends: Anthropic (Claude), OpenAI-compatible (OpenAI, Ollama, LM Studio, vLLM), Gemini and Groq
// (both via their OpenAI-compatible endpoints), and "none" (retrieval-only). Plain fetch, no SDKs.
// A small key pool (a simplified version of Quadra's) spreads load over several keys and parks a key that is rate limited, out of quota or rejected.
const { PROVIDERS } = require('./config');

class AIUnavailable extends Error { constructor(msg, kind = 'busy') { super(msg); this.name = 'AIUnavailable'; this.kind = kind; } }

// ---- turn an HTTP failure into "what should the pool do with this key" ----
function classify(status, bodyText, retryAfterSec) {
  const t = String(bodyText || '').toLowerCase();
  if (status === 401 || status === 403) return { kind: 'auth', cooldownMs: 6 * 3600e3 };
  if (status === 402 || /insufficient_quota|exceeded your current quota|credit balance|billing/.test(t)) return { kind: 'quota', cooldownMs: 3600e3 };
  if (status === 429) return { kind: 'rate_limit', cooldownMs: Math.min(300e3, Math.max(5e3, (retryAfterSec || 30) * 1000)) };
  if (status >= 500 || status === 408 || status === 529) return { kind: 'server', cooldownMs: 10e3 };
  return { kind: 'bad_request', cooldownMs: 0 };
}
class HttpFail extends Error { constructor(status, body, retryAfter) { super(`HTTP ${status}`); this.status = status; this.body = body; this.info = classify(status, body, retryAfter); } }

// ---- server-sent events reader ----
async function* sse(res, signal) {
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    if (signal && signal.aborted) return;
    buf += dec.decode(chunk, { stream: true });
    let i;
    while ((i = buf.search(/\r?\n\r?\n/)) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i).replace(/^\r?\n\r?\n/, '');
      let event = '', data = '';
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (data) yield { event, data };
    }
  }
}

async function post(url, headers, body, signal, fetchImpl) {
  let res;
  try { res = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal }); }
  catch (e) { if (e && e.name === 'AbortError') throw e; throw new HttpFail(503, String(e && e.message || e)); }
  if (!res.ok) throw new HttpFail(res.status, await res.text().catch(() => ''), +res.headers.get('retry-after') || 0);
  return res;
}

// ---- backends ----
async function* anthropicStream(cfg, key, req, signal, f) {
  const res = await post(`${cfg.base}/v1/messages`, { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, {
    model: cfg.model, max_tokens: req.maxOutputTokens, system: req.system, messages: req.messages, stream: true,
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
  }, signal, f);
  let inT, outT, refused = false;
  for await (const { data } of sse(res, signal)) {
    let j; try { j = JSON.parse(data); } catch { continue; }
    if (j.type === 'content_block_delta' && j.delta && j.delta.type === 'text_delta') yield { type: 'text', text: j.delta.text };
    else if (j.type === 'message_start' && j.message && j.message.usage) inT = j.message.usage.input_tokens;
    else if (j.type === 'message_delta') { if (j.usage) outT = j.usage.output_tokens; if (j.delta && j.delta.stop_reason === 'refusal') refused = true; }
    else if (j.type === 'error') throw new HttpFail(j.error && j.error.type === 'overloaded_error' ? 529 : 500, data);
  }
  yield { type: 'done', model: cfg.model, inputTokens: inT, outputTokens: outT, refused };
}
async function* openaiStream(cfg, key, req, signal, f) {
  const res = await post(`${cfg.base}/chat/completions`, key ? { Authorization: `Bearer ${key}` } : {}, {
    model: cfg.model, stream: true, stream_options: { include_usage: true }, max_tokens: req.maxOutputTokens,
    ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
    messages: [{ role: 'system', content: req.system }, ...req.messages],
  }, signal, f);
  let inT, outT;
  for await (const { data } of sse(res, signal)) {
    if (data === '[DONE]') break;
    let j; try { j = JSON.parse(data); } catch { continue; }
    const d = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
    if (d) yield { type: 'text', text: d };
    if (j.usage) { inT = j.usage.prompt_tokens; outT = j.usage.completion_tokens; }
  }
  yield { type: 'done', model: cfg.model, inputTokens: inT, outputTokens: outT };
}
async function openaiEmbed(cfg, key, texts, f) {
  const res = await post(`${cfg.base}/embeddings`, key ? { Authorization: `Bearer ${key}` } : {}, { model: cfg.embedding_model, input: texts }, undefined, f);
  const j = await res.json();
  return (j.data || []).sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

function createProvider(config, { fetchImpl = fetch } = {}) {
  const parked = new Map(); // key -> { until, kind }
  let turn = 0;
  let lastFailure = null; // { at, status, kind, detail }: shown to the admin by "Test the connection", never to visitors

  async function resolve() {
    const s = await config.load();
    const meta = PROVIDERS[s.provider] || PROVIDERS.none;
    const cfg = { id: s.provider, model: s.model || meta.model, base: (s.base_url || meta.base || '').replace(/\/+$/, ''), embedding_model: s.embedding_model };
    const keys = s.provider === 'none' ? [] : await config.keysFor(s.provider);
    // A hosted provider needs a key; a local OpenAI-compatible server (Ollama, LM Studio) only needs an address.
    const available = s.provider !== 'none' && (keys.length > 0 || (!meta.needsKey && !!s.base_url));
    return { cfg, keys, available, settings: s };
  }
  const live = (keys) => { const now = Date.now(); return keys.filter((k) => !(parked.get(k) && parked.get(k).until > now)); };

  // Try each usable key once (rotating the start so load spreads out). Failing over is only possible before the first word is sent.
  async function* stream(req, signal) {
    const { cfg, keys, available } = await resolve();
    if (!available) throw new AIUnavailable('No AI model is configured', 'none');
    const pool = keys.length ? live(keys) : [''];
    if (!pool.length) throw new AIUnavailable('The assistant is busy right now. Please try again in a minute.', 'busy');
    const start = turn++ % pool.length;
    let lastFail = null;
    for (let n = 0; n < pool.length; n++) {
      const key = pool[(start + n) % pool.length];
      let started = false;
      try {
        const gen = cfg.id === 'anthropic' ? anthropicStream(cfg, key, req, signal, fetchImpl) : openaiStream(cfg, key, req, signal, fetchImpl);
        for await (const ev of gen) { started = started || ev.type === 'text'; yield ev; }
        return;
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        if (started) throw e;
        if (e instanceof HttpFail) {
          lastFail = e; lastFailure = { at: new Date().toISOString(), status: e.status, kind: e.info.kind, detail: String(e.body || e.message).slice(0, 300) };
          if (key && e.info.cooldownMs) parked.set(key, { until: Date.now() + e.info.cooldownMs, kind: e.info.kind });
          if (e.info.kind === 'bad_request') { console.error('[ai] the model rejected the request:', e.status, String(e.body).slice(0, 200)); throw new AIUnavailable('The assistant could not process that request.', 'bad_request'); }
          continue;
        }
        throw e;
      }
    }
    const kind = lastFail ? lastFail.info.kind : 'busy';
    console.error('[ai] every key failed:', kind, lastFail && lastFail.status);
    throw new AIUnavailable(kind === 'auth' ? 'The assistant is not set up correctly right now.' : 'The assistant is busy right now. Please try again in a minute.', kind);
  }

  async function embed(texts) {
    const { cfg, keys, available, settings } = await resolve();
    if (!available || !settings.embedding_model || !PROVIDERS[cfg.id].embeddings) return null;
    const pool = keys.length ? live(keys) : [''];
    for (const key of pool) {
      try { return await openaiEmbed(cfg, key, texts, fetchImpl); }
      catch (e) { if (e instanceof HttpFail && key && e.info.cooldownMs) parked.set(key, { until: Date.now() + e.info.cooldownMs, kind: e.info.kind }); }
    }
    return null; // embeddings are optional: retrieval falls back to keywords
  }

  async function status() {
    const r = await resolve();
    const now = Date.now();
    return { provider: r.cfg.id, model: r.cfg.model, available: r.available, keys: r.keys.length, parked: r.keys.filter((k) => parked.get(k) && parked.get(k).until > now).length, embeddings: !!(r.settings.embedding_model && PROVIDERS[r.cfg.id].embeddings) };
  }
  const unpark = () => parked.clear();
  return { stream, embed, status, resolve, unpark, lastFailure: () => lastFailure };
}

module.exports = { createProvider, AIUnavailable };
