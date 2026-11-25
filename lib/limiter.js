// Rate limiting with temporary lockouts. In-memory (fine for one server process; put a shared store
// such as Redis behind it if you ever run several instances).
//
//   const rl = createLimiter();
//   const r = rl.check('login:ip:1.2.3.4', { max: 20, windowMs: 600000 });   // counts this attempt
//   if (r.blocked) -> respond 429 with Retry-After: r.retryAfter (seconds)
//   rl.reset('login:acct:ip:name')                                           // call after a successful login
//
// check() counts every call. For logins, call it before verifying the password and reset() the
// account key on success, so only failed attempts add up toward a lockout.

function createLimiter() {
  const hits = new Map(); // key -> { n, reset, blockedUntil }

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now && (!v.blockedUntil || v.blockedUntil < now)) hits.delete(k);
  }, 60000);
  sweep.unref();

  function check(key, { max = 10, windowMs = 10 * 60 * 1000, blockMs = 0 } = {}) {
    const now = Date.now();
    let h = hits.get(key);
    if (h && h.blockedUntil && h.blockedUntil > now) return { blocked: true, retryAfter: Math.ceil((h.blockedUntil - now) / 1000) };
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs, blockedUntil: 0 }; hits.set(key, h); }
    h.n += 1;
    if (h.n > max) {
      const until = blockMs ? now + blockMs : h.reset;
      h.blockedUntil = until;
      return { blocked: true, retryAfter: Math.max(1, Math.ceil((until - now) / 1000)) };
    }
    return { blocked: false, remaining: max - h.n };
  }

  const reset = (key) => { hits.delete(key); };
  return { check, reset, _hits: hits };
}

const human = (s) => (s >= 90 ? `${Math.ceil(s / 60)} minutes` : `${s} seconds`);

module.exports = { createLimiter, human };
