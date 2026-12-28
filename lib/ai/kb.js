// The assistant's knowledge base, managed entirely from Admin -> Knowledge.
//   documents (files, pasted text, web pages) and "site" documents that rebuild themselves from the website's own data
//   -> page-aware chunks (so citations can say "page 3") -> SQLite full-text index (FTS5, BM25), plus optional embeddings.
// Retrieval is hybrid like Quadra's: keyword ranking and (when an embedding model is configured) vector similarity, fused with
// reciprocal rank fusion. Access control is enforced INSIDE the query: guests only ever see documents marked "public".
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const { extractFile, htmlToText, decodeText } = require('./extract');

const TARGET_WORDS = 150, OVERLAP_WORDS = 30;
const words = (s) => s.split(/\s+/).filter(Boolean);
const STOP = new Set('a an and are as at be but by can could did do does for from had has have how i if in into is it its me my of on or our so than that the their them then there these they this to us was we were what when where which who whom why will with would you your about tell please want know any some also just get got give show find up'.split(' '));

const isHeading = (line) => {
  const l = line.trim();
  if (l.length < 3 || l.length > 90 || /[.,;:]$/.test(l)) return false;
  if (/^#{1,4}\s/.test(l) || /^(unit|chapter|module|section|part)\s+[\divx]+/i.test(l) || /^\d+(\.\d+)*\s+[A-Z]/.test(l)) return true;
  const w = words(l);
  return w.length <= 10 && w.filter((x) => /^[A-Z0-9(]/.test(x)).length / w.length > 0.7 && w.length <= 8;
};
const sentences = (p) => p.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) || [p];

// Page-aware chunking (port of Quadra's chunkPages): chunks never cross pages, carry the nearest heading, overlap slightly.
function chunkPages(pages) {
  const chunks = []; let heading = '';
  for (const { page, text } of pages) {
    const units = [];
    for (const para of text.split(/\n\s*\n|\n(?=[•\-*]\s)|\n(?=\d+[.)]\s)/)) {
      const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      if (isHeading(lines[0]) && !/^[-•*]\s/.test(lines[0])) { heading = lines[0].replace(/^#+\s*/, ''); if (lines.length === 1) continue; }
      const body = lines.join(lines.some((l) => l.includes(' | ') || /^[^:]{1,40}: /.test(l)) ? '\n' : ' ');
      if (words(body).length > TARGET_WORDS) {
        if (body.includes('\n')) { let buf = []; for (const l of lines) { buf.push(l); if (words(buf.join(' ')).length >= TARGET_WORDS) { units.push(buf.join('\n')); buf = []; } } if (buf.length) units.push(buf.join('\n')); }
        else units.push(...sentences(body));
      } else units.push(body);
    }
    let buf = [], count = 0;
    const flush = () => {
      const content = buf.join('\n').trim();
      if (words(content).length >= 3) chunks.push({ page, heading, content });
    };
    for (const u of units) {
      const n = words(u).length;
      if (count + n > TARGET_WORDS && buf.length) {
        flush();
        const tail = words(buf.join(' ')).slice(-OVERLAP_WORDS).join(' ');
        buf = tail && !u.includes('\n') ? [tail] : []; count = buf.length ? OVERLAP_WORDS : 0;
      }
      buf.push(u); count += n;
    }
    if (buf.length) flush();
  }
  return chunks;
}

// One chunk per record (an event, a project, a person): used for the website-content documents, which are written as blank-line separated blocks.
function chunkBlocks(text) {
  const out = []; let heading = '';
  for (const raw of String(text).split(/\n\s*\n/)) {
    const block = raw.trim();
    if (!block) continue;
    const lines = block.split('\n');
    if (/^#{1,4}\s/.test(lines[0]) && lines.length === 1) { heading = lines[0].replace(/^#+\s*/, ''); continue; }
    if (words(block).length > TARGET_WORDS * 2) out.push(...chunkPages([{ page: null, text: block }]).map((c) => ({ ...c, heading: c.heading || heading })));
    else out.push({ page: null, heading, content: block });
  }
  return out;
}

// FTS5 MATCH expression from a question: keywords only, quoted, with prefix matching on longer words
const keywords = (q) => [...new Set(String(q || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)))].slice(0, 16);
const matchExpr = (kw) => kw.map((w) => (w.length >= 4 ? `"${w}"*` : `"${w}"`)).join(' OR ');
// Edit distance that counts a swapped pair of letters as one slip ("bharit" -> "bharti"), used to repair typos in questions.
function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
const tokenize = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
const toBuf = (arr) => Buffer.from(new Float32Array(arr).buffer);
const fromBuf = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
function cosine(a, b) { let d = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return na && nb ? d / Math.sqrt(na * nb) : 0; }

// ---- is this address safe for the server to fetch? (admin "add web page"): no loopback, private, link-local or metadata addresses ----
function privateIp(ip) {
  if (net.isIPv4(ip)) { const [a, b] = ip.split('.').map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; }
  const x = ip.toLowerCase(); return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80') || x.startsWith('::ffff:') ;
}
async function safeUrl(raw, lookup = (h) => dns.lookup(h, { all: true })) {
  let u; try { u = new URL(raw); } catch { throw new Error('That is not a valid web address'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http and https addresses can be added');
  if (u.username || u.password) throw new Error('Remove the username and password from the address');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host).catch(() => { throw new Error('That website could not be found'); });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('That address points to a private network and cannot be added');
  return u;
}

function createKb(db, { provider, getSettings, audit }) {
  const q = (s) => db.sql.prepare(s);
  const now = () => new Date().toISOString();

  // every word the knowledge base contains (cached; rebuilt after any change), so a mistyped name can be matched to a real one
  let vocabCache = null;
  const vocab = () => {
    if (!vocabCache) {
      const m = new Map();
      for (const r of q("select c.content, c.heading from kb_chunks c join kb_docs d on d.id = c.doc_id where d.enabled = 1 and d.status = 'indexed'").all())
        for (const w of tokenize(r.heading + ' ' + r.content)) if (w.length >= 4) m.set(w, (m.get(w) || 0) + 1);
      vocabCache = m;
    }
    return vocabCache;
  };
  function fixTypos(kw) {
    const v = vocab(), out = [];
    for (const w of kw) {
      if (w.length < 5 || v.has(w) || [...v.keys()].some((x) => x.startsWith(w))) { out.push(w); continue; }
      const max = w.length >= 8 ? 2 : 1;
      let best = null, bestD = max + 1;
      for (const [x, n] of v) { const dist = editDistance(w, x, max); if (dist < bestD || (dist === bestD && best && n > v.get(best))) { best = x; bestD = dist; } }
      out.push(best && bestD <= max ? best : w);
    }
    return [...new Set(out)];
  }

  async function writeChunks(docId, chunks, vectors) {
    vocabCache = null;
    db.sql.exec('BEGIN IMMEDIATE');
    try {
      const old = q('select id from kb_chunks where doc_id = ?').all(docId);
      const del = q('delete from kb_fts where rowid = ?'); for (const o of old) del.run(o.id);
      q('delete from kb_chunks where doc_id = ?').run(docId);
      const ins = q('insert into kb_chunks (doc_id, idx, page, heading, content, embedding) values (?,?,?,?,?,?)'), fts = q('insert into kb_fts (rowid, content, heading) values (?,?,?)');
      chunks.forEach((c, i) => { const r = ins.run(docId, i, c.page == null ? null : c.page, c.heading || '', c.content, vectors && vectors[i] ? toBuf(vectors[i]) : null); fts.run(r.lastInsertRowid, c.content, c.heading || ''); });
      db.sql.exec('COMMIT');
    } catch (e) { db.sql.exec('ROLLBACK'); throw e; }
  }
  async function embedAll(chunks) {
    const s = await getSettings();
    if (!s.embedding_model) return null;
    const out = [];
    try { for (let i = 0; i < chunks.length; i += 16) { const r = await provider.embed(chunks.slice(i, i + 16).map((c) => (c.heading ? c.heading + '\n' : '') + c.content)); if (!r) return null; out.push(...r); } } catch { return null; }
    return out;
  }
  async function indexPages(docId, pages, { blocks = false } = {}) {
    const chunks = blocks ? chunkBlocks(pages.map((p) => p.text).join('\n\n')) : chunkPages(pages);
    if (!chunks.length) throw new Error('No readable text found in that document');
    if (chunks.length > 4000) throw new Error('That document is too large to index. Split it into smaller files.');
    const vectors = await embedAll(chunks);
    await writeChunks(docId, chunks, vectors);
    return chunks.length;
  }
  async function setStatus(id, patch) { vocabCache = null; return db.update('kb_docs', { id }, patch); }

  // ---------- documents ----------
  async function addDoc({ title, kind, scope, source_url = '', filename = '', pages, bytes = 0, id }) {
    const doc = await db.insert('kb_docs', { ...(id ? { id } : {}), title: String(title).slice(0, 120) || 'Untitled', kind, scope: scope === 'members' ? 'members' : 'public', source_url, filename, bytes, status: 'indexing' });
    try { const n = await indexPages(doc.id, pages); return (await setStatus(doc.id, { status: 'indexed', chunk_count: n, error: '' }))[0]; }
    catch (e) { await setStatus(doc.id, { status: 'failed', error: e.message.slice(0, 300) }); throw e; }
  }
  async function addFile(buf, filename, { title, scope } = {}) {
    const { pages, title: t } = extractFile(buf, filename);
    const base = String(filename || 'Document').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    return addDoc({ title: title || t || base, kind: 'file', scope, filename: String(filename || '').slice(0, 120), pages, bytes: buf.length });
  }
  async function addText(text, { title, scope } = {}) {
    const t = String(text || '').trim();
    if (t.length < 20) throw new Error('Add at least a sentence or two of text');
    if (t.length > 1500000) throw new Error('That text is too long');
    return addDoc({ title: title || t.split('\n')[0].slice(0, 60), kind: 'text', scope, pages: [{ page: null, text: t }], bytes: Buffer.byteLength(t) });
  }
  async function fetchPage(rawUrl) {
    let u = await safeUrl(rawUrl), res;
    for (let hop = 0; hop < 4; hop++) {
      res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'GeekRoomBot/1.0 (+assistant knowledge import)', Accept: 'text/html,text/plain' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = await safeUrl(new URL(res.headers.get('location'), u).toString()); continue; }
      break;
    }
    if (!res.ok) throw new Error(`The website answered with an error (${res.status})`);
    const type = String(res.headers.get('content-type') || '');
    if (!/text\/(html|plain)|application\/xhtml/.test(type)) throw new Error('Only web pages and plain text can be added by address. Upload other files instead.');
    const chunks = []; let n = 0;
    for await (const c of res.body) { n += c.length; if (n > 3e6) throw new Error('That page is too large'); chunks.push(c); }
    const buf = Buffer.concat(chunks);
    const text = decodeText(buf);
    const h = /html/.test(type) ? htmlToText(text) : { title: '', text: text.trim() };
    return { url: u.toString(), buf, title: h.title, text: h.text };
  }
  async function addUrl(rawUrl, { title, scope } = {}) {
    const p = await fetchPage(rawUrl);
    if (p.text.length < 40) throw new Error('That page has no readable text (it may need JavaScript to load)');
    return addDoc({ title: title || p.title || new URL(p.url).hostname, kind: 'url', scope, source_url: p.url, pages: [{ page: null, text: p.text }], bytes: p.buf.length });
  }
  async function refreshUrl(doc) {
    const p = await fetchPage(doc.source_url);
    const n = await indexPages(doc.id, [{ page: null, text: p.text }]);
    return (await setStatus(doc.id, { status: 'indexed', chunk_count: n, error: '', bytes: p.buf.length }))[0];
  }
  async function remove(id) { vocabCache = null; db.sql.exec('BEGIN'); try { const del = q('delete from kb_fts where rowid = ?'); for (const o of q('select id from kb_chunks where doc_id = ?').all(id)) del.run(o.id); q('delete from kb_docs where id = ?').run(id); db.sql.exec('COMMIT'); } catch (e) { db.sql.exec('ROLLBACK'); throw e; } }
  async function list() {
    const rows = await db.select('kb_docs', { order: [['kind'], ['created_at', false]] });
    return rows;
  }
  function preview(id, n = 6) { return q('select idx, page, heading, content from kb_chunks where doc_id = ? order by idx limit ?').all(id, n); }
  function totals() { const r = q("select count(*) docs, coalesce(sum(chunk_count),0) chunks from kb_docs where enabled = 1 and status = 'indexed'").get(); return { docs: r.docs, chunks: r.chunks }; }

  // Re-read every document that is kept as a file/text? Only text we still have can be re-embedded: rebuild vectors from stored chunks.
  async function reembedAll() {
    const s = await getSettings();
    const rows = q("select c.id, c.heading, c.content from kb_chunks c join kb_docs d on d.id = c.doc_id where d.status = 'indexed' order by c.id").all();
    const upd = q('update kb_chunks set embedding = ? where id = ?');
    if (!s.embedding_model) { q('update kb_chunks set embedding = null').run(); return { chunks: rows.length, embedded: 0 }; }
    let done = 0;
    for (let i = 0; i < rows.length; i += 16) {
      const batch = rows.slice(i, i + 16), v = await provider.embed(batch.map((c) => (c.heading ? c.heading + '\n' : '') + c.content));
      if (!v) throw new Error('The embedding model did not answer. Check the model name and the key, then try again.');
      batch.forEach((c, k) => { upd.run(toBuf(v[k]), c.id); done++; });
    }
    return { chunks: rows.length, embedded: done };
  }

  // ---------- retrieval ----------
  // scopes: ['public'] for guests, ['public','members'] for signed-in members
  async function retrieve(question, { scopes = ['public'], k = 6 } = {}) {
    const kw = fixTypos(keywords(question));
    const ph = scopes.map(() => '?').join(',');
    const ranked = new Map(); // chunk id -> row
    if (kw.length) {
      const rows = q(`select c.id, c.doc_id, c.page, c.heading, c.content, d.title, d.source_url, d.kind, bm25(kb_fts, 1.0, 3.0) as rank
        from kb_fts join kb_chunks c on c.id = kb_fts.rowid join kb_docs d on d.id = c.doc_id
        where kb_fts match ? and d.enabled = 1 and d.status = 'indexed' and d.scope in (${ph}) order by rank limit 40`).all(matchExpr(kw), ...scopes);
      rows.forEach((r, i) => ranked.set(r.id, { ...r, kwRank: i, vecRank: null, sim: 0 }));
    }
    const s = await getSettings();
    if (s.embedding_model) {
      try {
        const qv = (await provider.embed([question]))?.[0];
        if (qv) {
          const rows = q(`select c.id, c.doc_id, c.page, c.heading, c.content, c.embedding, d.title, d.source_url, d.kind from kb_chunks c join kb_docs d on d.id = c.doc_id
            where c.embedding is not null and d.enabled = 1 and d.status = 'indexed' and d.scope in (${ph})`).all(...scopes);
          const scored = rows.map((r) => ({ r, sim: cosine(qv, fromBuf(r.embedding)) })).sort((a, b) => b.sim - a.sim).slice(0, 40);
          scored.forEach(({ r, sim }, i) => { const e = ranked.get(r.id) || { ...r, kwRank: null, vecRank: null, sim: 0, embedding: undefined }; e.vecRank = i; e.sim = sim; delete e.embedding; ranked.set(r.id, e); });
        }
      } catch { /* keyword results are still fine */ }
    }
    const kset = new Set(kw);
    const out = [...ranked.values()].map((r) => {
      const toks = tokenize(r.heading + ' ' + r.content);
      // whole-word match; a loose stem for longer words so "registering" finds "registration" ("ai" must not match "maintainers")
      const hit = kw.filter((w) => (w.length >= 5 ? toks.some((t) => t.startsWith(w.slice(0, w.length - 1))) : toks.includes(w))).length;
      const coverage = kset.size ? hit / kset.size : 0;
      const rrf = (r.kwRank !== null ? 1 / (60 + r.kwRank + 1) : 0) + (r.vecRank !== null ? 1 / (60 + r.vecRank + 1) : 0);
      return { ...r, coverage, score: rrf * 8 + coverage * 0.5 + r.sim * 0.5 + (r.kind === 'site' ? 0 : 0.02) };
    }).sort((a, b) => b.score - a.score);
    const perDoc = new Map(), top = [];
    for (const c of out) { const n = perDoc.get(c.doc_id) || 0; if (n >= 3) continue; perDoc.set(c.doc_id, n + 1); top.push(c); if (top.length >= k) break; }
    return { chunks: top, keywords: kw };
  }
  // All passages of one knowledge document, in their written order (used to list every upcoming event, not just the best matches).
  function docChunks(docId, { scopes = ['public'] } = {}) {
    const ph = scopes.map(() => '?').join(',');
    return q(`select c.id, c.doc_id, c.page, c.heading, c.content, d.title, d.source_url, d.kind from kb_chunks c join kb_docs d on d.id = c.doc_id
      where d.id = ? and d.enabled = 1 and d.status = 'indexed' and d.scope in (${ph}) order by c.idx`).all(docId, ...scopes).map((r) => ({ ...r, coverage: 1, sim: 0, score: 1 }));
  }
  // A passage counts as an answer when it covers enough of the question's key terms (or is a strong vector match).
  function isRelevant(chunks, kw) {
    if (!chunks.length) return false;
    const need = kw.length <= 1 ? 1 : kw.length === 2 ? 0.5 : 0.4;
    return chunks.slice(0, 3).some((c) => c.coverage >= need || c.sim >= 0.55);
  }

  return { addFile, addText, addUrl, refreshUrl, remove, list, preview, totals, setStatus, indexPages, writeChunks, reembedAll, retrieve, docChunks, isRelevant, keywords, chunkPages, safeUrl, now };
}

module.exports = { createKb, chunkPages, chunkBlocks, keywords, safeUrl, privateIp };
