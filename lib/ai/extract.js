// Turn an uploaded file (or a web page) into text pages the assistant can index. No packages:
//   .txt .md .csv .json .html  -> text
//   .docx                       -> reads the zip and word/document.xml
//   .pdf                        -> reads text-based PDFs (Flate streams, object streams, ToUnicode maps).
//                                  Scanned PDFs (pictures of pages) have no text to read: the admin gets a clear message.
// Every function returns [{ page: number|null, text }].
const zlib = require('zlib');

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', hellip: '...', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', copy: '(c)' };
const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); try { return String.fromCodePoint(n); } catch { return ' '; } }
  return ENT[e.toLowerCase()] !== undefined ? ENT[e.toLowerCase()] : m;
});

function decodeText(buf) {
  let b = buf;
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return b.toString('latin1'); }
}
const tidy = (s) => s.replace(/\r\n?/g, '\n').replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// ---------- HTML ----------
function htmlToText(html) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  let h = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|template|nav|footer|form|iframe)[\s\S]*?<\/\1>/gi, ' ');
  h = h.replace(/<h([1-6])[^>]*>/gi, (m, n) => '\n\n' + '#'.repeat(Math.min(4, +n)) + ' ').replace(/<\/(h[1-6]|p|div|section|article|li|tr|table|ul|ol|blockquote|pre)>/gi, '\n').replace(/<(br|hr)\s*\/?>/gi, '\n').replace(/<li[^>]*>/gi, '\n- ').replace(/<\/t[dh]>/gi, ' | ');
  h = decodeEntities(h.replace(/<[^>]+>/g, ' '));
  return { title: tidy(decodeEntities(title)).slice(0, 120), text: tidy(h) };
}

// ---------- CSV / JSON ----------
function parseCsv(text, delim) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
function csvToText(text) {
  const rows = parseCsv(text, text.split('\n', 1)[0].includes('\t') ? '\t' : ',');
  if (rows.length < 2) return tidy(text);
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => r.map((v, i) => (v.trim() ? `${head[i] || 'Column ' + (i + 1)}: ${v.trim()}` : '')).filter(Boolean).join('; ')).join('\n');
}
function jsonToText(text) {
  let v; try { v = JSON.parse(text); } catch { return tidy(text); }
  const out = [];
  const walk = (x, path) => {
    if (Array.isArray(x)) x.forEach((y, i) => walk(y, path ? `${path} ${i + 1}` : String(i + 1)));
    else if (x && typeof x === 'object') Object.entries(x).forEach(([k, y]) => walk(y, path ? `${path} / ${k}` : k));
    else if (x !== null && x !== '') out.push(`${path}: ${x}`);
  };
  walk(v, '');
  return out.join('\n');
}

// ---------- DOCX (a zip file) ----------
function unzipEntry(buf, wanted) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a valid Word file');
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    if (name === wanted) {
      const ds = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28), data = buf.subarray(ds, ds + csize);
      if (csize > 40e6) throw new Error('That file is too large to read');
      return method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: 60e6 });
    }
    p += 46 + nl + xl + cl;
  }
  return null;
}
function docxToText(buf) {
  const xml = unzipEntry(buf, 'word/document.xml');
  if (!xml) throw new Error('This is not a readable Word (.docx) file');
  let s = xml.toString('utf8').replace(/<\/w:tc>/g, '<w:t xml:space="preserve"> | </w:t>').replace(/<\/w:tr>/g, '</w:p>');
  const out = [];
  for (const m of s.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    const heading = /<w:pStyle w:val="(?:Heading|Title)/i.test(p);
    let t = '';
    for (const r of p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) t += r[0] === '<w:tab/>' ? '\t' : r[0] === '<w:br/>' ? '\n' : r[1];
    t = decodeEntities(t).trim();
    if (t) out.push(heading ? '# ' + t : t);
  }
  return out.join('\n\n');
}

// ---------- PDF ----------
const REF = /(\d+)\s+\d+\s+R/;
function balanced(s, i) { // s[i..] starts with "<<": return the dictionary text including the brackets
  let d = 0;
  for (let k = i; k < s.length - 1; k++) {
    if (s[k] === '<' && s[k + 1] === '<') { d++; k++; } else if (s[k] === '>' && s[k + 1] === '>') { d--; k++; if (!d) return s.slice(i, k + 1); }
  }
  return s.slice(i, i + 4000);
}
function ascii85(buf) {
  const t = buf.toString('latin1').replace(/\s+/g, '').replace(/^<~/, '').replace(/~>.*$/s, '');
  const out = []; let tuple = [];
  for (const ch of t) {
    if (ch === 'z' && !tuple.length) { out.push(0, 0, 0, 0); continue; }
    tuple.push(ch.charCodeAt(0) - 33);
    if (tuple.length === 5) { let v = 0; for (const d of tuple) v = v * 85 + d; out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); tuple = []; }
  }
  if (tuple.length > 1) { const n = tuple.length; while (tuple.length < 5) tuple.push(84); let v = 0; for (const d of tuple) v = v * 85 + d; const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; out.push(...b.slice(0, n - 1)); }
  return Buffer.from(out);
}
const asHex = (buf) => Buffer.from(buf.toString('latin1').replace(/[^0-9a-fA-F]/g, '').replace(/(..)/g, '$1 ').trim().split(' ').map((h) => parseInt(h.padEnd(2, '0'), 16)));
// apply the stream's /Filter chain in order; null when it holds something we cannot read (pictures, LZW...)
function applyFilters(raw, dict) {
  const f = /\/Filter\s*(\[[^\]]*\]|\/[A-Za-z0-9]+)/.exec(dict);
  if (!f) return raw;
  const names = [...f[1].matchAll(/\/([A-Za-z0-9]+)/g)].map((m) => m[1]);
  try {
    for (const n of names) {
      if (n === 'FlateDecode' || n === 'Fl') { try { raw = zlib.inflateSync(raw, { maxOutputLength: 60e6 }); } catch { raw = zlib.inflateRawSync(raw, { maxOutputLength: 60e6 }); } }
      else if (n === 'ASCII85Decode' || n === 'A85') raw = ascii85(raw);
      else if (n === 'ASCIIHexDecode' || n === 'AHx') raw = asHex(raw);
      else return null;
    }
  } catch { return null; }
  return raw;
}
function pdfObjects(buf) {
  const s = buf.toString('latin1'), objs = new Map();
  const re = /(\d+)\s+\d+\s+obj\b/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length, end = s.indexOf('endobj', start);
    if (end < 0) break;
    const body = s.slice(start, end), si = body.indexOf('stream');
    let dict = body, data = null;
    if (si >= 0) {
      dict = body.slice(0, si);
      let ds = start + si + 6; if (s[ds] === '\r') ds++; if (s[ds] === '\n') ds++;
      const de = s.indexOf('endstream', ds);
      let raw = buf.subarray(ds, de < 0 ? end : de);
      raw = applyFilters(raw, dict);
      data = raw;
    }
    objs.set(+m[1], { dict, data });
    re.lastIndex = end + 6;
  }
  // objects packed inside object streams
  for (const [, o] of [...objs]) {
    if (!o.data || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const n = +(o.dict.match(/\/N\s+(\d+)/) || [])[1], first = +(o.dict.match(/\/First\s+(\d+)/) || [])[1];
    if (!n || !first) continue;
    const t = o.data.toString('latin1'), nums = t.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) { const id = nums[i * 2], off = nums[i * 2 + 1], next = i + 1 < n ? nums[(i + 1) * 2 + 1] : t.length - first; if (!objs.has(id)) objs.set(id, { dict: t.slice(first + off, first + next), data: null }); }
  }
  return { objs, s };
}
function parseCMap(text) {
  const map = new Map(); let width = 1;
  const hexU = (h) => { let o = ''; for (let i = 0; i + 4 <= h.length; i += 4) o += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return h.length === 2 ? String.fromCharCode(parseInt(h, 16)) : o; };
  for (const b of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) { width = Math.max(width, m[1].length / 2); map.set(parseInt(m[1], 16), hexU(m[2])); }
  for (const b of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\[[^\]]*\]|<[0-9a-fA-F]+>)/g)) {
      width = Math.max(width, m[1].length / 2);
      const lo = parseInt(m[1], 16), hi = Math.min(parseInt(m[2], 16), lo + 65535);
      if (m[3][0] === '[') { const arr = [...m[3].matchAll(/<([0-9a-fA-F]+)>/g)].map((x) => hexU(x[1])); for (let c = lo; c <= hi && c - lo < arr.length; c++) map.set(c, arr[c - lo]); }
      else { const base = m[3].slice(1, -1), bc = parseInt(base.slice(-4) || '0', 16), pre = base.slice(0, -4); for (let c = lo; c <= hi; c++) map.set(c, hexU(pre) + String.fromCharCode(bc + (c - lo))); }
    }
  }
  return { map, width };
}
// walk one content stream and return its text
function contentText(s, fonts) {
  let out = '', font = null, i = 0, lastY = null;
  const stack = [];
  const dec = (str) => {
    if (!font || !font.cmap) return str.replace(/[\u0000-\u001f]/g, '');
    let o = '';
    const w = font.cmap.width;
    for (let k = 0; k + w <= str.length; k += w) { let code = 0; for (let j = 0; j < w; j++) code = code * 256 + str.charCodeAt(k + j); const ch = font.cmap.map.get(code); o += ch !== undefined ? ch : ''; }
    return o;
  };
  const readString = () => { // at "(": returns the raw string
    let d = 0, r = '';
    for (; i < s.length; i++) {
      const c = s[i];
      if (c === '\\') { const n = s[++i]; if (n === 'n') r += '\n'; else if (n === 'r') r += '\r'; else if (n === 't') r += '\t'; else if (n === 'b' || n === 'f') r += ' '; else if (/[0-7]/.test(n)) { let o = n; while (o.length < 3 && /[0-7]/.test(s[i + 1])) o += s[++i]; r += String.fromCharCode(parseInt(o, 8) & 255); } else if (n === '\n' || n === '\r') { if (n === '\r' && s[i + 1] === '\n') i++; } else r += n; }
      else if (c === '(') { if (d++) r += c; }
      else if (c === ')') { if (--d === 0) { i++; return r; } r += c; }
      else r += c;
    }
    return r;
  };
  const readHex = () => { const e = s.indexOf('>', i); const h = s.slice(i + 1, e < 0 ? s.length : e).replace(/\s+/g, ''); i = e < 0 ? s.length : e + 1; let r = ''; for (let k = 0; k < h.length; k += 2) r += String.fromCharCode(parseInt(h.slice(k, k + 2).padEnd(2, '0'), 16)); return r; };
  const nl = () => { if (out && !out.endsWith('\n')) out += '\n'; };
  while (i < s.length) {
    const c = s[i];
    if (c === '(') { stack.push({ t: 's', v: readString() }); continue; }
    if (c === '<' && s[i + 1] === '<') { i += 2; continue; }
    if (c === '<') { stack.push({ t: 's', v: readHex() }); continue; }
    if (c === '[') { stack.push({ t: '[' }); i++; continue; }
    if (c === ']') { const items = []; while (stack.length && stack[stack.length - 1].t !== '[') items.unshift(stack.pop()); stack.pop(); stack.push({ t: 'a', v: items }); i++; continue; }
    if (c === '/') { const m = /^\/[^\s\/\[\]()<>]*/.exec(s.slice(i, i + 80)); stack.push({ t: 'n', v: m[0] }); i += m[0].length; continue; }
    if (c === '%') { while (i < s.length && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const m = /^[^\s\/\[\]()<>%]+/.exec(s.slice(i, i + 40));
    if (!m) { i++; continue; }
    i += m[0].length;
    const tok = m[0];
    if (/^[-+.\d]/.test(tok) && !isNaN(+tok)) { stack.push({ t: 'x', v: +tok }); continue; }
    switch (tok) {
      case 'Tf': { const nm = stack.filter((x) => x.t === 'n').pop(); font = nm ? fonts[nm.v] || null : null; break; }
      case 'Tj': case "'": case '"': { const v = stack.filter((x) => x.t === 's').pop(); if (tok !== 'Tj') nl(); if (v) out += dec(v.v); break; }
      case 'TJ': { const a = stack.pop(); if (a && a.t === 'a') for (const it of a.v) { if (it.t === 's') out += dec(it.v); else if (it.t === 'x' && it.v < -250 && !out.endsWith(' ') && !out.endsWith('\n')) out += ' '; } break; }
      case 'Td': case 'TD': { const nums = stack.filter((x) => x.t === 'x'); const ty = nums.length >= 2 ? nums[nums.length - 1].v : 0; if (Math.abs(ty) > 0.5) nl(); else if (out && !out.endsWith(' ') && !out.endsWith('\n')) out += ' '; break; }
      case 'T*': nl(); break;
      case 'Tm': { const nums = stack.filter((x) => x.t === 'x'); const y = nums.length >= 6 ? nums[nums.length - 1].v : null; if (y !== null && lastY !== null && Math.abs(y - lastY) > 1) nl(); else if (out && !out.endsWith(' ') && !out.endsWith('\n')) out += ' '; if (y !== null) lastY = y; break; }
      case 'ET': nl(); break;
      default: break;
    }
    stack.length = 0;
  }
  return out;
}
function pdfToPages(buf) {
  const { objs, s } = pdfObjects(buf);
  const dictOf = (id) => (objs.get(id) || {}).dict || '';
  const subdict = (text, key) => { // value of /Key: an inline dictionary or a reference to one
    const k = text.search(new RegExp('/' + key + '(?![A-Za-z])')); if (k < 0) return null;
    const rest = text.slice(k + key.length + 1).trimStart();
    if (rest.startsWith('<<')) return balanced(rest, 0);
    const r = REF.exec(rest.slice(0, 30)); return r ? dictOf(+r[1]) : null;
  };
  // fonts -> ToUnicode maps (cached per font object)
  const fontCache = new Map();
  const fontFor = (id) => {
    if (fontCache.has(id)) return fontCache.get(id);
    const d = dictOf(id), tu = /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(d);
    let f = { cmap: null };
    if (tu && objs.get(+tu[1]) && objs.get(+tu[1]).data) { const c = parseCMap(objs.get(+tu[1]).data.toString('latin1')); if (c.map.size) f = { cmap: c }; }
    fontCache.set(id, f); return f;
  };
  // page tree in reading order
  const pages = [];
  const seen = new Set();
  const root = /\/Root\s+(\d+)\s+\d+\s+R/.exec(s.slice(-4000)) || /\/Root\s+(\d+)\s+\d+\s+R/.exec(s);
  const walk = (id, inherited) => {
    if (seen.has(id) || !objs.has(id)) return; seen.add(id);
    const d = dictOf(id), own = subdict(d, 'Resources') || inherited;
    if (/\/Type\s*\/Pages\b/.test(d)) { const kids = /\/Kids\s*\[([^\]]*)\]/.exec(d); if (kids) for (const m of kids[1].matchAll(/(\d+)\s+\d+\s+R/g)) walk(+m[1], own); }
    else if (/\/Type\s*\/Page\b/.test(d)) pages.push({ id, d, res: own });
  };
  if (root) { const cat = dictOf(+root[1]), p = /\/Pages\s+(\d+)\s+\d+\s+R/.exec(cat); if (p) walk(+p[1], null); }
  if (!pages.length) for (const [id, o] of objs) if (/\/Type\s*\/Page\b/.test(o.dict)) pages.push({ id, d: o.dict, res: subdict(o.dict, 'Resources') });
  const out = [];
  pages.forEach((pg, n) => {
    const fonts = {};
    const fd = pg.res ? subdict(pg.res, 'Font') : null;
    if (fd) for (const m of fd.matchAll(/(\/[^\s\/\[\]()<>]+)\s+(\d+)\s+\d+\s+R/g)) fonts[m[1]] = fontFor(+m[2]);
    const c = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(pg.d);
    const ids = c ? [...c[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((x) => +x[1]) : [];
    const text = ids.map((id) => (objs.get(id) && objs.get(id).data ? contentText(objs.get(id).data.toString('latin1'), fonts) : '')).join('\n');
    out.push({ page: n + 1, text: tidy(text) });
  });
  return out;
}

// ---------- entry point ----------
const MAX_TEXT = 1500000;
function extractFile(buf, filename = '') {
  const name = String(filename).toLowerCase(), ext = (name.match(/\.([a-z0-9]+)$/) || [])[1] || '';
  const head = buf.subarray(0, 8).toString('latin1');
  const isPdf = head.startsWith('%PDF') || ext === 'pdf', isZip = head.startsWith('PK');
  let pages, title = '';
  if (isPdf) {
    pages = pdfToPages(buf).filter((p) => p.text);
    const chars = pages.reduce((a, p) => a + p.text.length, 0);
    if (!pages.length || chars < 40) throw new Error('No readable text found. This PDF looks like scanned pictures of pages, or it uses fonts that cannot be read here. Export it as a Word or text file, or paste the text.');
  } else if (isZip || ext === 'docx') {
    if (!isZip) throw new Error('This is not a valid Word (.docx) file');
    pages = [{ page: null, text: tidy(docxToText(buf)) }];
  } else if (['doc', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'rtf', 'zip', 'png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext) || (buf.includes(0) && buf.subarray(0, 4000).includes(0))) {
    throw new Error('That file type is not supported. Use PDF, Word (.docx), text, Markdown, CSV, JSON or HTML.');
  } else {
    const text = decodeText(buf);
    if (ext === 'html' || ext === 'htm' || /^\s*<(!doctype|html)/i.test(text)) { const h = htmlToText(text); title = h.title; pages = [{ page: null, text: h.text }]; }
    else if (ext === 'csv' || ext === 'tsv') pages = [{ page: null, text: csvToText(text) }];
    else if (ext === 'json') pages = [{ page: null, text: jsonToText(text) }];
    else pages = [{ page: null, text: tidy(text) }];
  }
  pages = pages.filter((p) => p.text);
  if (!pages.length) throw new Error('The file has no text in it');
  if (pages.reduce((a, p) => a + p.text.length, 0) > MAX_TEXT) throw new Error('That document is too long (over about 1.5 million characters). Split it into smaller files.');
  return { pages, title };
}

module.exports = { extractFile, htmlToText, decodeText, tidy, pdfToPages, docxToText };
