// Assistant settings (stored in the database, edited from Admin -> Assistant) and API keys.
// Keys can come from the Environment (AI_KEY_1..AI_KEY_6, or ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY / GROQ_API_KEY)
// and/or be pasted in Admin -> Assistant. Pasted keys are write-only: they are encrypted with the server's session secret
// before they are stored, and only a masked tail is ever shown again. No key is ever sent to a browser.
const crypto = require('crypto');

const PROVIDERS = {
  anthropic: { label: 'Anthropic (Claude)', model: 'claude-haiku-5-5', base: 'https://api.anthropic.com', needsKey: true, embeddings: false },
  'openai-compatible': { label: 'OpenAI or compatible (Ollama, LM Studio, vLLM)', model: 'gpt-4.1-mini', base: 'https://api.openai.com/v1', needsKey: false, embeddings: true },
  gemini: { label: 'Google Gemini', model: 'gemini-2.5-flash', base: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, embeddings: true },
  groq: { label: 'Groq', model: 'llama-3.3-70b-versatile', base: 'https://api.groq.com/openai/v1', needsKey: true, embeddings: false },
  none: { label: 'No model (answers quoted from the documents)', model: 'retrieval-only', base: '', needsKey: false, embeddings: false },
};
const ENV_KEY = { anthropic: 'ANTHROPIC_API_KEY', 'openai-compatible': 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', groq: 'GROQ_API_KEY' };

const DEFAULTS = {
  enabled: true,
  name: 'Geek Room Assistant',
  provider: 'none',
  model: '', base_url: '', embedding_model: '',
  intro: 'Hi! Ask me about Geek Room: events, projects, members, how to join and what is coming up.',
  starters: ['What events are coming up?', 'How do I join Geek Room?', 'Who runs the club?', 'What projects have members built?'],
  about: 'Geek Room is the BVIMR campus chapter for builders, designers and tinkerers. Members build projects, run workshops, hackathons and design sessions, and learn together. The club has office bearers (President, Vice President, General Secretary), an Editor, and three departments: Technical, Designing and Social Media, each with a head and members.',
  contact: '',
  not_found: "I couldn't find that in the approved Geek Room information I have. Please ask a Geek Room member or use the contact details on the website.",
  members_enabled: true, // members who are logged in can also get answers from documents marked "Members only"
  site_knowledge: { about: true, events: true, projects: true, members: true, news: true },
  limits: { ip_per_min: 8, ip_per_day: 60, member_per_min: 16, member_per_day: 200, global_per_day: 3000, concurrent: 4 },
  moderation: { enabled: true, strictness: 'standard', blocked: [] },
  log_chats: true,
  retention_days: 30,
};

const int = (v, lo, hi, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const str = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const bool = (v, d) => (v === undefined ? d : v === true || v === 'true' || v === 1);

// Cleans whatever the admin sent into a complete, safe settings object.
function normalise(inp = {}, base = DEFAULTS) {
  const o = { ...base, ...inp };
  const provider = Object.prototype.hasOwnProperty.call(PROVIDERS, o.provider) ? o.provider : 'none';
  let baseUrl = str(o.base_url, 200);
  if (baseUrl) { try { const u = new URL(baseUrl); if (!/^https?:$/.test(u.protocol)) throw 0; baseUrl = u.toString().replace(/\/+$/, ''); } catch { throw Object.assign(new Error('Server address must be a web address like https://… or http://localhost:11434/v1'), { vErr: true }); } }
  const L = { ...DEFAULTS.limits, ...(o.limits || {}) };
  const M = { ...DEFAULTS.moderation, ...(o.moderation || {}) };
  const SK = { ...DEFAULTS.site_knowledge, ...(o.site_knowledge || {}) };
  const starters = (Array.isArray(o.starters) ? o.starters : String(o.starters || '').split('\n')).map((s) => str(s, 90)).filter(Boolean).slice(0, 6);
  return {
    enabled: bool(o.enabled, true), name: str(o.name, 40) || DEFAULTS.name, provider, model: str(o.model, 80), base_url: baseUrl, embedding_model: str(o.embedding_model, 80),
    intro: str(o.intro, 300) || DEFAULTS.intro, starters, about: str(o.about, 3000), contact: str(o.contact, 200), not_found: str(o.not_found, 300) || DEFAULTS.not_found,
    members_enabled: bool(o.members_enabled, true),
    site_knowledge: Object.fromEntries(Object.keys(DEFAULTS.site_knowledge).map((k) => [k, bool(SK[k], true)])),
    limits: { ip_per_min: int(L.ip_per_min, 1, 120, 8), ip_per_day: int(L.ip_per_day, 1, 5000, 60), member_per_min: int(L.member_per_min, 1, 240, 16), member_per_day: int(L.member_per_day, 1, 20000, 200), global_per_day: int(L.global_per_day, 10, 1000000, 3000), concurrent: int(L.concurrent, 1, 32, 4) },
    moderation: { enabled: bool(M.enabled, true), strictness: M.strictness === 'strict' ? 'strict' : 'standard', blocked: (Array.isArray(M.blocked) ? M.blocked : String(M.blocked || '').split(/[\n,]/)).map((t) => str(t, 30)).filter(Boolean).slice(0, 200) },
    log_chats: bool(o.log_chats, true), retention_days: int(o.retention_days, 1, 365, 30),
  };
}

function createConfig(db, env, secret) {
  const aesKey = crypto.createHash('sha256').update('geekroom-ai-keys:' + secret).digest();
  const seal = (text) => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', aesKey, iv); const enc = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64'); };
  const open = (b64) => { try { const b = Buffer.from(b64, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', aesKey, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); } catch { return null; } };

  let cache = null;
  async function load() {
    if (cache) return cache;
    const row = await db.select('site_settings', { eq: { key: 'ai' }, single: true });
    const saved = (row && row.value) || {};
    const base = { ...DEFAULTS, provider: Object.hasOwnProperty.call(PROVIDERS, env.AI_PROVIDER) ? env.AI_PROVIDER : DEFAULTS.provider };
    try { cache = normalise(saved, { ...base }); } catch { cache = normalise({}, base); }
    return cache;
  }
  async function save(inp) {
    const cur = await load();
    const next = normalise({ ...cur, ...inp, limits: { ...cur.limits, ...(inp.limits || {}) }, moderation: { ...cur.moderation, ...(inp.moderation || {}) }, site_knowledge: { ...cur.site_knowledge, ...(inp.site_knowledge || {}) } });
    await db.upsert('site_settings', { key: 'ai', value: next }, 'key');
    cache = next;
    return next;
  }

  // ----- keys -----
  async function storedKeys() {
    const row = await db.select('meta', { eq: { key: 'ai_keys' }, single: true });
    if (!row) return {};
    const plain = open(row.value);
    try { return plain ? JSON.parse(plain) : {}; } catch { return {}; }
  }
  const envKeys = (provider) => {
    const out = [];
    if (ENV_KEY[provider] && env[ENV_KEY[provider]]) out.push(env[ENV_KEY[provider]]);
    if (env.AI_KEYS_PROVIDER === provider || (!env.AI_KEYS_PROVIDER && env.AI_PROVIDER === provider)) for (let i = 1; i <= 6; i++) if (env['AI_KEY_' + i]) out.push(env['AI_KEY_' + i]);
    return [...new Set(out.map((k) => k.trim()).filter(Boolean))];
  };
  async function keysFor(provider) {
    const st = await storedKeys();
    return [...new Set([...envKeys(provider), ...((st[provider] || []).filter(Boolean))])];
  }
  const mask = (k) => (k.length <= 8 ? '••••' : '••••' + k.slice(-4));
  async function keyStatus() {
    const st = await storedKeys(), out = {};
    for (const p of Object.keys(PROVIDERS)) {
      if (p === 'none') continue;
      out[p] = { env: envKeys(p).length, stored: (st[p] || []).map(mask) };
    }
    return out;
  }
  async function addKey(provider, key) {
    if (!ENV_KEY[provider]) throw Object.assign(new Error('Pick a provider that uses a key'), { vErr: true });
    key = String(key || '').trim();
    if (key.length < 8 || key.length > 400 || /\s/.test(key)) throw Object.assign(new Error('That does not look like an API key'), { vErr: true });
    const st = await storedKeys();
    st[provider] = [...new Set([...(st[provider] || []), key])].slice(0, 6);
    await db.upsert('meta', { key: 'ai_keys', value: seal(JSON.stringify(st)) }, 'key');
  }
  async function removeKey(provider, index) {
    const st = await storedKeys();
    if (!st[provider]) return;
    st[provider].splice(index, 1);
    if (!st[provider].length) delete st[provider];
    await db.upsert('meta', { key: 'ai_keys', value: seal(JSON.stringify(st)) }, 'key');
  }
  return { load, save, keysFor, keyStatus, addKey, removeKey, invalidate: () => { cache = null; } };
}

module.exports = { PROVIDERS, DEFAULTS, normalise, createConfig };
