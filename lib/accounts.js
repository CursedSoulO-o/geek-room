// Public accounts (people who sign up to register for events). Stored locally in SQLite:
// email + password, scrypt-hashed. No email is ever sent (the phone server has no mail service),
// so a forgotten password is reset by an admin (Admin → Accounts), who hands over a temporary one.
// A user object is always { id, email, name }.
const A = require('./auth');

class AuthError extends Error { constructor(msg, status = 400, code) { super(msg); this.status = status; this.code = code; } }
const shape = (u) => ({ id: u.id, email: String(u.email || '').toLowerCase(), name: u.name, pv: A.pv(u.password_hash) }); // pv: fingerprint of the password, kept in the session cookie only

function createAccounts(db) {
  return {
    async signup({ name, email, password }) {
      if (await db.select('users', { eq: { email }, single: true })) throw new AuthError('An account with that email already exists. Log in instead.', 409);
      const u = await db.insert('users', { email, name, password_hash: A.hashPassword(password) });
      return { user: shape(u) };
    },
    async login({ email, password }) {
      const u = await db.select('users', { eq: { email }, single: true });
      if (!u) { A.verifyPassword(password, 'scrypt$00$00'); throw new AuthError('Wrong email or password', 401); } // keeps timing similar
      if (!A.verifyPassword(password, u.password_hash)) throw new AuthError('Wrong email or password', 401);
      return shape(u);
    },
    // session check: the cookie must match a live account and its current password
    async fromSession(p) {
      if (!p || p.r !== 'u') return null;
      const u = await db.select('users', { eq: { id: p.id }, single: true });
      if (!u || A.pv(u.password_hash) !== p.pv) return null;
      return shape(u);
    },
    async changePassword(id, current, next) {
      const u = await db.select('users', { eq: { id }, single: true });
      if (!u || !A.verifyPassword(current, u.password_hash)) throw new AuthError('Current password is wrong', 400);
      const hash = A.hashPassword(next);
      await db.update('users', { id }, { password_hash: hash });
      return { id: u.id, pv: A.pv(hash) };
    },
  };
}

module.exports = { createAccounts, AuthError };
