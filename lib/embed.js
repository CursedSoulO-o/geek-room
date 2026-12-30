// Can a visitor's browser show this website inside a project card? Sites say "no" with an X-Frame-Options header
// or a CSP frame-ancestors rule. We read those from the server so the admin hears about it when saving, and the
// card falls back to the normal cover instead of a broken-page icon.
async function checkEmbed(rawUrl, origin, { safeUrl, fetchImpl = fetch, off = false } = {}) {
  if (off) return { ok: true, note: '' };
  if (!/^https:\/\//i.test(String(rawUrl || ''))) return { ok: false, note: 'Only https:// sites can be shown as a live preview.' };
  let u; try { u = await safeUrl(rawUrl); } catch (e) { return { ok: false, note: e.message }; }
  let res;
  try { res = await fetchImpl(u, { redirect: 'follow', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'GeekRoomPreviewCheck/1.0' } }); }
  catch { return { ok: false, note: 'The server could not reach that site to check it. It may be offline.' }; }
  try { await res.body.cancel(); } catch { /* already closed */ }
  if (origin && !/^http:\/\/(localhost|127\.|192\.168\.|10\.)/i.test(origin)) origin = origin.replace(/^http:/i, 'https:'); // visitors reach public sites over https
  const fix = `To allow it, that site must send the header  Content-Security-Policy: frame-ancestors ${origin || 'https://your-geek-room-address'}  (and not send X-Frame-Options).`;
  const xfo = (res.headers.get('x-frame-options') || '').trim();
  const finalOrigin = (() => { try { return new URL(res.url || String(u)).origin; } catch { return ''; } })();
  const hostOf = (o) => String(o || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const sameSite = xfo.toLowerCase() === 'sameorigin' && !!hostOf(origin) && hostOf(finalOrigin) === hostOf(origin); // compared by address only: behind a tunnel the server may see http while visitors use https // Geek Room previewing itself
  if (xfo && !sameSite) return { ok: false, note: `That site does not allow being shown inside other pages (X-Frame-Options: ${xfo}). ${fix}` };
  const m = /(?:^|;)\s*frame-ancestors\s+([^;]*)/i.exec(res.headers.get('content-security-policy') || '');
  if (m) {
    const toks = m[1].trim().toLowerCase().split(/\s+/);
    const me = String(origin || '').toLowerCase().replace(/\/$/, ''), host = me.replace(/^https?:\/\//, '');
    const allowed = toks.includes('*') || (me && (toks.includes(me) || toks.includes(host) || toks.some((t) => { const h = t.replace(/^https?:\/\//, ''); return /^\*\./.test(h) && host.endsWith(h.slice(1)); })));
    if (!allowed) return { ok: false, note: `That site only allows certain pages to frame it (frame-ancestors ${m[1].trim()}). ${fix}` };
  }
  if (res.status >= 400) return { ok: false, note: `That site answered with an error (HTTP ${res.status}).` };
  return { ok: true, note: '' };
}
module.exports = { checkEmbed };
