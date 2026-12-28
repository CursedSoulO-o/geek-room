// Built by Madhav Harjai & Vicky Sahu — Geek Room (BVIMR Campus Chapter)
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
const { createDb } = require('./lib/db');
const A = require('./lib/auth');
const V = require('./lib/validate');
const { renderIndex, invalidate } = require('./lib/render');
const L = require('./lib/layout');
const { seed } = require('./lib/seed');
const { createLimiter, human } = require('./lib/limiter');
const { createAccounts, AuthError } = require('./lib/accounts');
const EV = require('./lib/events');
const ROLES = require('./lib/roles');
const { createAudit } = require('./lib/audit');
const { createGoogle } = require('./lib/google');
const { createConfig, PROVIDERS } = require('./lib/ai/config');
const { createProvider, AIUnavailable } = require('./lib/ai/provider');
const { createKb } = require('./lib/ai/kb');
const { createSiteKb } = require('./lib/ai/site-kb');
const { createEngine } = require('./lib/ai/engine');

const env = process.env;
const PROD = env.NODE_ENV === 'production';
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
const { checkEmbed } = require('./lib/embed');
// Decides whether a project's live preview can really be shown (see lib/embed.js); the result is kept on the project.
let originCache = '';
async function siteOrigin(req) { // remembered, so the hourly re-check knows this site's own address
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  if (req) { const o = `${req.protocol}://${req.get('host')}`; if (o !== originCache) { originCache = o; await db.upsert('meta', { key: 'site_origin', value: o }, 'key'); } return o; }
  if (!originCache) { const r = await db.select('meta', { eq: { key: 'site_origin' }, single: true }); originCache = r ? r.value : ''; }
  return originCache;
}
async function applyEmbed(row, req) {
  if (!row || !row.live_preview) return row;
  const r = await checkEmbed(row.url, await siteOrigin(req), { safeUrl: (u) => kb.safeUrl(u), off: process.env.EMBED_CHECK === 'off' });
  const rows = await db.update('projects', { id: row.id }, { embed_ok: r.ok, embed_note: r.note, embed_checked: new Date().toISOString() });
  return rows[0] || row;
}
const count = (sqlText, ...a) => db.sql.prepare(sqlText).get(...a).n;
const audit = createAudit(db, SECRET);
const google = createGoogle(env);
// assistant: settings + keys (database), model layer, knowledge base, website-content sync, answer engine
const aiConfig = createConfig(db, env, SECRET);
const aiProvider = createProvider(aiConfig);
const getAi = () => aiConfig.load();
const kb = createKb(db, { provider: aiProvider, getSettings: getAi });
const siteKb = createSiteKb(db, kb, getAi, env.PUBLIC_URL ? env.PUBLIC_URL.replace(/\/+$/, '') : '');
const engine = createEngine({ kb, provider: aiProvider, getSettings: getAi });
// site-wide switches the admin controls: review of member projects, how unknown Google accounts are handled
let accessCache = null;
async function getAccess() {
  if (accessCache) return accessCache;
  const r = await db.select('site_settings', { eq: { key: 'access' }, single: true });
  const v = (r && r.value) || {};
  accessCache = { review_required: v.review_required !== false, google_signup: v.google_signup === 'off' ? 'off' : 'request' };
  return accessCache;
}

const TEMPLATE_FILE = path.join(__dirname, 'public/index.html');
const TEMPLATE = fs.readFileSync(TEMPLATE_FILE, 'utf8');

const app = express();
app.disable('x-powered-by');
if (PROD || env.TRUST_PROXY) app.set('trust proxy', 1); // behind the Cloudflare tunnel
// liveness check for the Deploy tab: no login, no database
app.get('/health', (req, res) => res.type('text/plain').set('Cache-Control', 'no-store').send('ok'));
app.get('/favicon.ico', (req, res) => res.redirect(301, '/assets/favicon.svg'));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Built-By': 'Madhav Harjai & Vicky Sahu' });
  next();
});

// ---------- helpers ----------
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const fail = (res, code, error, extra = {}) => res.status(code).json({ error, ...extra });
// ---------- rate limiting ----------
const rl = createLimiter();
const tooMany = (res, r, what = 'attempts') => {
  if (res.req) audit.log({ actor: 'system', action: 'rate_limit', entity: 'limit', summary: `Too many ${what} on ${res.req.method} ${res.req.originalUrl.split('?')[0]}`.slice(0, 200), ip: res.req.ip, throttleKey: 'rl:' + res.req.ip + ':' + res.req.originalUrl.split('?')[0] });
  res.set('Retry-After', String(r.retryAfter));
  return fail(res, 429, `Too many ${what}. Try again in ${human(r.retryAfter)}.`, { retry_after: r.retryAfter });
};
// returns true (and has already replied 429) when this request is over its limit
const blocked = (res, key, opts, what) => { const r = rl.check(key, opts); if (r.blocked) { tooMany(res, r, what); return true; } return false; };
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
const publicMember = (m) => ({ id: m.id, username: m.username, display_name: m.display_name, role: m.role, bio: m.bio, avatar_url: m.avatar_url, github: m.github, linkedin: m.linkedin, links: m.links || [], status: m.status, department: m.department, member_type: m.member_type });

// ---------- static + pages ----------
app.use('/assets', express.static(path.join(__dirname, 'public/assets'), { etag: true, setHeaders: (res) => res.set('Cache-Control', 'no-cache') })); // always revalidate, so edits show up without a hard refresh
// uploaded images live in DATA_DIR/uploads (outside the project, so deploys keep them)
app.get('/media/*', (req, res) => {
  const rel = String(req.params[0] || '');
  if (!/^(avatars|projects)\/[A-Za-z0-9-]{1,40}\/[0-9a-f]{16}\.(jpg|png|webp)$/.test(rel)) return res.sendStatus(404);
  res.sendFile(rel, { root: db.uploadDir, maxAge: '365d', immutable: true, dotfiles: 'deny' }, (err) => { if (err && !res.headersSent) res.sendStatus(404); });
});
const page = (file) => (req, res) => res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'X-Frame-Options': 'DENY' }).sendFile(path.join(__dirname, 'public', file));
app.get('/admin', page('admin.html'));
app.get('/member', page('member.html'));
app.get('/', wrap(async (req, res) => {
  const admin = isAdmin(req);
  const draft = admin && req.query.preview === 'draft';
  res.type('html').set('Cache-Control', 'no-cache').send(await renderIndex(db, TEMPLATE, { admin, draft }));
}));
app.get('/privacy', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, 'public/privacy.html')));
app.get('/terms', (req, res) => res.set('Cache-Control', 'no-cache').sendFile(path.join(__dirname, 'public/terms.html')));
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
const docUpload = express.raw({ type: ['application/octet-stream'], limit: '15mb' }); // admin: documents for the assistant
app.use('/api', (req, res, next) => (req.path === '/upload' ? upload : req.path === '/admin/kb/upload' ? docUpload : json)(req, res, next));

const isAdmin = (req) => { const p = A.verify(A.parseCookies(req.headers.cookie).gr_admin, SECRET); return !!(p && p.r === 'a'); };
const needAdmin = (req, res, next) => (isAdmin(req) ? next() : fail(res, 401, 'Please log in as admin'));
async function loadMember(req) {
  const p = A.verify(A.parseCookies(req.headers.cookie).gr_member, SECRET);
  if (!p || p.r !== 'm') return null;
  const [m, cred] = await Promise.all([db.select('members', { eq: { id: p.id }, single: true }), db.select('member_credentials', { eq: { member_id: p.id }, single: true })]);
  if (!m || !cred || A.pv(cred.password_hash) !== p.pv || m.status !== 'active') return null; // suspended or still-pending accounts have no session
  return { m, cred, g: !!p.g };
}
const needMember = (allowMustChange = false) => wrap(async (req, res, next) => {
  const s = await loadMember(req);
  if (!s) return fail(res, 401, 'Please log in');
  if (s.cred.must_change && !s.g && !allowMustChange) return fail(res, 403, 'Please set a new password first', { code: 'password_change_required' });
  req.m = s.m; req.cred = s.cred; req.viaGoogle = s.g;
  next();
});

// ---------- API: auth ----------
app.post('/api/auth/admin', wrap(async (req, res) => {
  const { username = '', password = '' } = req.body || {};
  const who = String(username).slice(0, 40).toLowerCase();
  if (loginBlocked(req, res, 'admin', who)) return;
  if (!(await adminOk(String(username).slice(0, 100), String(password).slice(0, 200)))) { audit.log({ actor: 'visitor', action: 'admin_login_failed', entity: 'auth', summary: 'Wrong admin username or password', ip: req.ip, throttleKey: 'alf:' + req.ip, throttleMs: 60000 }); return fail(res, 401, 'Wrong username or password'); }
  loginOk(req, 'admin', who);
  audit.log({ actor: 'admin', action: 'admin_login', entity: 'auth', summary: 'Admin signed in', ip: req.ip });
  setCookie(req, res, 'gr_admin', A.sign({ r: 'a' }, SECRET, 8 * 3600), 8 * 3600);
  res.json({ ok: true });
}));
app.post('/api/auth/member', wrap(async (req, res) => {
  const uname = String((req.body || {}).username || '').trim().toLowerCase();
  const password = String((req.body || {}).password || '');
  if (loginBlocked(req, res, 'member', uname.slice(0, 40))) return;
  const m = uname ? await db.select('members', { eq: { username: uname }, single: true }) : null;
  const cred = m ? await db.select('member_credentials', { eq: { member_id: m.id }, single: true }) : null;
  if (!cred) { A.verifyPassword(password, 'scrypt$00$00'); return fail(res, 401, 'Wrong User ID or password'); } // keeps timing similar
  if (!A.verifyPassword(password, cred.password_hash)) { audit.log({ actor: 'visitor', action: 'member_login_failed', entity: 'auth', summary: 'Wrong member password', ip: req.ip, throttleKey: 'mlf:' + req.ip, throttleMs: 60000 }); return fail(res, 401, 'Wrong User ID or password'); }
  if (m.status === 'pending') return fail(res, 403, 'Your account is waiting for admin approval.', { code: 'pending' });
  if (m.status === 'suspended') return fail(res, 403, 'This account is suspended. Please contact a Geek Room admin.', { code: 'suspended' });
  loginOk(req, 'member', uname.slice(0, 40));
  audit.log({ actor: 'member:' + m.username, action: 'member_login', entity: 'auth', id: m.id, summary: 'Member signed in with password', ip: req.ip, throttleKey: 'ml:' + m.id, throttleMs: 300000 });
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
  const u = await loadUser(req);
  res.json({ admin: isAdmin(req), member: s ? { ...publicMember(s.m), must_change: s.cred.must_change && !s.g } : null, user: u && pubUser(u) });
}));

// ---------- API: public accounts (people who register for events) ----------
const USER_TTL = 14 * 86400;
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
}));

// who is acting: a signed-up public user, or a Geek Room member logged in with their User ID
async function identity(req) {
  const u = await loadUser(req);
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
A_.use(audit.middleware('admin'));
const touch = () => { invalidate(); siteKb.schedule(); };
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
  const patch = V.member({ display_name: b.display_name, member_type: b.member_type, department: b.department, ...('status' in b ? { status: b.status } : {}), ...('google_email' in b ? { google_email: b.google_email } : {}) }, { admin: true });
  if (!patch.display_name) throw new V.VErr('Name is required');
  if (patch.google_email && (await db.select('members', { eq: { google_email: patch.google_email }, single: true }))) return fail(res, 409, 'Another member already uses that Google email');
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
  if (patch.google_email) { const other = await db.select('members', { eq: { google_email: patch.google_email } }); if (other.some((o) => o.id !== req.params.id)) return fail(res, 409, 'Another member already uses that Google email'); }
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
  const row = await db.insert('projects', { member_id: null, featured: !p.member_id, ...p });
  res.status(201).json(await applyEmbed(row, req)); touch();
}));
A_.patch('/projects/:id', wrap(async (req, res) => {
  const rows = await db.update('projects', { id: req.params.id }, V.project(req.body || {}, { admin: true }));
  if (!rows.length) return fail(res, 404, 'Project not found');
  touch(); res.json(await applyEmbed(rows[0], req));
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

// ----- home page layout & template builder -----
A_.get('/layout', wrap(async (req, res) => {
  const [row, projects] = await Promise.all([
    db.select('site_settings', { eq: { key: 'home_layout' }, single: true }),
    db.select('projects', { eq: { status: 'published' }, order: [['sort_order'], ['created_at']] }),
  ]);
  res.json({
    layout: row && row.value ? L.sanitizeLayout(row.value) : L.DEFAULT_LAYOUT(),
    templates: L.TEMPLATES,
    projects: projects.map((p) => ({ id: p.id, title: p.title, description: p.description, image_url: p.image_url, featured: !!p.featured, sort_order: +p.sort_order || 0, tags: p.tags || [] })),
  });
}));
const MAX_LAYOUT_HISTORY = 8;
async function pushLayoutHistory(prevLayout, label) {
  if (!prevLayout) return;
  const row = await db.select('site_settings', { eq: { key: 'home_layout_history' }, single: true });
  const list = Array.isArray(row && row.value) ? row.value : [];
  const entry = {
    id: crypto.randomBytes(6).toString('hex'),
    at: new Date().toISOString(),
    label: String(label || 'Snapshot').slice(0, 48),
    layout: L.sanitizeLayout(prevLayout),
  };
  await db.upsert('site_settings', { key: 'home_layout_history', value: [entry, ...list].slice(0, MAX_LAYOUT_HISTORY) }, 'key');
}
async function getCurrentPublishedLayout() {
  const pubRow = await db.select('site_settings', { eq: { key: 'home_layout' }, single: true });
  return pubRow && pubRow.value ? L.sanitizeLayout(pubRow.value) : null;
}

A_.put('/layout', wrap(async (req, res) => {
  const prev = await getCurrentPublishedLayout();
  const layout = L.sanitizeLayout(req.body || {});
  if (prev) await pushLayoutHistory(prev, 'Before layout save');
  await db.upsert('site_settings', { key: 'home_layout', value: layout }, 'key');
  touch(); res.json({ ok: true, layout });
}));
// ----- draft, publish & rollback workflow for on-page live editor -----
A_.get('/layout/draft', wrap(async (req, res) => {
  const [pubRow, draftRow] = await Promise.all([
    db.select('site_settings', { eq: { key: 'home_layout' }, single: true }),
    db.select('site_settings', { eq: { key: 'home_layout_draft' }, single: true }),
  ]);
  const published = pubRow && pubRow.value ? L.sanitizeLayout(pubRow.value) : L.DEFAULT_LAYOUT();
  const hasDraft = !!(draftRow && draftRow.value);
  const draft = hasDraft ? L.sanitizeLayout(draftRow.value) : published;
  res.json({ hasDraft, draft, published });
}));
A_.put('/layout/draft', wrap(async (req, res) => {
  const draft = L.sanitizeLayout(req.body || {});
  await db.upsert('site_settings', { key: 'home_layout_draft', value: draft }, 'key');
  // Intentionally does NOT update home_layout or call touch(): stays unpublished until Publish!
  res.json({ ok: true, hasDraft: true, draft });
}));
A_.post('/layout/publish', wrap(async (req, res) => {
  const draftRow = await db.select('site_settings', { eq: { key: 'home_layout_draft' }, single: true });
  if (!draftRow || !draftRow.value) return fail(res, 400, 'No unpublished draft to publish');
  const prev = await getCurrentPublishedLayout();
  if (prev) await pushLayoutHistory(prev, 'Before publish');
  const layout = L.sanitizeLayout(draftRow.value);
  await db.upsert('site_settings', { key: 'home_layout', value: layout }, 'key');
  await db.remove('site_settings', { key: 'home_layout_draft' });
  touch(); res.json({ ok: true, hasDraft: false, layout });
}));
A_.delete('/layout/draft', wrap(async (req, res) => {
  await db.remove('site_settings', { key: 'home_layout_draft' });
  res.json({ ok: true, hasDraft: false });
}));
A_.get('/layout/history', wrap(async (req, res) => {
  const row = await db.select('site_settings', { eq: { key: 'home_layout_history' }, single: true });
  const list = Array.isArray(row && row.value) ? row.value : [];
  res.json({
    history: list.map((it) => ({
      id: it.id,
      at: it.at,
      label: it.label,
      summary: `${(it.layout && it.layout.hero && it.layout.hero.line1) || 'GEEK'} ${(it.layout && it.layout.hero && it.layout.hero.line2) || 'ROOM.'} · ${(it.layout && Array.isArray(it.layout.sections) ? it.layout.sections.length : 0)} sections`,
    })),
  });
}));
A_.post('/layout/rollback', wrap(async (req, res) => {
  const id = String((req.body || {}).id || '');
  if (!id) return fail(res, 400, 'Revision id is required');
  const row = await db.select('site_settings', { eq: { key: 'home_layout_history' }, single: true });
  const list = Array.isArray(row && row.value) ? row.value : [];
  const target = list.find((it) => it.id === id);
  if (!target || !target.layout) return fail(res, 404, 'Revision not found');
  const prev = await getCurrentPublishedLayout();
  if (prev) await pushLayoutHistory(prev, 'Before rollback');
  const layout = L.sanitizeLayout(target.layout);
  await db.upsert('site_settings', { key: 'home_layout', value: layout }, 'key');
  touch(); res.json({ ok: true, layout });
}));
A_.post('/layout/reset', wrap(async (req, res) => {
  const prev = await getCurrentPublishedLayout();
  if (prev) await pushLayoutHistory(prev, 'Before reset');
  const layout = L.DEFAULT_LAYOUT();
  await db.upsert('site_settings', { key: 'home_layout', value: layout }, 'key');
  touch(); res.json({ ok: true, layout });
}));
A_.put('/layout/projects', wrap(async (req, res) => {
  const items = Array.isArray((req.body || {}).items) ? req.body.items : [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it || typeof it.id !== 'string' || !/^[0-9a-f-]{8,40}$/i.test(it.id)) continue;
    await db.update('projects', { id: it.id }, { featured: !!it.featured, sort_order: (i + 1) * 10 });
  }
  touch(); res.json({ ok: true });
}));

// ----- access rules: project review, unknown Google accounts -----
A_.get('/access', wrap(async (req, res) => res.json({ ...(await getAccess()), google_enabled: google.enabled })));
A_.put('/access', wrap(async (req, res) => {
  const b = req.body || {};
  const cur = await getAccess();
  const next = { review_required: b.review_required === undefined ? cur.review_required : V.bool(b.review_required), google_signup: b.google_signup === undefined ? cur.google_signup : (b.google_signup === 'off' ? 'off' : 'request') };
  await db.upsert('site_settings', { key: 'access', value: next }, 'key');
  accessCache = next;
  res.json({ ...next, google_enabled: google.enabled });
}));

// ----- project review queue -----
A_.post('/projects/:id/review', wrap(async (req, res) => {
  const p = await db.select('projects', { eq: { id: req.params.id }, single: true });
  if (!p) return fail(res, 404, 'Project not found');
  const decision = (req.body || {}).decision;
  if (!['approve', 'reject'].includes(decision)) return fail(res, 400, 'Choose approve or reject');
  const note = V.clean((req.body || {}).note, 300);
  if (decision === 'reject' && !note) return fail(res, 400, 'Tell the member what to change (a short note)');
  const rows = await db.update('projects', { id: p.id }, { status: decision === 'approve' ? 'published' : 'rejected', review_note: decision === 'approve' ? '' : note });
  touch(); res.json(rows[0]);
}));

// ----- overview + audit -----
A_.get('/overview', wrap(async (req, res) => {
  const today = EV.today(), day = new Date(Date.now() - 86400000).toISOString();
  const [events, regs, ai, access] = await Promise.all([db.select('events', { order: [['event_date']] }), db.select('registrations'), getAi(), getAccess()]);
  const taken = EV.takenByEvent(regs);
  const st = await aiProvider.status();
  let backup = null; try { backup = fs.readdirSync(path.join(db.dataDir, 'backups')).filter((f) => /\.sqlite$/.test(f)).sort().pop() || null; } catch { /* none yet */ }
  res.json({
    members: { active: count("select count(*) n from members where status = 'active'"), pending: count("select count(*) n from members where status = 'pending'"), suspended: count("select count(*) n from members where status = 'suspended'") },
    projects: { published: count("select count(*) n from projects where status = 'published'"), pending: count("select count(*) n from projects where status = 'pending'"), rejected: count("select count(*) n from projects where status = 'rejected'") },
    upcoming: events.filter((e) => !e.event_date || String(e.event_date).slice(0, 10) >= today).slice(0, 5).map((e) => ({ id: e.id, title: e.title, date: e.event_date, state: EV.regState(e, taken.get(e.id) || 0), taken: taken.get(e.id) || 0, capacity: e.capacity })),
    accounts: count('select count(*) n from users'),
    assistant: { enabled: ai.enabled, provider: st.provider, model: st.model, ready: st.available, chats_24h: count('select count(*) n from chat_logs where created_at > ?', day), unanswered: count('select count(*) n from unanswered where resolved = 0'), docs: kb.totals().docs, chunks: kb.totals().chunks },
    security: { auth_failures_24h: count("select count(*) n from audit_events where action like '%login_failed' and created_at > ?", day), rate_limited_24h: count("select count(*) n from audit_events where action = 'rate_limit' and created_at > ?", day) },
    system: { node: process.version, uptime_s: Math.round(process.uptime()), backup, google: google.enabled, review_required: access.review_required },
  });
}));
A_.get('/audit', wrap(async (req, res) => {
  const lim = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 150));
  const f = String(req.query.filter || '');
  const rows = f === 'security'
    ? db.sql.prepare("select * from audit_events where action like '%login%' or action = 'rate_limit' or action like 'google%' order by created_at desc, rowid desc limit ?").all(lim)
    : db.sql.prepare('select * from audit_events order by created_at desc, rowid desc limit ?').all(lim);
  res.json(rows);
}));

// ----- assistant settings, keys and test -----
const aiSave = async (body) => { try { return await aiConfig.save(body); } catch (e) { if (e.vErr) throw new V.VErr(e.message); throw e; } };
let reembed = { running: false, done: null, error: '' };
function startReembed() {
  if (reembed.running) return;
  reembed = { running: true, done: null, error: '' };
  kb.reembedAll().then((r) => { reembed = { running: false, done: r, error: '' }; }).catch((e) => { reembed = { running: false, done: null, error: e.message }; });
}
async function aiPayload() {
  return { settings: await getAi(), providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, model: v.model, base: v.base, needsKey: v.needsKey, embeddings: v.embeddings }])), keys: await aiConfig.keyStatus(), status: await aiProvider.status(), reembed, embedded: count('select count(*) n from kb_chunks where embedding is not null') };
}
A_.get('/ai', wrap(async (req, res) => res.json(await aiPayload())));
A_.put('/ai', wrap(async (req, res) => {
  const before = await getAi();
  const next = await aiSave(req.body || {});
  if (JSON.stringify(before.site_knowledge) !== JSON.stringify(next.site_knowledge) || before.about !== next.about || before.contact !== next.contact) await siteKb.sync();
  if (before.embedding_model !== next.embedding_model || before.provider !== next.provider) startReembed();
  aiProvider.unpark();
  res.json(await aiPayload());
}));
A_.post('/ai/keys', wrap(async (req, res) => {
  const b = req.body || {};
  try { await aiConfig.addKey(String(b.provider || ''), b.key); } catch (e) { if (e.vErr) throw new V.VErr(e.message); throw e; }
  aiProvider.unpark();
  res.status(201).json(await aiPayload());
}));
A_.delete('/ai/keys/:provider/:i', wrap(async (req, res) => { await aiConfig.removeKey(req.params.provider, +req.params.i); aiProvider.unpark(); res.json(await aiPayload()); }));
A_.post('/ai/test', wrap(async (req, res) => {
  if (blocked(res, 'aitest', { max: 10, windowMs: 60000, blockMs: 60000 })) return;
  aiProvider.unpark();
  const st = await aiProvider.status();
  if (!st.available) return res.json({ ok: false, error: st.provider === 'none' ? 'No AI model is selected, so the assistant quotes passages from your documents.' : 'No API key (or server address) is set for this provider yet.' });
  const t0 = Date.now(); let text = '', model = st.model;
  try {
    for await (const ev of aiProvider.stream({ system: 'This is a connection test. Reply with the single word OK.', messages: [{ role: 'user', content: 'Test' }], maxOutputTokens: 30, temperature: 0 })) { if (ev.type === 'text') text += ev.text; else model = ev.model || model; }
    res.json({ ok: true, model, ms: Date.now() - t0, reply: text.trim().slice(0, 40) });
  } catch (e) {
    const lf = aiProvider.lastFailure();
    res.json({ ok: false, error: lf ? `${lf.kind}${lf.status ? ' (HTTP ' + lf.status + ')' : ''}: ${lf.detail}` : e.message });
  }
}));

// ----- knowledge base (documents the assistant may answer from) -----
const kbErr = (e) => { throw e instanceof V.VErr ? e : new V.VErr(e.message || 'Could not read that document'); };
const kbScope = (v) => (v === 'members' ? 'members' : 'public');
A_.get('/kb', wrap(async (req, res) => res.json({ docs: await kb.list(), totals: kb.totals(), embedded: count('select count(*) n from kb_chunks where embedding is not null'), reembed })));
A_.get('/kb/search', wrap(async (req, res) => { // "what would the assistant find for this question?"
  const q = V.clean(req.query.q, 300);
  if (!q) return res.json({ chunks: [], relevant: false });
  const r = await kb.retrieve(q, { scopes: req.query.scope === 'members' ? ['public', 'members'] : ['public'], k: 6 });
  res.json({ relevant: kb.isRelevant(r.chunks, r.keywords), keywords: r.keywords, chunks: r.chunks.map((c) => ({ id: c.id, title: c.title, page: c.page, heading: c.heading, coverage: Math.round(c.coverage * 100) / 100, content: c.content.slice(0, 400) })) });
}));
A_.post('/kb/text', wrap(async (req, res) => { const b = req.body || {}; try { res.status(201).json(await kb.addText(V.clean(b.text, 1500000), { title: V.clean(b.title, 120), scope: kbScope(b.scope) })); } catch (e) { kbErr(e); } }));
A_.post('/kb/url', wrap(async (req, res) => {
  if (blocked(res, 'kburl', { max: 20, windowMs: 600000, blockMs: 300000 })) return;
  const b = req.body || {};
  try { res.status(201).json(await kb.addUrl(V.clean(b.url, 400), { title: V.clean(b.title, 120), scope: kbScope(b.scope) })); } catch (e) { kbErr(e); }
}));
A_.post('/kb/upload', wrap(async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, 'Choose a file to upload (PDF, Word, text, Markdown, CSV, JSON or HTML, up to 15 MB)');
  const name = V.clean(req.query.filename, 120).replace(/[\\/]/g, '_');
  try { res.status(201).json(await kb.addFile(req.body, name, { title: V.clean(req.query.title, 120), scope: kbScope(req.query.scope) })); } catch (e) { kbErr(e); }
}));
A_.patch('/kb/:id', wrap(async (req, res) => {
  const b = req.body || {}, patch = {};
  if ('title' in b) { patch.title = V.clean(b.title, 120); if (patch.title.length < 2) throw new V.VErr('Give the document a title'); }
  if ('scope' in b) patch.scope = kbScope(b.scope);
  if ('enabled' in b) patch.enabled = V.bool(b.enabled);
  const rows = await db.update('kb_docs', { id: req.params.id }, patch);
  if (!rows.length) return fail(res, 404, 'Document not found');
  res.json(rows[0]);
}));
A_.post('/kb/:id/reindex', wrap(async (req, res) => {
  const d = await db.select('kb_docs', { eq: { id: req.params.id }, single: true });
  if (!d) return fail(res, 404, 'Document not found');
  if (d.kind === 'site') { await siteKb.sync(); return res.json(await db.select('kb_docs', { eq: { id: d.id }, single: true })); }
  if (d.kind !== 'url') return fail(res, 400, 'Only web pages and website content can be refreshed. Delete and upload a file again to replace it.');
  try { res.json(await kb.refreshUrl(d)); } catch (e) { kbErr(e); }
}));
A_.delete('/kb/:id', wrap(async (req, res) => { const d = await db.select('kb_docs', { eq: { id: req.params.id }, single: true }); if (d && d.kind === 'site') return fail(res, 400, 'Website content is switched on or off in Assistant settings'); await kb.remove(req.params.id); res.json({ ok: true }); }));
A_.get('/kb/:id/preview', wrap(async (req, res) => res.json(kb.preview(req.params.id, 8))));
A_.post('/kb/reembed', wrap(async (req, res) => { startReembed(); res.json(reembed); }));
A_.post('/kb/sync-site', wrap(async (req, res) => { await siteKb.sync(); res.json({ ok: true, totals: kb.totals() }); }));

// ----- conversations and questions the assistant could not answer -----
A_.get('/chats', wrap(async (req, res) => {
  const lim = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 200));
  const rows = db.sql.prepare(`select * from chat_logs ${req.query.rating === 'down' ? 'where rating < 0' : req.query.mode ? 'where mode = ?' : ''} order by created_at desc, rowid desc limit ?`).all(...(req.query.rating === 'down' ? [] : req.query.mode ? [String(req.query.mode)] : []), lim);
  res.json(rows.map((r) => ({ ...r, sources: (() => { try { return JSON.parse(r.sources); } catch { return []; } })() })));
}));
A_.delete('/chats/:id', wrap(async (req, res) => { await db.remove('chat_logs', { id: req.params.id }); res.json({ ok: true }); }));
A_.delete('/chats', wrap(async (req, res) => { db.sql.prepare('delete from chat_logs').run(); res.json({ ok: true }); }));
A_.get('/unanswered', wrap(async (req, res) => res.json(db.sql.prepare('select * from unanswered order by resolved asc, hits desc, last_seen desc limit 300').all().map((r) => ({ ...r, resolved: !!r.resolved })))));
A_.patch('/unanswered/:id', wrap(async (req, res) => { const rows = await db.update('unanswered', { id: req.params.id }, { resolved: V.bool((req.body || {}).resolved) }); if (!rows.length) return fail(res, 404, 'Not found'); res.json(rows[0]); }));
A_.delete('/unanswered/:id', wrap(async (req, res) => { await db.remove('unanswered', { id: req.params.id }); res.json({ ok: true }); }));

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
M_.get('/dashboard', needMember(), wrap(async (req, res) => {
  const m = req.m;
  const [projects, news, events, regs, ai, access] = await Promise.all([db.select('projects', { eq: { member_id: m.id } }), db.select('announcements', { eq: { published: true }, order: [['created_at', false]] }), db.select('events', { order: [['event_date'], ['sort_order']] }), db.select('registrations'), getAi(), getAccess()]);
  const today = EV.today(), taken = EV.takenByEvent(regs);
  const mine = new Set(regs.filter((r) => r.member_id === m.id && r.status !== 'cancelled').map((r) => r.event_id));
  const checks = [['photo', !!m.avatar_url], ['bio', m.bio.trim().length >= 20], ['links', !!(m.github || m.linkedin || (m.links || []).length)], ['project', projects.length > 0]];
  res.json({
    status: m.status, role: m.role, department: m.department ? ROLES.DEPT_LABEL[m.department] : '', via_google: !!req.viaGoogle,
    completion: { percent: Math.round(100 * checks.filter((c) => c[1]).length / checks.length), missing: checks.filter((c) => !c[1]).map((c) => c[0]) },
    projects: { pending: projects.filter((p) => p.status === 'pending').length, published: projects.filter((p) => p.status === 'published').length, rejected: projects.filter((p) => p.status === 'rejected').length },
    review_required: access.review_required,
    news: news.slice(0, 3).map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link_url, label: n.link_label, at: n.created_at })),
    events: events.filter((e) => !e.event_date || String(e.event_date).slice(0, 10) >= today).slice(0, 4).map((e) => ({ ...EV.publicEvent(e, taken.get(e.id) || 0), registered: mine.has(e.id) })),
    assistant: ai.enabled && ai.members_enabled,
  });
}));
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
  const review = (await getAccess()).review_required;
  const r = await db.insert('projects', { ...p, member_id: req.m.id, featured: false, status: review ? 'pending' : 'published', submitted_at: new Date().toISOString() });
  touch(); res.status(201).json(await applyEmbed(r, req));
}));
const own = wrap(async (req, res, next) => {
  const p = await db.select('projects', { eq: { id: req.params.id }, single: true });
  if (!p || p.member_id !== req.m.id) return fail(res, 404, 'Project not found');
  next();
});
M_.patch('/projects/:id', needMember(), own, wrap(async (req, res) => {
  const review = (await getAccess()).review_required;
  // with review on, any change goes back to the admin before it is public again
  const rows = await db.update('projects', { id: req.params.id }, { ...V.project(req.body || {}, { admin: false }), ...(review ? { status: 'pending', review_note: '', submitted_at: new Date().toISOString() } : {}) });
  touch(); res.json(await applyEmbed(rows[0], req));
}));
M_.delete('/projects/:id', needMember(), own, wrap(async (req, res) => { await db.remove('projects', { id: req.params.id }); touch(); res.json({ ok: true }); }));
app.use('/api/me', M_);



// ---------- Google sign-in (members only; never grants access by itself) ----------
app.get('/api/auth/config', (req, res) => res.json({ google: google.enabled }));
app.get('/api/auth/google/start', (req, res) => {
  if (!google.enabled) return res.redirect('/member?err=google_off');
  const r = rl.check(`gstart:${req.ip}`, { max: 20, windowMs: 10 * 60000, blockMs: 10 * 60000 });
  if (r.blocked) return res.redirect('/member?err=slow_down');
  const g = google.start(req);
  setCookie(req, res, 'gr_oauth', A.sign({ s: g.state, n: g.nonce }, SECRET, 600), 600);
  res.redirect(g.url);
});
const usernameFrom = async (email) => {
  const base = (email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/^[^a-z0-9]+/, '') + 'xxx').slice(0, 20) || 'member';
  for (let i = 0; i < 50; i++) { const u = i ? `${base.slice(0, 20)}${i + 1}` : base; if (!(await db.select('members', { eq: { username: u }, single: true }))) return u; }
  return base + crypto.randomInt(1000, 9999);
};
app.get('/api/auth/google/callback', wrap(async (req, res) => {
  const saved = A.verify(A.parseCookies(req.headers.cookie).gr_oauth, SECRET);
  setCookie(req, res, 'gr_oauth', '', 0);
  const bounce = (q) => res.redirect('/member?' + q);
  if (!google.enabled) return bounce('err=google_off');
  const r = rl.check(`gcb:${req.ip}`, { max: 30, windowMs: 10 * 60000, blockMs: 10 * 60000 });
  if (r.blocked) return bounce('err=slow_down');
  if (req.query.error) return bounce('err=denied');
  let who;
  try { who = await google.finish(req, req.query, saved); }
  catch (e) { audit.log({ actor: 'visitor', action: 'google_login_failed', entity: 'auth', summary: String(e.code || e.message).slice(0, 80), ip: req.ip, throttleKey: 'glf:' + req.ip, throttleMs: 60000 }); return bounce('err=' + encodeURIComponent(e.code || 'google_failed')); }
  let m = await db.select('members', { eq: { google_sub: who.sub }, single: true });
  if (!m) {
    const inv = await db.select('members', { eq: { google_email: who.email }, single: true });
    if (inv) {
      if (inv.google_sub && inv.google_sub !== who.sub) return bounce('err=mismatch');
      m = (await db.update('members', { id: inv.id }, { google_sub: who.sub }))[0];
      audit.log({ actor: 'google:' + who.email, action: 'google_linked', entity: 'members', id: m.id, summary: 'Google account linked to member ' + m.username, ip: req.ip });
    }
  }
  if (!m) {
    if ((await getAccess()).google_signup !== 'request') return bounce('err=not_invited');
    if (count("select count(*) n from members where status = 'pending'") >= 100) return bounce('err=full');
    const uname = await usernameFrom(who.email);
    m = await db.insert('members', { username: uname, display_name: V.clean(who.name, 60).length >= 2 ? V.clean(who.name, 60) : uname, role: 'Member', member_type: 'member', department: '', is_public: true, status: 'pending', google_email: who.email, google_sub: who.sub, sort_order: 9000 });
    await db.insert('member_credentials', { member_id: m.id, password_hash: A.hashPassword(A.genPassword(24)), must_change: true });
    audit.log({ actor: 'google:' + who.email, action: 'google_access_requested', entity: 'members', id: m.id, summary: 'New access request from ' + who.email, ip: req.ip });
    return bounce('pending=1');
  }
  if (m.status === 'pending') return bounce('pending=1');
  if (m.status === 'suspended') return bounce('err=suspended');
  const cred = await db.select('member_credentials', { eq: { member_id: m.id }, single: true });
  if (!cred) return bounce('err=google_failed');
  audit.log({ actor: 'member:' + m.username, action: 'member_login_google', entity: 'auth', id: m.id, summary: 'Member signed in with Google', ip: req.ip, throttleKey: 'ml:' + m.id, throttleMs: 300000 });
  setCookie(req, res, 'gr_member', A.sign({ r: 'm', id: m.id, pv: A.pv(cred.password_hash), g: 1 }, SECRET, 7 * 86400), 7 * 86400);
  res.redirect('/member');
}));

// ---------- API: the assistant (public; members get member-only documents too) ----------
const normQ = (q) => String(q).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
let chatActive = 0;
app.get('/api/chat/config', wrap(async (req, res) => {
  const [s, st, who] = await Promise.all([getAi(), aiProvider.status(), loadMember(req)]);
  res.json({ enabled: s.enabled, name: s.name, intro: s.intro, starters: s.starters, contact: s.contact, member: !!(who && s.members_enabled), mode: st.available ? 'ai' : 'quotes', log_chats: s.log_chats, retention_days: s.retention_days, max_length: 600 });
}));
app.post('/api/chat', wrap(async (req, res) => {
  const s = await getAi();
  if (!s.enabled) return fail(res, 503, 'The assistant is switched off right now.');
  const b = req.body || {};
  const question = String(b.message || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  if (!question) return fail(res, 400, 'Type a question first');
  if (question.length > 600) return fail(res, 400, 'Please keep your question under 600 characters');
  const history = (Array.isArray(b.history) ? b.history : []).slice(-8).filter((t) => t && (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string').map((t) => ({ role: t.role, content: t.content.slice(0, 2000) }));
  const who = await loadMember(req), L = s.limits, ip = req.ip;
  // limits come first, before anything expensive happens
  if (blocked(res, `chat:min:ip:${ip}`, { max: L.ip_per_min * (who ? 3 : 1), windowMs: 60000, blockMs: 60000 }, 'questions')) return;
  if (who) { if (blocked(res, `chat:min:m:${who.m.id}`, { max: L.member_per_min, windowMs: 60000, blockMs: 60000 }, 'questions') || blocked(res, `chat:day:m:${who.m.id}`, { max: L.member_per_day, windowMs: 86400000 }, 'questions')) return; }
  else if (blocked(res, `chat:day:ip:${ip}`, { max: L.ip_per_day, windowMs: 86400000 }, 'questions')) return;
  if (blocked(res, 'chat:day:all', { max: L.global_per_day, windowMs: 86400000 }, 'questions')) return;
  if (chatActive >= L.concurrent) { res.set('Retry-After', '5'); return fail(res, 429, 'The assistant is busy answering other people. Try again in a few seconds.', { retry_after: 5 }); }

  chatActive++;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 60000);
  let finished = false;
  res.on('close', () => { if (!finished) ac.abort(); });
  res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff' });
  if (res.flushHeaders) res.flushHeaders();
  const send = (ev) => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(ev) + '\n'); };
  let result = { text: '', mode: 'error', sources: [] };
  try {
    const gen = engine.answer({ question, history, member: !!(who && s.members_enabled), signal: ac.signal });
    while (true) {
      const step = await gen.next();
      if (step.done) { result = step.value || result; break; }
      send(step.value);
    }
    let logId = null;
    if (s.log_chats || result.unanswered) {
      try {
        if (s.log_chats) {
          const row = await db.insert('chat_logs', { actor: who ? 'member' : 'guest', question: result.moderated ? (result.redacted || '[removed]') : question.slice(0, 600), answer: String(result.text || '').slice(0, 2000), mode: result.mode, sources: (result.sources || []).map((x) => x.title).slice(0, 5) });
          logId = row.id;
        }
        if (result.unanswered) {
          const key = normQ(question), ex = key ? await db.select('unanswered', { eq: { question: key }, single: true }) : null;
          if (ex) await db.update('unanswered', { id: ex.id }, { hits: ex.hits + 1, resolved: false, last_seen: new Date().toISOString() });
          else if (key) await db.insert('unanswered', { question: key });
        }
      } catch (e) { console.error('[chat] could not save the log:', e.message); }
    }
    send({ type: 'done', mode: result.mode, id: logId });
  } catch (e) {
    if (!(e && e.name === 'AbortError' && res.destroyed)) { console.error('[chat]', e && e.message || e); send({ type: 'error', message: 'The assistant is unavailable right now. Please try again in a moment.' }); }
  } finally {
    finished = true; clearTimeout(timer); chatActive--;
    if (!res.writableEnded) res.end();
  }
}));
app.post('/api/chat/feedback', wrap(async (req, res) => {
  if (blocked(res, `chatfb:${req.ip}`, { max: 30, windowMs: 60000, blockMs: 60000 })) return;
  const b = req.body || {};
  const rating = b.rating === 1 ? 1 : b.rating === -1 ? -1 : 0;
  if (!/^[0-9a-f-]{36}$/.test(String(b.id || ''))) return fail(res, 400, 'Unknown answer');
  await db.update('chat_logs', { id: b.id }, { rating });
  res.json({ ok: true });
}));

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
  if (err && (err.type === 'entity.parse.failed' || err.type === 'params.decode')) return fail(res, 400, 'Malformed request');
  console.error('[error]', err);
  if (req.path.startsWith('/api')) return fail(res, 500, 'Something went wrong on the server');
  res.status(500).send('Server error');
});

// ---------- start-up ----------
// PORT comes from the Environment / Deploy tab. If it is NOT set, use the first free port from 3210 (3000 is usually taken by another app on the phone).
const PORT_SET = env.PORT !== undefined && env.PORT !== '' && +env.PORT > 0;
const PORTS = PORT_SET ? [+env.PORT] : Array.from({ length: 21 }, (_, i) => 3210 + i);
function listen(i = 0) {
  return new Promise((resolve) => {
    const server = app.listen(PORTS[i], '0.0.0.0', () => resolve(server));
    server.once('error', (e) => {
      if (e.code === 'EADDRINUSE' && !PORT_SET && i + 1 < PORTS.length) { console.warn(`[port] ${PORTS[i]} is busy, trying ${PORTS[i + 1]}`); return resolve(listen(i + 1)); }
      die(e.code === 'EADDRINUSE' ? `Port ${PORTS[i]} is already in use by another app. Set PORT in the project's Environment to a free port (for example 3210).` : e.message);
    });
  });
}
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
  // documents left half-indexed by a crash are marked failed so the admin can retry them
  db.sql.prepare("update kb_docs set status = 'failed', error = 'Indexing was interrupted. Try again.' where status = 'indexing'").run();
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

// housekeeping: chat logs follow the retention period the admin chose; the audit trail is kept for a year
async function housekeeping() {
  try {
    const ai = await getAi();
    db.sql.prepare('delete from chat_logs where created_at < ?').run(new Date(Date.now() - ai.retention_days * 86400000).toISOString());
    db.sql.prepare('delete from unanswered where resolved = 1 and last_seen < ?').run(new Date(Date.now() - 90 * 86400000).toISOString());
    await audit.purge(365);
    // re-check live previews every few hours: a site can start or stop allowing itself to be framed
    const stale = db.sql.prepare('select * from projects where live_preview = 1 and (embed_ok = 0 or embed_checked is null or embed_checked < ?)').all(new Date(Date.now() - 6 * 3600000).toISOString());
    let changed = false;
    for (const p of stale) { const was = p.embed_ok; const r = await applyEmbed(p, null); if (!!r.embed_ok !== !!was) changed = true; }
    if (changed) touch();
  } catch (e) { console.error('[housekeeping]', e.message); }
}

prepare().then(listen).then((server) => {
  const port = server.address().port;
  siteKb.sync().then(() => console.log(`[assistant] knowledge ready: ${kb.totals().docs} documents, ${kb.totals().chunks} passages`));
  housekeeping(); setInterval(() => { housekeeping(); siteKb.sync(); }, 3600000).unref(); // the hourly sync moves finished events from "upcoming" to "past"
  if (google.enabled) console.log('[auth] Google sign-in is on'); else console.log('[auth] Google sign-in is off (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to turn it on)');
  console.log(`\n  Geek Room listening on 0.0.0.0:${port}  (health: /health, admin: /admin)${PORT_SET ? '' : '\n  PORT was not set, so port ' + port + ' was chosen. Set PORT=' + port + ' in the project Environment so the tunnel and health check can find it.'}\n`);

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
