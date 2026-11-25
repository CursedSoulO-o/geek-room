<<<<<<< HEAD
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('./lib/web'); // small built-in web layer: no npm dependencies to install

// Optional local .env (for testing on your PC). Real environment variables always win. On the phone use Phone Ops → Environment.
try {
  for (const line of fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch { /* no .env file: fine */ }
=======
require('dotenv').config({ quiet: true });
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
>>>>>>> origin/main
const { createDb } = require('./lib/db');
const A = require('./lib/auth');
const V = require('./lib/validate');
const { renderIndex, invalidate } = require('./lib/render');
const { seed } = require('./lib/seed');
const { createLimiter, human } = require('./lib/limiter');
const { createAccounts, AuthError } = require('./lib/accounts');
const EV = require('./lib/events');

const env = process.env;
const PROD = env.NODE_ENV === 'production';
<<<<<<< HEAD
const die = (msg) => { console.error('\n[startup error] ' + msg + '\n'); process.exit(1); };

let db;
try { db = createDb(env); }
catch (e) { die(`Could not open the SQLite database: ${e.message}\nThis app needs Node 22.13 or newer (node:sqlite) and a writable DATA_DIR (default ~/.geek-room-data). Node here: ${process.version}`); }
console.log(`[db] ${db.file}`);

// ---- secrets: from the Environment; the session secret is generated once and kept in DATA_DIR if not set ----
function sessionSecret() {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 24) return env.SESSION_SECRET;
  if (env.SESSION_SECRET) console.warn('[warn] SESSION_SECRET is shorter than 24 characters and was ignored');
  const f = path.join(db.dataDir, 'session-secret');
  try { const v = fs.readFileSync(f, 'utf8').trim(); if (v.length >= 24) return v; } catch { /* create below */ }
  const v = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, v, { mode: 0o600 });
  console.log('[auth] generated a session secret in ' + f);
  return v;
}
const SECRET = sessionSecret();
const ADMIN_USER = env.ADMIN_USERNAME || 'admin';
let adminHash = null; // used only when ADMIN_PASSWORD is not set in the Environment (see start-up below)
async function adminOk(username, password) {
  const u = A.safeEqual(String(username).toLowerCase(), ADMIN_USER.toLowerCase());
  const p = env.ADMIN_PASSWORD ? A.safeEqual(password, env.ADMIN_PASSWORD) : (adminHash ? A.verifyPassword(String(password), adminHash) : false);
  return u && p;
}
V.setMediaBase(db.mediaBase);
const accounts = createAccounts(db);

const TEMPLATE_FILE = path.join(__dirname, 'public/index.html');
const TEMPLATE = fs.readFileSync(TEMPLATE_FILE, 'utf8');

const app = express();
app.disable('x-powered-by');
if (PROD || env.TRUST_PROXY) app.set('trust proxy', 1); // behind the Cloudflare tunnel
// liveness check for the Deploy tab: no login, no database
app.get('/health', (req, res) => res.type('text/plain').set('Cache-Control', 'no-store').send('ok'));
app.get('/favicon.ico', (req, res) => res.redirect(301, '/assets/favicon.svg'));
=======
const hasKeys = env.SUPABASE_URL && env.SUPABASE_PUBLISHABLE_KEY && env.SUPABASE_SECRET_KEY;
const DEMO = process.argv.includes('--demo') || env.DATA_MODE === 'memory' || !hasKeys;
if (DEMO && !process.argv.includes('--demo') && env.DATA_MODE !== 'memory') {
  console.warn('\n⚠  Supabase keys not found in .env: starting in DEMO mode (nothing is saved). See README.md.\n');
}
const ADMIN_USER = env.ADMIN_USERNAME || 'admin';
const ADMIN_PASS = env.ADMIN_PASSWORD || (DEMO ? 'admin123' : '');
if (!ADMIN_PASS) { console.error('Set ADMIN_PASSWORD in .env'); process.exit(1); }
const SECRET = env.SESSION_SECRET || (DEMO ? crypto.randomBytes(32).toString('hex') : '');
if (!SECRET || SECRET.length < 24) { console.error('Set SESSION_SECRET in .env (at least 24 random characters)'); process.exit(1); }

const db = createDb(env, { demo: DEMO });
V.setMediaBase(db.mediaBase);
const accounts = createAccounts(env, db, DEMO);
const siteUrl = (req) => (env.SITE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
const TEMPLATE = fs.readFileSync(path.join(__dirname, 'public/index.html'), 'utf8');

const app = express();
app.disable('x-powered-by');
if (PROD) app.set('trust proxy', 1);
>>>>>>> origin/main
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});

// ---------- helpers ----------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (res, code, error, extra = {}) => res.status(code).json({ error, ...extra });
// ---------- rate limiting ----------
const rl = createLimiter();
const tooMany = (res, r, what = 'attempts') => {
  res.set('Retry-After', String(r.retryAfter));
  return fail(res, 429, `Too many ${what}. Try again in ${human(r.retryAfter)}.`, { retry_after: r.retryAfter });
};
// returns true (and has already replied 429) when this request is over its limit
const blocked = (res, key, opts) => { const r = rl.check(key, opts); if (r.blocked) { tooMany(res, r); return true; } return false; };
// Login protection, three layers:
//   1. whole-IP bucket: stops one machine hammering many accounts
//   2. IP + account bucket: 5 tries, then locked for 15 minutes (a successful login clears it)
//   3. a generic API bucket (below) so nothing can be spammed
const LOGIN_IP = { max: 30, windowMs: 10 * 60000, blockMs: 10 * 60000 };
const LOGIN_ACCT = { max: 5, windowMs: 15 * 60000, blockMs: 15 * 60000 };
const loginBlocked = (req, res, kind, id) => blocked(res, `login:ip:${req.ip}`, LOGIN_IP) || blocked(res, `login:${kind}:${req.ip}:${id}`, LOGIN_ACCT);
const loginOk = (req, kind, id) => rl.reset(`login:${kind}:${req.ip}:${id}`);

const setCookie = (req, res, name, value, maxAge) => {
  const secure = PROD || req.secure;
  res.append('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
};
const publicMember = (m) => ({ id: m.id, username: m.username, display_name: m.display_name, role: m.role, bio: m.bio, avatar_url: m.avatar_url, github: m.github, linkedin: m.linkedin, links: m.links || [] });

// ---------- static + pages ----------
app.use('/assets', express.static(path.join(__dirname, 'public/assets'), { etag: true, setHeaders: (res) => res.set('Cache-Control', 'no-cache') })); // always revalidate, so edits show up without a hard refresh
<<<<<<< HEAD
// uploaded images live in DATA_DIR/uploads (outside the project, so deploys keep them)
app.get('/media/*', (req, res) => {
  const rel = String(req.params[0] || '');
  if (!/^(avatars|projects)\/[A-Za-z0-9-]{1,40}\/[0-9a-f]{16}\.(jpg|png|webp)$/.test(rel)) return res.sendStatus(404);
  res.sendFile(rel, { root: db.uploadDir, maxAge: '365d', immutable: true, dotfiles: 'deny' }, (err) => { if (err && !res.headersSent) res.sendStatus(404); });
=======
if (DEMO) app.get('/media/*', (req, res) => {
  const f = db.files.get(req.params[0]);
  if (!f) return res.sendStatus(404);
  res.type(f.mime).set('Cache-Control', 'public, max-age=3600').send(f.buf);
>>>>>>> origin/main
});
const page = (file) => (req, res) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }).sendFile(path.join(__dirname, 'public', file));
app.get('/admin', page('admin.html'));
app.get('/member', page('member.html'));
<<<<<<< HEAD
app.get('/', wrap(async (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(await renderIndex(db, TEMPLATE))));
app.get('/privacy', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, 'public/privacy.html')));
app.get('/terms', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, 'public/terms.html')));
=======
app.get('/auth/callback', page('callback.html'));
app.get('/', wrap(async (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(await renderIndex(db, TEMPLATE))));
>>>>>>> origin/main
app.get('/members', wrap(async (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(await renderIndex(db, TEMPLATE, { view: 'members' }))));
app.get('/m/:u', wrap(async (req, res) => res.type('html').set('Cache-Control', 'no-cache').send(await renderIndex(db, TEMPLATE, { open: String(req.params.u).toLowerCase() }))));

// ---------- API: guards ----------
app.use('/api', (req, res, next) => {
  const r = rl.check(`api:${req.ip}`, { max: 400, windowMs: 60000, blockMs: 60000 });
  if (r.blocked) return tooMany(res, r, 'requests');
  next();
});
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'geekroom') return fail(res, 403, 'Blocked request');
  res.set('Cache-Control', 'no-store');
  next();
});
const upload = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '3mb' });
const json = express.json({ limit: '100kb' });
app.use('/api', (req, res, next) => (req.path === '/upload' ? upload : json)(req, res, next));

const isAdmin = (req) => { const p = A.verify(A.parseCookies(req.headers.cookie).gr_admin, SECRET); return !!(p && p.r === 'a'); };
const needAdmin = (req, res, next) => (isAdmin(req) ? next() : fail(res, 401, 'Please log in as admin'));
async function loadMember(req) {
  const p = A.verify(A.parseCookies(req.headers.cookie).gr_member, SECRET);
  if (!p || p.r !== 'm') return null;
  const [m, cred] = await Promise.all([db.select('members', { eq: { id: p.id }, single: true }), db.select('member_credentials', { eq: { member_id: p.id }, single: true })]);
  if (!m || !cred || A.pv(cred.password_hash) !== p.pv) return null;
  return { m, cred };
}
const needMember = (allowMustChange = false) => wrap(async (req, res, next) => {
  const s = await loadMember(req);
  if (!s) return fail(res, 401, 'Please log in');
  if (s.cred.must_change && !allowMustChange) return fail(res, 403, 'Please set a new password first', { code: 'password_change_required' });
  req.m = s.m; req.cred = s.cred;
  next();
});

// ---------- API: auth ----------
<<<<<<< HEAD
app.post('/api/auth/admin', wrap(async (req, res) => {
  const { username = '', password = '' } = req.body || {};
  const who = String(username).slice(0, 40).toLowerCase();
  if (loginBlocked(req, res, 'admin', who)) return;
  if (!(await adminOk(String(username).slice(0, 100), String(password).slice(0, 200)))) return fail(res, 401, 'Wrong username or password');
  loginOk(req, 'admin', who);
  setCookie(req, res, 'gr_admin', A.sign({ r: 'a' }, SECRET, 8 * 3600), 8 * 3600);
  res.json({ ok: true });
}));
=======
app.post('/api/auth/admin', (req, res) => {
  const { username = '', password = '' } = req.body || {};
  const who = String(username).slice(0, 40).toLowerCase();
  if (loginBlocked(req, res, 'admin', who)) return;
  const ok = A.safeEqual(username, ADMIN_USER) & A.safeEqual(password, ADMIN_PASS);
  if (!ok) return fail(res, 401, 'Wrong username or password');
  loginOk(req, 'admin', who);
  setCookie(req, res, 'gr_admin', A.sign({ r: 'a' }, SECRET, 8 * 3600), 8 * 3600);
  res.json({ ok: true });
});
>>>>>>> origin/main
app.post('/api/auth/member', wrap(async (req, res) => {
  const uname = String((req.body || {}).username || '').trim().toLowerCase();
  const password = String((req.body || {}).password || '');
  if (loginBlocked(req, res, 'member', uname.slice(0, 40))) return;
  const m = uname ? await db.select('members', { eq: { username: uname }, single: true }) : null;
  const cred = m ? await db.select('member_credentials', { eq: { member_id: m.id }, single: true }) : null;
  if (!cred) { A.verifyPassword(password, 'scrypt$00$00'); return fail(res, 401, 'Wrong User ID or password'); } // keeps timing similar
  if (!A.verifyPassword(password, cred.password_hash)) return fail(res, 401, 'Wrong User ID or password');
  loginOk(req, 'member', uname.slice(0, 40));
  setCookie(req, res, 'gr_member', A.sign({ r: 'm', id: m.id, pv: A.pv(cred.password_hash) }, SECRET, 7 * 86400), 7 * 86400);
  res.json({ ok: true, must_change: cred.must_change });
}));
app.post('/api/auth/logout', (req, res) => {
  const role = (req.body || {}).role;
  if (!role || role === 'admin') setCookie(req, res, 'gr_admin', '', 0);
  if (!role || role === 'member') setCookie(req, res, 'gr_member', '', 0);
  if (!role || role === 'user') setCookie(req, res, 'gr_user', '', 0);
  res.json({ ok: true });
});
app.get('/api/auth/me', wrap(async (req, res) => {
  const s = await loadMember(req);
<<<<<<< HEAD
  const u = await loadUser(req);
  res.json({ admin: isAdmin(req), member: s ? { ...publicMember(s.m), must_change: s.cred.must_change } : null, user: u && pubUser(u) });
=======
  res.json({ admin: isAdmin(req), member: s ? { ...publicMember(s.m), must_change: s.cred.must_change } : null, user: loadUser(req), google: accounts.google, demo: DEMO });
>>>>>>> origin/main
}));

// ---------- API: public accounts (people who register for events) ----------
const USER_TTL = 14 * 86400;
<<<<<<< HEAD
const pubUser = (u) => ({ id: u.id, email: u.email, name: u.name });
const loginUser = (req, res, u) => setCookie(req, res, 'gr_user', A.sign({ r: 'u', id: u.id, pv: u.pv }, SECRET, USER_TTL), USER_TTL);
const loadUser = (req) => accounts.fromSession(A.verify(A.parseCookies(req.headers.cookie).gr_user, SECRET));
app.post('/api/auth/signup', wrap(async (req, res) => {
  if (blocked(res, `signup:ip:${req.ip}`, { max: 8, windowMs: 60 * 60000, blockMs: 30 * 60000 })) return;
  const v = V.signup(req.body || {});
  let r;
  try { r = await accounts.signup(v); }
  catch (e) { if (e instanceof AuthError) return fail(res, e.status, e.message, e.code ? { code: e.code } : {}); throw e; }
  loginUser(req, res, r.user);
  res.status(201).json({ ok: true, user: pubUser(r.user) });
=======
const loginUser = (req, res, u) => setCookie(req, res, 'gr_user', A.sign({ r: 'u', id: u.id, email: u.email, name: u.name }, SECRET, USER_TTL), USER_TTL);
function loadUser(req) {
  const p = A.verify(A.parseCookies(req.headers.cookie).gr_user, SECRET);
  return p && p.r === 'u' ? { id: p.id, email: p.email, name: p.name } : null;
}
app.post('/api/auth/signup', wrap(async (req, res) => {
  if (blocked(res, `signup:ip:${req.ip}`, { max: 8, windowMs: 60 * 60000, blockMs: 30 * 60000 })) return;
  const v = V.signup(req.body || {});
  const r = await accounts.signup(v, siteUrl(req) + '/auth/callback');
  if (r.confirm) return res.status(201).json({ ok: true, confirm: true });
  loginUser(req, res, r.user);
  res.status(201).json({ ok: true, user: r.user });
>>>>>>> origin/main
}));
app.post('/api/auth/login', wrap(async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase().slice(0, 120);
  const password = String((req.body || {}).password || '').slice(0, 200);
  if (loginBlocked(req, res, 'user', email)) return;
  let u;
  try { u = await accounts.login({ email, password }); }
  catch (e) { if (e instanceof AuthError) return fail(res, e.status, e.message, e.code ? { code: e.code } : {}); throw e; }
  loginOk(req, 'user', email);
  loginUser(req, res, u);
<<<<<<< HEAD
  res.json({ ok: true, user: pubUser(u) });
}));
app.post('/api/auth/password', wrap(async (req, res) => {
  const u = await loadUser(req);
  if (!u) return fail(res, 401, 'Please log in');
  if (blocked(res, 'upw:' + u.id, { max: 8, windowMs: 15 * 60000, blockMs: 15 * 60000 })) return;
  const next = V.password((req.body || {}).next);
  let r;
  try { r = await accounts.changePassword(u.id, String((req.body || {}).current || ''), next); }
  catch (e) { if (e instanceof AuthError) return fail(res, e.status, e.message); throw e; }
  loginUser(req, res, { ...u, pv: r.pv });
  res.json({ ok: true });
=======
  res.json({ ok: true, user: u });
}));
// Google / email-confirmation redirects come back to /auth/callback with a token; the page posts it here
app.post('/api/auth/oauth', wrap(async (req, res) => {
  if (blocked(res, `oauth:ip:${req.ip}`, { max: 20, windowMs: 10 * 60000, blockMs: 10 * 60000 })) return;
  const u = await accounts.fromToken((req.body || {}).access_token);
  loginUser(req, res, u);
  res.json({ ok: true, user: u });
}));
app.get('/api/auth/google', (req, res) => {
  const url = accounts.googleUrl(siteUrl(req) + '/auth/callback');
  if (!url) return res.redirect('/?auth=google-off');
  res.redirect(url);
});
app.post('/api/auth/forgot', wrap(async (req, res) => {
  if (blocked(res, `forgot:ip:${req.ip}`, { max: 5, windowMs: 60 * 60000, blockMs: 30 * 60000 })) return;
  const email = V.email((req.body || {}).email);
  await accounts.forgot(email, siteUrl(req) + '/auth/callback');
  res.json({ ok: true }); // same answer whether or not the address has an account
}));
app.post('/api/auth/reset', wrap(async (req, res) => {
  if (blocked(res, `reset:ip:${req.ip}`, { max: 10, windowMs: 60 * 60000, blockMs: 30 * 60000 })) return;
  const u = await accounts.reset((req.body || {}).access_token, V.password((req.body || {}).password));
  loginUser(req, res, u);
  res.json({ ok: true, user: u });
>>>>>>> origin/main
}));

// who is acting: a signed-up public user, or a Geek Room member logged in with their User ID
async function identity(req) {
<<<<<<< HEAD
  const u = await loadUser(req);
=======
  const u = loadUser(req);
>>>>>>> origin/main
  if (u) return { kind: 'user', id: u.id, email: u.email, name: u.name };
  const s = await loadMember(req);
  if (s && !s.cred.must_change) return { kind: 'member', id: s.m.id, email: '', name: s.m.display_name };
  return null;
}
const idKey = (who) => (who.kind === 'user' ? { user_id: who.id } : { member_id: who.id });

// ---------- API: image upload (admin, or a member for themselves) ----------
const sniff = (b) => (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? ['jpg', 'image/jpeg']
  : b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' ? ['png', 'image/png']
  : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' ? ['webp', 'image/webp'] : null);
app.post('/api/upload', wrap(async (req, res) => {
  let owner;
  if (isAdmin(req)) owner = /^[0-9a-f-]{36}$/.test(req.query.member || '') ? req.query.member : 'club';
  else {
    const s = await loadMember(req);
    if (!s) return fail(res, 401, 'Please log in');
    if (s.cred.must_change) return fail(res, 403, 'Please set a new password first', { code: 'password_change_required' });
    owner = s.m.id;
  }
  const kind = req.query.kind === 'avatar' ? 'avatars' : 'projects';
  if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'Upload a JPEG, PNG or WebP image (max 3 MB)');
  const t = sniff(req.body);
  if (!t) return fail(res, 400, 'That file is not a valid JPEG, PNG or WebP image');
  const url = await db.upload(`${kind}/${owner}/${crypto.randomBytes(8).toString('hex')}.${t[0]}`, req.body, t[1]);
  res.json({ url });
}));

// ---------- API: admin ----------
const A_ = express.Router();
A_.use(needAdmin);
const touch = () => invalidate();
// one registration change at a time per event, so two people can never grab the last spot together
const locks = new Map();
const withLock = (key, fn) => {
  const run = (locks.get(key) || Promise.resolve()).then(fn, fn);
  const tail = run.catch(() => {});
  locks.set(key, tail);
  tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
};
// move people off the waitlist (oldest first) while there are free spots
async function promote(ev) {
  const regs = await db.select('registrations', { eq: { event_id: ev.id }, order: [['created_at']] });
  let taken = regs.filter((r) => EV.COUNTS.includes(r.status)).length;
  for (const r of regs.filter((x) => x.status === 'waitlist')) {
    if (ev.capacity && taken >= ev.capacity) break;
    await db.update('registrations', { id: r.id }, { status: 'registered' });
    taken++;
  }
}

A_.get('/members', wrap(async (req, res) => {
  const [ms, ps] = await Promise.all([db.select('members', { order: [['sort_order'], ['created_at']] }), db.select('projects')]);
  res.json(ms.map((m) => ({ ...m, project_count: ps.filter((p) => p.member_id === m.id).length })));
}));
A_.post('/members', wrap(async (req, res) => {
  const b = req.body || {};
  const uname = V.username(b.username);
  if (await db.select('members', { eq: { username: uname }, single: true })) return fail(res, 409, 'That User ID is already taken');
  const patch = V.member({ display_name: b.display_name, member_type: b.member_type, department: b.department }, { admin: true });
  if (!patch.display_name) throw new V.VErr('Name is required');
  const m = await db.insert('members', { username: uname, ...patch, sort_order: ((await db.select('members')).length + 1) * 10 });
  const password = A.genPassword();
  try { await db.insert('member_credentials', { member_id: m.id, password_hash: A.hashPassword(password), must_change: true }); }
  catch (e) { await db.remove('members', { id: m.id }); throw e; }
  touch();
  res.status(201).json({ member: m, password });
}));
A_.patch('/members/:id', wrap(async (req, res) => {
  const patch = V.member(req.body || {}, { admin: true });
  if (!Object.keys(patch).length) return fail(res, 400, 'Nothing to update');
  const rows = await db.update('members', { id: req.params.id }, patch);
  if (!rows.length) return fail(res, 404, 'Member not found');
  touch();
  res.json(rows[0]);
}));
A_.post('/members/:id/reset-password', wrap(async (req, res) => {
  const password = A.genPassword();
  const rows = await db.update('member_credentials', { member_id: req.params.id }, { password_hash: A.hashPassword(password), must_change: true });
  if (!rows.length) return fail(res, 404, 'Member not found');
  res.json({ password });
}));
A_.delete('/members/:id', wrap(async (req, res) => {
  await db.remove('projects', { member_id: req.params.id });
  await db.update('registrations', { member_id: req.params.id }, { member_id: null });
  await db.remove('member_credentials', { member_id: req.params.id });
  await db.remove('members', { id: req.params.id });
  touch();
  res.json({ ok: true });
}));

A_.get('/projects', wrap(async (req, res) => res.json(await db.select('projects', { order: [['sort_order'], ['created_at']] }))));
A_.post('/projects', wrap(async (req, res) => {
  const p = V.project(req.body || {}, { admin: true, create: true });
  res.status(201).json(await db.insert('projects', { member_id: null, featured: !p.member_id, ...p })); touch();
}));
A_.patch('/projects/:id', wrap(async (req, res) => {
  const rows = await db.update('projects', { id: req.params.id }, V.project(req.body || {}, { admin: true }));
  if (!rows.length) return fail(res, 404, 'Project not found');
  touch(); res.json(rows[0]);
}));
A_.delete('/projects/:id', wrap(async (req, res) => { await db.remove('projects', { id: req.params.id }); touch(); res.json({ ok: true }); }));

A_.get('/events', wrap(async (req, res) => res.json(await db.select('events', { order: [['sort_order'], ['event_date']] }))));
A_.post('/events', wrap(async (req, res) => { const r = await db.insert('events', V.event(req.body || {}, { create: true })); touch(); res.status(201).json(r); }));
A_.patch('/events/:id', wrap(async (req, res) => {
  const rows = await db.update('events', { id: req.params.id }, V.event(req.body || {}, {}));
  if (!rows.length) return fail(res, 404, 'Event not found');
  await withLock(rows[0].id, () => promote(rows[0])); // a bigger capacity lets people off the waitlist
  touch(); res.json(rows[0]);
}));
A_.delete('/events/:id', wrap(async (req, res) => { await db.remove('registrations', { event_id: req.params.id }); await db.remove('events', { id: req.params.id }); touch(); res.json({ ok: true }); }));


// ----- registrations (everyone who signed up for an event) -----
const csvCell = (v) => {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; // stop spreadsheet formula injection
  return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
};
async function regRows(eventId) {
  const [regs, events] = await Promise.all([db.select('registrations', { eq: eventId ? { event_id: eventId } : undefined, order: [['created_at', false]] }), db.select('events')]);
  const ev = new Map(events.map((e) => [e.id, e]));
  return regs.map((r) => ({ ...r, event_title: (ev.get(r.event_id) || {}).title || '(deleted event)', event_date: (ev.get(r.event_id) || {}).event_date || null }));
}
A_.get('/registrations', wrap(async (req, res) => res.json(await regRows(/^[0-9a-f-]{36}$/.test(req.query.event || '') ? req.query.event : null))));
A_.get('/registrations.csv', wrap(async (req, res) => {
  const rows = await regRows(/^[0-9a-f-]{36}$/.test(req.query.event || '') ? req.query.event : null);
  const head = ['Event', 'Event date', 'Name', 'Email', 'Phone', 'Enrollment no.', 'Course / year', 'Team', 'Teammates', 'Status', 'Account', 'Registered at', 'Note', 'Admin note'];
  const lines = [head.map(csvCell).join(',')].concat(rows.map((r) => [r.event_title, r.event_date, r.name, r.email, r.phone, r.enrollment, r.course, r.team_name,
    (r.team_members || []).map((t) => t.name + (t.email ? ` <${t.email}>` : '')).join('; '), r.status, r.member_id ? 'Member' : 'Public', r.created_at, r.note, r.admin_note].map(csvCell).join(',')));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="geek-room-registrations.csv"' }).send('﻿' + lines.join('\r\n'));
}));
A_.patch('/registrations/:id', wrap(async (req, res) => {
  const cur = await db.select('registrations', { eq: { id: req.params.id }, single: true });
  if (!cur) return fail(res, 404, 'Registration not found');
  const patch = V.registrationAdmin(req.body || {});
  if (!Object.keys(patch).length) return fail(res, 400, 'Nothing to update');
  await withLock(cur.event_id, async () => {
    await db.update('registrations', { id: cur.id }, patch);
    const ev = await db.select('events', { eq: { id: cur.event_id }, single: true });
    if (ev) await promote(ev);
  });
  touch();
  res.json(await db.select('registrations', { eq: { id: cur.id }, single: true }));
}));
A_.delete('/registrations/:id', wrap(async (req, res) => {
  const cur = await db.select('registrations', { eq: { id: req.params.id }, single: true });
  if (!cur) return res.json({ ok: true });
  await withLock(cur.event_id, async () => {
    await db.remove('registrations', { id: cur.id });
    const ev = await db.select('events', { eq: { id: cur.event_id }, single: true });
    if (ev) await promote(ev);
  });
  touch(); res.json({ ok: true });
}));

// ----- news / announcements -----
A_.get('/news', wrap(async (req, res) => res.json(await db.select('announcements', { order: [['created_at', false]] }))));
A_.post('/news', wrap(async (req, res) => { const r = await db.insert('announcements', V.announcement(req.body || {}, { create: true })); touch(); res.status(201).json(r); }));
A_.patch('/news/:id', wrap(async (req, res) => {
  const rows = await db.update('announcements', { id: req.params.id }, V.announcement(req.body || {}, {}));
  if (!rows.length) return fail(res, 404, 'Not found');
  touch(); res.json(rows[0]);
}));
A_.delete('/news/:id', wrap(async (req, res) => { await db.remove('announcements', { id: req.params.id }); touch(); res.json({ ok: true }); }));

// ----- calendar: important dates (events show up on the calendar automatically) -----
A_.get('/dates', wrap(async (req, res) => res.json(await db.select('important_dates', { order: [['date_on']] }))));
A_.post('/dates', wrap(async (req, res) => { const r = await db.insert('important_dates', V.importantDate(req.body || {}, { create: true })); touch(); res.status(201).json(r); }));
A_.patch('/dates/:id', wrap(async (req, res) => {
  const rows = await db.update('important_dates', { id: req.params.id }, V.importantDate(req.body || {}, {}));
  if (!rows.length) return fail(res, 404, 'Not found');
  touch(); res.json(rows[0]);
}));
A_.delete('/dates/:id', wrap(async (req, res) => { await db.remove('important_dates', { id: req.params.id }); touch(); res.json({ ok: true }); }));

// ----- Instagram posts and reels -----
A_.get('/social', wrap(async (req, res) => res.json(await db.select('social_posts', { order: [['sort_order'], ['created_at', false]] }))));
A_.post('/social', wrap(async (req, res) => {
  const p = V.social(req.body || {}, { create: true });
  if (!('sort_order' in p)) p.sort_order = 100;
  const r = await db.insert('social_posts', p); touch(); res.status(201).json(r);
}));
A_.patch('/social/:id', wrap(async (req, res) => {
  const rows = await db.update('social_posts', { id: req.params.id }, V.social(req.body || {}, {}));
  if (!rows.length) return fail(res, 404, 'Not found');
  touch(); res.json(rows[0]);
}));
A_.delete('/social/:id', wrap(async (req, res) => { await db.remove('social_posts', { id: req.params.id }); touch(); res.json({ ok: true }); }));

<<<<<<< HEAD
// ----- public accounts (people who signed up on the website). No email is sent, so the admin resets passwords. -----
A_.get('/accounts', wrap(async (req, res) => {
  const [us, regs] = await Promise.all([db.select('users', { order: [['created_at', false]] }), db.select('registrations')]);
  res.json(us.map((u) => ({ id: u.id, email: u.email, name: u.name, created_at: u.created_at, registrations: regs.filter((r) => r.user_id === u.id && r.status !== 'cancelled').length })));
}));
A_.post('/accounts/:id/reset-password', wrap(async (req, res) => {
  const password = A.genPassword();
  const rows = await db.update('users', { id: req.params.id }, { password_hash: A.hashPassword(password) });
  if (!rows.length) return fail(res, 404, 'Account not found');
  res.json({ password });
}));
A_.delete('/accounts/:id', wrap(async (req, res) => { await db.remove('users', { id: req.params.id }); touch(); res.json({ ok: true }); }));

=======
>>>>>>> origin/main
A_.get('/settings', wrap(async (req, res) => {
  const [r, so] = await Promise.all([db.select('site_settings', { eq: { key: 'stats' }, single: true }), db.select('site_settings', { eq: { key: 'social' }, single: true })]);
  res.json({ stats: (r && r.value) || { members: 0, events: 0, projects: 0 }, social: (so && so.value) || { handle: '' } });
}));
A_.put('/settings', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.stats) await db.upsert('site_settings', { key: 'stats', value: V.stats(b.stats) }, 'key');
  if (b.social) await db.upsert('site_settings', { key: 'social', value: { handle: V.handle(b.social.handle) } }, 'key');
  touch(); res.json({ ok: true });
}));
app.use('/api/admin', A_);

// ---------- API: member (their own profile and projects) ----------
const M_ = express.Router();
M_.post('/password', needMember(true), wrap(async (req, res) => {
  const { current = '', next = '' } = req.body || {};
  if (blocked(res, 'pw:' + req.m.id, { max: 8, windowMs: 15 * 60000, blockMs: 15 * 60000 })) return;
  if (!A.verifyPassword(String(current), req.cred.password_hash)) return fail(res, 400, 'Current password is wrong');
  const pw = V.password(next);
  if (pw === current) return fail(res, 400, 'Choose a password different from the current one');
  const hash = A.hashPassword(pw);
  await db.update('member_credentials', { member_id: req.m.id }, { password_hash: hash, must_change: false });
  setCookie(req, res, 'gr_member', A.sign({ r: 'm', id: req.m.id, pv: A.pv(hash) }, SECRET, 7 * 86400), 7 * 86400);
  res.json({ ok: true });
}));
M_.get('/', needMember(), (req, res) => res.json(publicMember(req.m)));
M_.patch('/', needMember(), wrap(async (req, res) => {
  const patch = V.member(req.body || {}, { admin: false });
  if (!Object.keys(patch).length) return fail(res, 400, 'Nothing to update');
  const rows = await db.update('members', { id: req.m.id }, patch);
  touch(); res.json(publicMember(rows[0]));
}));
M_.get('/projects', needMember(), wrap(async (req, res) => res.json(await db.select('projects', { eq: { member_id: req.m.id }, order: [['sort_order'], ['created_at']] }))));
M_.post('/projects', needMember(), wrap(async (req, res) => {
  if ((await db.select('projects', { eq: { member_id: req.m.id } })).length >= 24) return fail(res, 400, 'You can have up to 24 projects');
  const p = V.project(req.body || {}, { admin: false, create: true });
  const r = await db.insert('projects', { ...p, member_id: req.m.id, featured: false });
  touch(); res.status(201).json(r);
}));
const own = wrap(async (req, res, next) => {
  const p = await db.select('projects', { eq: { id: req.params.id }, single: true });
  if (!p || p.member_id !== req.m.id) return fail(res, 404, 'Project not found');
  next();
});
M_.patch('/projects/:id', needMember(), own, wrap(async (req, res) => {
  const rows = await db.update('projects', { id: req.params.id }, V.project(req.body || {}, { admin: false }));
  touch(); res.json(rows[0]);
}));
M_.delete('/projects/:id', needMember(), own, wrap(async (req, res) => { await db.remove('projects', { id: req.params.id }); touch(); res.json({ ok: true }); }));
app.use('/api/me', M_);


// ---------- API: events + registration (public list; registering needs an account or a member login) ----------
const findMine = (regs, who) => regs.find((r) => (who.kind === 'user' ? r.user_id === who.id : r.member_id === who.id));
app.get('/api/events', wrap(async (req, res) => {
  const [events, regs, dates, who] = await Promise.all([
    db.select('events', { order: [['event_date'], ['sort_order']] }), db.select('registrations'),
    db.select('important_dates', { order: [['date_on']] }), identity(req)]);
  const taken = EV.takenByEvent(regs);
  const mine = {};
  if (who) for (const r of regs) if (findMine([r], who) && r.status !== 'cancelled') mine[r.event_id] = r.status;
  res.json({
    events: events.map((e) => EV.publicEvent(e, taken.get(e.id) || 0)), mine,
    dates: dates.map((d) => ({ id: d.id, title: d.title, note: d.note, date: d.date_on, kind: d.kind })),
    who: who && { kind: who.kind, name: who.name, email: who.email },
  });
}));
app.get('/api/my/registrations', wrap(async (req, res) => {
  const who = await identity(req);
  if (!who) return fail(res, 401, 'Please log in');
  const [regs, events] = await Promise.all([db.select('registrations', { eq: idKey(who), order: [['created_at', false]] }), db.select('events')]);
  const ev = new Map(events.map((e) => [e.id, e]));
  res.json(regs.filter((r) => r.status !== 'cancelled' && ev.has(r.event_id)).map((r) => ({
    id: r.id, event_id: r.event_id, status: r.status, team_name: r.team_name, team_members: r.team_members, created_at: r.created_at,
    event: { id: r.event_id, title: ev.get(r.event_id).title, date: ev.get(r.event_id).event_date, venue: ev.get(r.event_id).venue, time: ev.get(r.event_id).start_time },
  })));
}));

app.post('/api/events/:id/register', wrap(async (req, res) => {
  const who = await identity(req);
  if (!who) return fail(res, 401, 'Log in or create an account to register', { code: 'login_required' });
  if (blocked(res, `reg:${who.kind}:${who.id}`, { max: 12, windowMs: 10 * 60000, blockMs: 10 * 60000 })) return;
  if (blocked(res, `reg:ip:${req.ip}`, { max: 40, windowMs: 10 * 60000, blockMs: 10 * 60000 })) return;
  const out = await withLock(req.params.id, async () => {
    const ev = await db.select('events', { eq: { id: req.params.id }, single: true });
    if (!ev) return { code: 404, error: 'Event not found' };
    const regs = await db.select('registrations', { eq: { event_id: ev.id } });
    const taken = EV.takenByEvent(regs).get(ev.id) || 0;
    const state = EV.regState(ev, taken);
    if (state === 'past') return { code: 400, error: 'This event has already happened' };
    if (state === 'none') return { code: 400, error: 'Registration is not open for this event' };
    if (state === 'closed') return { code: 400, error: 'Registration for this event has closed' };
    const mine = findMine(regs, who);
    if (mine && mine.status !== 'cancelled') return { code: 409, error: 'You are already registered for this event' };
    const body = { ...(req.body || {}) };
    if (who.kind === 'user') body.email = who.email;
    const d = V.registration(body, ev);
    const status = state === 'full' ? 'waitlist' : 'registered';
    const row = mine ? (await db.update('registrations', { id: mine.id }, { ...d, status, admin_note: '' }))[0]
      : await db.insert('registrations', { event_id: ev.id, ...idKey(who), ...d, status });
    return { code: 201, body: { ok: true, status: row.status, registration: { id: row.id, status: row.status, team_name: row.team_name } } };
  });
  touch();
  if (out.error) return fail(res, out.code, out.error);
  res.status(201).json(out.body);
}));

app.delete('/api/events/:id/register', wrap(async (req, res) => {
  const who = await identity(req);
  if (!who) return fail(res, 401, 'Please log in', { code: 'login_required' });
  await withLock(req.params.id, async () => {
    const ev = await db.select('events', { eq: { id: req.params.id }, single: true });
    const regs = await db.select('registrations', { eq: { event_id: req.params.id } });
    const mine = findMine(regs, who);
    if (!mine || mine.status === 'cancelled') return;
    await db.update('registrations', { id: mine.id }, { status: 'cancelled' });
    if (ev) await promote(ev);
  });
  touch(); res.json({ ok: true });
}));

// ---------- errors ----------
app.use('/api', (req, res) => fail(res, 404, 'Not found'));
app.use((req, res) => res.status(404).type('html').send('<meta charset=utf-8><body style="background:#0a0a0a;color:#e9e6df;font:16px monospace;padding:3rem"><h1>404</h1><a style="color:#19c6d6" href="/">← Back to Geek Room</a>'));
app.use((err, req, res, next) => {
  if (err instanceof V.VErr) return fail(res, 400, err.message);
  if (err && err.type === 'entity.too.large') return fail(res, 413, 'That file is too large (max 3 MB)');
<<<<<<< HEAD
  if (err && (err.type === 'entity.parse.failed' || err.type === 'params.decode')) return fail(res, 400, 'Malformed request');
=======
  if (err && err.type === 'entity.parse.failed') return fail(res, 400, 'Malformed request');
>>>>>>> origin/main
  console.error('[error]', err);
  if (req.path.startsWith('/api')) return fail(res, 500, 'Something went wrong on the server');
  res.status(500).send('Server error');
});

<<<<<<< HEAD
// ---------- start-up ----------
const PORT = +env.PORT || 3000;
const BACKUP_DIR = env.BACKUP_DIR === 'off' ? null : (env.BACKUP_DIR || path.join(db.dataDir, 'backups'));
const BACKUP_KEEP = Math.max(1, +env.BACKUP_KEEP || 7);
function runBackup(why) {
  if (!BACKUP_DIR) return;
  try { console.log(`[backup] ${why}: ${db.backup(BACKUP_DIR, BACKUP_KEEP)}`); }
  catch (e) { console.error('[backup] failed:', e.message); }
}

async function prepare() {
  // admin password: the Environment wins; otherwise one is generated once and only its hash is stored
  const meta = await db.select('meta', { eq: { key: 'admin_hash' }, single: true });
  if (env.ADMIN_PASSWORD) {
    if (env.ADMIN_PASSWORD.length < 8) console.warn('[warn] ADMIN_PASSWORD is shorter than 8 characters. Use a long passphrase.');
  } else if (meta) adminHash = meta.value;
  else {
    const pw = A.genPassword(16);
    adminHash = A.hashPassword(pw);
    await db.insert('meta', { key: 'admin_hash', value: adminHash });
    console.log(`\n  ADMIN_PASSWORD is not set, so one was generated. SHOWN ONCE:\n    username: ${ADMIN_USER}\n    password: ${pw}\n  Set ADMIN_PASSWORD in the Environment to choose your own (it then replaces this one).\n`);
  }
  // first start on an empty database: load the default Geek Room content once (SEED_SAMPLE=off to skip)
  if (env.SEED_SAMPLE !== 'off' && !(await db.select('meta', { eq: { key: 'seeded' }, single: true }))) {
    const made = await seed(db);
    await db.insert('meta', { key: 'seeded', value: new Date().toISOString() });
    if (made.length) {
      console.log('\n  Loaded the default content. Temporary member logins (SHOWN ONCE; members must change them at first login):');
      made.forEach((m) => console.log('    ' + m.username.padEnd(10) + m.password));
      console.log('  You can reset any password later from Admin → Members.\n');
    }
  }
}

prepare().then(() => {
  const server = app.listen(PORT, '0.0.0.0', () => console.log(`\n  Geek Room listening on 0.0.0.0:${PORT}  (health: /health, admin: /admin)\n`));
  server.on('error', (e) => die(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use` : e.message));

  // one consistent database copy per day (BACKUP_TIME=HH:MM local time, default 03:00; BACKUP_DIR=off disables)
  if (BACKUP_DIR) {
    const [bh, bm] = String(env.BACKUP_TIME || '03:00').split(':').map((x) => +x || 0);
    const tick = () => { const n = new Date(); if ((n.getHours() * 60 + n.getMinutes() >= bh * 60 + bm) && !db.hasBackupToday(BACKUP_DIR)) runBackup('daily'); };
    setInterval(tick, 60000).unref();
    setTimeout(tick, 5000).unref();
  }

  let closing = false;
  const stop = (sig) => {
    if (closing) return; closing = true;
    console.log(`[exit] ${sig}: closing`);
    const t = setTimeout(() => process.exit(0), 4000); t.unref();
    server.close(() => { db.close(); process.exit(0); });
    if (server.closeIdleConnections) server.closeIdleConnections();
  };
  process.on('SIGTERM', () => stop('SIGTERM'));
  process.on('SIGINT', () => stop('SIGINT'));
}).catch((e) => die('Start-up failed: ' + (e && e.stack || e)));
=======
const PORT = +env.PORT || 3000;
(async () => {
  if (DEMO) {
    const made = await seed(db);
    console.log('\n  DEMO MODE: data lives in memory and is lost when you stop the server.');
    console.log(`  Admin panel : http://localhost:${PORT}/admin   (${ADMIN_USER} / ${ADMIN_PASS})`);
    console.log('  Member logins (members must change the password on first login):');
    made.forEach((m) => console.log('    ' + m.username.padEnd(9) + m.password));
  }
  app.listen(PORT, () => console.log(`\n  Geek Room running → http://localhost:${PORT}\n`));
})();
>>>>>>> origin/main
