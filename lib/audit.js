// Audit trail: who did what, when. Stores a short safe summary only (never request bodies, passwords or keys).
// The network address is stored as a salted hash so the log can show "same visitor" without keeping raw IPs.
const crypto = require('crypto');

function createAudit(db, secret) {
  const hashIp = (ip) => crypto.createHmac('sha256', secret).update(String(ip || '')).digest('hex').slice(0, 12);
  const recent = new Map(); // throttle for noisy events (rate limits)
  async function log({ actor = 'system', action, entity = '', id = '', summary = '', ip = '', throttleKey, throttleMs = 600000 }) {
    try {
      if (throttleKey) {
        const now = Date.now(), last = recent.get(throttleKey) || 0;
        if (now - last < throttleMs) return;
        recent.set(throttleKey, now);
        if (recent.size > 2000) for (const [k, t] of recent) if (now - t > throttleMs) recent.delete(k);
      }
      await db.insert('audit_events', { actor: String(actor).slice(0, 60), action: String(action).slice(0, 60), entity: String(entity).slice(0, 40), entity_id: String(id).slice(0, 60), summary: String(summary).slice(0, 240), ip_hash: ip ? hashIp(ip) : '' });
    } catch (e) { console.error('[audit] could not write:', e.message); } // auditing must never break a request
  }
  // "/api/admin/members/ab12/reset-password" -> entity "members", id "ab12", action "POST reset-password"
  const describe = (method, path) => {
    const parts = String(path).split('/').filter(Boolean);
    const entity = parts[0] || 'admin';
    const id = parts[1] && /^[0-9a-f-]{8,40}$/i.test(parts[1]) ? parts[1] : '';
    const sub = parts.slice(id ? 2 : 1).join('/');
    return { entity, id, action: `${method} ${entity}${sub ? '/' + sub : ''}`.slice(0, 60) };
  };
  // express-style middleware for the admin router: records every successful change
  const middleware = (actor) => (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      const d = describe(req.method, req._path);
      log({ actor, action: d.action, entity: d.entity, id: d.id, summary: `${req.method} ${req.baseUrl || ''}${req._path}`, ip: req.ip });
    });
    next();
  };
  async function purge(days) {
    const cutoff = new Date(Date.now() - days * 86400000).toISOString();
    db.sql.prepare('delete from audit_events where created_at < ?').run(cutoff);
  }
  return { log, middleware, purge, hashIp };
}
module.exports = { createAudit };
