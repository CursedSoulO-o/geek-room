<<<<<<< HEAD
<<<<<<< HEAD
=======
<<<<<<< HEAD
>>>>>>> origin/main
=======
>>>>>>> 5616128 (ai_chat_bot)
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
<<<<<<< HEAD
<<<<<<< HEAD
=======
=======
// Public accounts (people who sign up to register for events).
//   Supabase mode: Supabase Auth is the identity provider (email + password, Google, password-reset emails).
//   Demo mode    : a small in-memory user table, so everything can be tried without Supabase. Google is off.
// Both return the same small user object: { id, email, name }.
const crypto = require('crypto');
const A = require('./auth');

class AuthError extends Error { constructor(msg, status = 400, code) { super(msg); this.status = status; this.code = code; } }

const nameOf = (u) => {
  const m = (u && u.user_metadata) || {};
  return String(m.full_name || m.name || (u && u.email ? u.email.split('@')[0] : 'Guest')).slice(0, 80);
};
const shape = (u) => ({ id: u.id, email: String(u.email || '').toLowerCase(), name: nameOf(u) });

function supabaseAccounts({ url, publishable, secret }) {
  const { createClient } = require('@supabase/supabase-js');
  const opt = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
  const pub = () => createClient(url, publishable, opt);   // fresh, stateless client per call
  const adm = createClient(url, secret, opt);
  const clean = (m) => {
    m = String(m || '');
    if (/invalid login/i.test(m)) return new AuthError('Wrong email or password', 401);
    if (/not confirmed/i.test(m)) return new AuthError('Please confirm your email first. Check your inbox for the link we sent.', 403, 'email_not_confirmed');
    if (/password/i.test(m) && /(short|least|weak|characters)/i.test(m)) return new AuthError(m, 400);
    if (/rate limit|too many|security purposes/i.test(m)) return new AuthError('Too many emails sent. Wait a minute and try again.', 429);
    if (/signups? (are )?(not allowed|disabled)/i.test(m)) return new AuthError('Sign-ups are turned off in Supabase (Authentication → Providers → Email).', 403);
    return new AuthError('Could not complete that. Please try again.', 400);
  };
  return {
    mode: 'supabase', google: true,
    async signup({ name, email, password }, redirectTo) {
      const { data, error } = await pub().auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: redirectTo } });
      if (error) throw clean(error.message);
      // when email confirmation is on, there is no session yet; an existing address comes back with no identities
      if (!data.session || !data.user) return { confirm: true };
      return { user: shape(data.user) };
    },
    async login({ email, password }) {
      const { data, error } = await pub().auth.signInWithPassword({ email, password });
      if (error || !data.user) throw clean(error && error.message);
      return shape(data.user);
    },
    async fromToken(token) {           // after Google / email-confirm redirect
      const { data, error } = await pub().auth.getUser(String(token || ''));
      if (error || !data.user) throw new AuthError('That sign-in link is invalid or has expired', 401);
      return shape(data.user);
    },
    async forgot(email, redirectTo) {  // never reveals whether the address exists
      await pub().auth.resetPasswordForEmail(email, { redirectTo }).catch(() => {});
    },
    async reset(token, password) {
      const u = await this.fromToken(token);
      const { error } = await adm.auth.admin.updateUserById(u.id, { password });
      if (error) throw clean(error.message);
      return u;
    },
    googleUrl(redirectTo) {
      return `${url.replace(/\/+$/, '')}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(redirectTo)}`;
>>>>>>> origin/main
>>>>>>> origin/main
=======
>>>>>>> 5616128 (ai_chat_bot)
    },
  };
}

<<<<<<< HEAD
<<<<<<< HEAD
module.exports = { createAccounts, AuthError };
=======
<<<<<<< HEAD
module.exports = { createAccounts, AuthError };
=======
function demoAccounts(db) {
  return {
    mode: 'demo', google: false,
    async signup({ name, email, password }) {
      if (await db.select('demo_users', { eq: { email }, single: true })) throw new AuthError('An account with that email already exists. Log in instead.', 409);
      const u = await db.insert('demo_users', { email, name, password_hash: A.hashPassword(password) });
      return { user: { id: u.id, email, name } };
    },
    async login({ email, password }) {
      const u = await db.select('demo_users', { eq: { email }, single: true });
      if (!u) { A.verifyPassword(password, 'scrypt$00$00'); throw new AuthError('Wrong email or password', 401); }
      if (!A.verifyPassword(password, u.password_hash)) throw new AuthError('Wrong email or password', 401);
      return { id: u.id, email: u.email, name: u.name };
    },
    async fromToken() { throw new AuthError('Google and email links need Supabase. Demo mode uses email and password only.', 400); },
    async forgot() { /* nothing to send in demo mode */ },
    async reset() { throw new AuthError('Password reset needs Supabase', 400); },
    googleUrl() { return null; },
  };
}

module.exports = { createAccounts: (env, db, demo) => (demo ? demoAccounts(db) : supabaseAccounts({ url: env.SUPABASE_URL, publishable: env.SUPABASE_PUBLISHABLE_KEY, secret: env.SUPABASE_SECRET_KEY })), AuthError };
>>>>>>> origin/main
>>>>>>> origin/main
=======
module.exports = { createAccounts, AuthError };
>>>>>>> 5616128 (ai_chat_bot)
