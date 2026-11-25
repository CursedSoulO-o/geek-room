// End-to-end test: starts the real server on a temp data folder and drives it over HTTP.
// Run: npm test   (needs Node 22.13+; no packages)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });

function start(env) {
  return new Promise(async (resolve, reject) => {
    const port = await freePort();
    const child = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.js')], { env: { PATH: process.env.PATH, PORT: String(port), ...env }, cwd: ROOT });
    let log = '';
    child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
    const srv = { port, base: `http://127.0.0.1:${port}`, child, get log() { return log; },
      stop: () => new Promise((r) => { child.once('exit', (code) => r(code)); child.kill('SIGTERM'); }) };
    child.once('exit', (c) => reject(new Error('server exited early (' + c + '):\n' + log)));
    for (let i = 0; i < 100; i++) {
      try { const r = await fetch(srv.base + '/health'); if (r.status === 200) { child.removeAllListeners('exit'); return resolve(srv); } } catch { /* not up yet */ }
      await sleep(100);
    }
    reject(new Error('server did not start:\n' + log));
  });
}

// tiny client with a cookie jar
function client(base) {
  const jar = new Map();
  const call = async (method, url, body, { raw, headers = {} } = {}) => {
    const h = { 'X-Requested-With': 'geekroom', ...headers };
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload;
    if (raw) payload = raw; else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v === '' || /Max-Age=0/i.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), v); }
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : ct.startsWith('text/') ? await r.text() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, data, headers: r.headers };
  };
  return { jar, get: (u, o) => call('GET', u, undefined, o), post: (u, b, o) => call('POST', u, b, o), patch: (u, b) => call('PATCH', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u), call };
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 1)]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'geekroom-test-'));
const DATA = path.join(tmp, 'data');
const ENV = { DATA_DIR: DATA, ADMIN_PASSWORD: 'test-admin-passphrase', BACKUP_TIME: '00:00' };
const nextYear = new Date().getFullYear() + 1;

test('geek-room end to end', async (t) => {
  let srv = await start(ENV);
  t.after(async () => { try { await srv.stop(); } catch { /* ignore */ } fs.rmSync(tmp, { recursive: true, force: true }); });
  const seedPw = {};
  for (const m of srv.log.matchAll(/^\s{4}([a-z.]+)\s+([A-Za-z0-9]{12})$/gm)) seedPw[m[1]] = m[2];

  await t.test('health, pages and headers', async () => {
    const c = client(srv.base);
    const h = await c.get('/health'); assert.equal(h.status, 200); assert.equal(h.data, 'ok');
    assert.equal((await fetch(srv.base + '/health', { method: 'HEAD' })).status, 200);
    const home = await c.get('/'); assert.equal(home.status, 200); assert.match(home.data, /Aarav Khanna/); assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
    assert.match((await c.get('/members')).data, /Aarav Khanna/);
    const prof = await c.get('/m/aarav'); assert.match(prof.data, /<title>Aarav Khanna/);
    for (const u of ['/admin', '/member', '/privacy', '/terms']) assert.equal((await c.get(u)).status, 200, u);
    assert.equal((await c.get('/nope')).status, 404);
    assert.equal((await c.get('/api/nope')).status, 404);
    assert.equal((await c.get('/assets/%E0%A4%A')).status, 400, 'bad URL encoding is a 400, not a crash');
    const a = await fetch(srv.base + '/assets/site.js'); assert.equal(a.status, 200); const et = a.headers.get('etag'); assert.ok(et);
    assert.equal((await fetch(srv.base + '/assets/site.js', { headers: { 'If-None-Match': et } })).status, 304);
    assert.equal((await c.get('/assets/../server.js')).status, 404);
    assert.equal((await fetch(srv.base + '/assets/favicon.svg')).status, 200);
  });

  const admin = client(srv.base);
  await t.test('admin login and guards', async () => {
    assert.equal((await admin.get('/api/admin/members')).status, 401);
    assert.equal((await admin.post('/api/auth/admin', { username: 'admin', password: 'wrong' })).status, 401);
    const noHeader = await fetch(srv.base + '/api/auth/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'test-admin-passphrase' }) });
    assert.equal(noHeader.status, 403, 'custom header (CSRF guard) required on writes');
    assert.equal((await fetch(srv.base + '/api/auth/admin', { method: 'POST', headers: { 'X-Requested-With': 'geekroom', 'Content-Type': 'application/json' }, body: '{bad json' })).status, 400, 'malformed JSON');
    assert.equal((await admin.post('/api/auth/admin', { username: 'admin', password: 'test-admin-passphrase' })).status, 200);
    const ms = await admin.get('/api/admin/members'); assert.equal(ms.status, 200); assert.equal(ms.data.length, 12);
    const me = await admin.get('/api/auth/me'); assert.equal(me.data.admin, true);
  });

  const member = client(srv.base);
  let newMember, project;
  await t.test('members, passwords, profile, projects, images', async () => {
    const r = await admin.post('/api/admin/members', { username: 'Test.User', display_name: 'Test User', member_type: 'member', department: 'technical' });
    assert.equal(r.status, 201); newMember = r.data.member; assert.equal(newMember.username, 'test.user'); assert.equal(newMember.role, 'Technical Member'); assert.equal(newMember.is_public, true); assert.deepEqual(newMember.links, []);
    assert.equal((await admin.post('/api/admin/members', { username: 'test.user', display_name: 'Dup', member_type: 'editor' })).status, 409);
    assert.equal((await member.post('/api/auth/member', { username: 'test.user', password: 'nope' })).status, 401);
    const li = await member.post('/api/auth/member', { username: 'test.user', password: r.data.password });
    assert.equal(li.status, 200); assert.equal(li.data.must_change, true);
    assert.equal((await member.get('/api/me')).status, 403);
    assert.equal((await member.post('/api/me/password', { current: r.data.password, next: 'short' })).status, 400);
    assert.equal((await member.post('/api/me/password', { current: r.data.password, next: 'a-new-password-1' })).status, 200);
    const prof = await member.patch('/api/me', { bio: 'Hello <b>x</b>', github: 'octocat', links: [{ label: 'Site', url: 'example.com' }] });
    assert.equal(prof.status, 200); assert.equal(prof.data.github, 'https://github.com/octocat'); assert.equal(prof.data.links[0].url, 'https://example.com/');
    assert.equal((await member.patch('/api/me', { avatar_url: 'https://evil.example/x.png' })).status, 400, 'only uploaded images');
    const up = await member.call('POST', '/api/upload?kind=avatar', undefined, { raw: PNG, headers: { 'Content-Type': 'image/png' } });
    assert.equal(up.status, 200); assert.match(up.data.url, /^\/media\/avatars\/[0-9a-f-]{36}\/[0-9a-f]{16}\.png$/);
    const img = await fetch(srv.base + up.data.url); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png'); assert.match(img.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
    assert.equal((await member.patch('/api/me', { avatar_url: up.data.url })).status, 200);
    assert.equal((await member.call('POST', '/api/upload', undefined, { raw: Buffer.alloc(400, 7), headers: { 'Content-Type': 'image/png' } })).status, 400, 'bad signature');
    assert.equal((await member.call('POST', '/api/upload', undefined, { raw: Buffer.concat([PNG, Buffer.alloc(3.2 * 1024 * 1024)]), headers: { 'Content-Type': 'image/png' } })).status, 413);
    for (const bad of ['/media/../../session-secret', '/media/avatars/x/y.png', '/media/%2e%2e/%2e%2e/session-secret', '/media/avatars/..%2f..%2fsession-secret']) assert.equal((await fetch(srv.base + bad)).status, 404, bad);
    const p = await member.post('/api/me/projects', { title: 'My Proj', tags: 'a, b', url: 'https://example.org' }); assert.equal(p.status, 201); project = p.data; assert.deepEqual(project.tags, ['a', 'b']); assert.equal(project.featured, false);
    assert.equal((await member.get('/api/me/projects')).data.length, 1);
    assert.equal((await member.patch('/api/me/projects/' + project.id, { description: 'd' })).data.description, 'd');
    assert.equal((await client(srv.base).patch('/api/me/projects/' + project.id, { description: 'x' })).status, 401);
    // shows up on the public site (cache is cleared on every change)
    assert.match((await client(srv.base).get('/m/test.user')).data, /Test User/);
    assert.equal((await admin.patch('/api/admin/members/' + newMember.id, { is_public: false })).data.is_public, false);
    assert.doesNotMatch((await client(srv.base).get('/')).data, /"username":"test.user"/);
    // reset password logs the member out
    const rp = await admin.post(`/api/admin/members/${newMember.id}/reset-password`, {}); assert.equal(rp.status, 200);
    assert.equal((await member.get('/api/me')).status, 401);
    // seeded member can log in with the printed password and is forced to change it
    assert.ok(seedPw.aarav, 'seed password printed once');
    assert.equal((await client(srv.base).post('/api/auth/member', { username: 'aarav', password: seedPw.aarav })).data.must_change, true);
  });

  await t.test('events, registration, waitlist, promotion, CSV', async () => {
    const ev = await admin.post('/api/admin/events', { title: 'Test Event', type: 'Workshop', event_date: `${nextYear}-05-01`, capacity: 1, registration_open: true, team_max: 1 });
    assert.equal(ev.status, 201); assert.equal(ev.data.capacity, 1); assert.equal(ev.data.registration_open, true);
    const A = client(srv.base), B = client(srv.base);
    assert.equal((await A.post(`/api/events/${ev.data.id}/register`, { name: 'Ann', email: 'ann@x.com' })).status, 401, 'login required');
    assert.equal((await A.post('/api/auth/signup', { name: 'Ann Lee', email: 'Ann@X.com', password: 'password-ann1' })).status, 201);
    assert.equal((await client(srv.base).post('/api/auth/signup', { name: 'Ann Two', email: 'ann@x.com', password: 'password-ann1' })).status, 409);
    assert.equal((await client(srv.base).post('/api/auth/signup', { name: 'Bad', email: 'bad', password: 'password-1' })).status, 400);
    assert.equal((await client(srv.base).post('/api/auth/signup', { name: 'Bad', email: 'b@x.com', password: 'short' })).status, 400);
    assert.equal((await B.post('/api/auth/signup', { name: 'Bob Ray', email: 'bob@x.com', password: 'password-bob1' })).status, 201);
    const ra = await A.post(`/api/events/${ev.data.id}/register`, { name: 'Ann Lee', email: 'ignored@x.com', phone: '+91 98765 43210', enrollment: 'E1' });
    assert.equal(ra.status, 201); assert.equal(ra.data.status, 'registered');
    assert.equal((await A.post(`/api/events/${ev.data.id}/register`, { name: 'Ann Lee' })).status, 409);
    const rb = await B.post(`/api/events/${ev.data.id}/register`, { name: 'Bob Ray' }); assert.equal(rb.data.status, 'waitlist');
    const pub = (await client(srv.base).get('/api/events')).data.events.find((e) => e.id === ev.data.id);
    assert.equal(pub.taken, 1); assert.equal(pub.spots_left, 0); assert.equal(pub.state, 'full'); assert.equal(JSON.stringify(pub).includes('ann@x.com'), false, 'no personal data in public events');
    assert.equal((await A.get('/api/events')).data.mine[ev.data.id], 'registered');
    const regs = (await admin.get('/api/admin/registrations?event=' + ev.data.id)).data;
    assert.equal(regs.length, 2); assert.equal(regs.find((r) => r.name === 'Ann Lee').email, 'ann@x.com', 'email comes from the account');
    // cancel -> waitlist promoted
    assert.equal((await A.del(`/api/events/${ev.data.id}/register`)).status, 200);
    assert.equal((await B.get('/api/events')).data.mine[ev.data.id], 'registered');
    // bigger capacity + a new person goes straight in; a member can register too
    assert.equal((await admin.patch('/api/admin/events/' + ev.data.id, { capacity: 3 })).status, 200);
    const re = await A.post(`/api/events/${ev.data.id}/register`, { name: 'Ann Lee' }); assert.equal(re.data.status, 'registered', 're-register after cancelling');
    const M = client(srv.base); await M.post('/api/auth/member', { username: 'aarav', password: seedPw.aarav });
    assert.equal((await M.post(`/api/events/${ev.data.id}/register`, { name: 'Aarav K', email: 'aarav@x.com' })).status, 401, 'must change password first');
    // admin status change, CSV, delete
    const one = (await admin.get('/api/admin/registrations?event=' + ev.data.id)).data.find((r) => r.name === 'Bob Ray');
    assert.equal((await admin.patch('/api/admin/registrations/' + one.id, { status: 'attended', admin_note: '=cmd' })).data.status, 'attended');
    const csv = await admin.get('/api/admin/registrations.csv'); assert.equal(csv.status, 200); assert.match(csv.headers.get('content-type'), /text\/csv/); assert.match(csv.data, /Event,Event date,Name,Email/); assert.match(csv.data, /'=cmd/);
    assert.equal((await admin.del('/api/admin/registrations/' + one.id)).status, 200);
    // past / closed / unknown events
    const past = await admin.post('/api/admin/events', { title: 'Old', event_date: '2020-01-01', registration_open: true });
    assert.equal((await A.post(`/api/events/${past.data.id}/register`, { name: 'Ann Lee' })).status, 400);
    assert.equal((await A.post('/api/events/00000000-0000-0000-0000-000000000000/register', { name: 'Ann Lee' })).status, 404);
    // team event
    const team = await admin.post('/api/admin/events', { title: 'Hack', event_date: `${nextYear}-06-01`, registration_open: true, team_max: 3 });
    assert.equal((await A.post(`/api/events/${team.data.id}/register`, { name: 'Ann Lee' })).status, 400, 'team name required');
    const tr = await A.post(`/api/events/${team.data.id}/register`, { name: 'Ann Lee', team_name: 'Rockets', team_members: [{ name: 'Z', email: 'z@x.com' }, { name: 'Y' }, { name: 'extra' }] });
    assert.equal(tr.status, 201); assert.equal((await admin.get('/api/admin/registrations?event=' + team.data.id)).data[0].team_members.length, 2);
    // deleting an event removes its registrations
    assert.equal((await admin.del('/api/admin/events/' + team.data.id)).status, 200);
    assert.equal((await admin.get('/api/admin/registrations?event=' + team.data.id)).data.length, 0);
  });

  await t.test('public accounts: login, rate limit, change and admin reset', async () => {
    const U = client(srv.base);
    assert.equal((await U.post('/api/auth/login', { email: 'bob@x.com', password: 'wrong-password' })).status, 401);
    assert.equal((await U.post('/api/auth/login', { email: 'BOB@x.com', password: 'password-bob1' })).status, 200);
    assert.equal((await U.get('/api/auth/me')).data.user.email, 'bob@x.com');
    assert.equal((await U.post('/api/auth/password', { current: 'nope', next: 'brand-new-pass1' })).status, 400);
    assert.equal((await U.post('/api/auth/password', { current: 'password-bob1', next: 'brand-new-pass1' })).status, 200);
    assert.equal((await U.get('/api/auth/me')).data.user.email, 'bob@x.com', 'current session survives');
    assert.equal((await client(srv.base).post('/api/auth/login', { email: 'bob@x.com', password: 'password-bob1' })).status, 401);
    const list = (await admin.get('/api/admin/accounts')).data; const bob = list.find((u) => u.email === 'bob@x.com');
    assert.ok(bob); assert.equal(JSON.stringify(list).includes('hash'), false);
    const rs = await admin.post(`/api/admin/accounts/${bob.id}/reset-password`, {}); assert.equal(rs.status, 200);
    assert.equal((await U.get('/api/auth/me')).data.user, null, 'reset signs the user out');
    assert.equal((await client(srv.base).post('/api/auth/login', { email: 'bob@x.com', password: rs.data.password })).status, 200);
    // lockout after 5 failures on one account
    const R = client(srv.base); let last;
    for (let i = 0; i < 6; i++) last = await R.post('/api/auth/login', { email: 'ann@x.com', password: 'bad-' + i });
    assert.equal(last.status, 429); assert.ok(last.headers.get('retry-after'));
    assert.equal((await admin.del('/api/admin/accounts/' + bob.id)).status, 200);
    assert.equal((await client(srv.base).post('/api/auth/login', { email: 'bob@x.com', password: rs.data.password })).status, 401);
  });

  await t.test('news, dates, social, settings, delete member', async () => {
    const n = await admin.post('/api/admin/news', { title: 'Hello world', body: 'b', link_url: 'example.com' }); assert.equal(n.status, 201); assert.equal(n.data.published, true);
    assert.match((await client(srv.base).get('/')).data, /Hello world/);
    assert.equal((await admin.patch('/api/admin/news/' + n.data.id, { published: false })).data.published, false);
    assert.doesNotMatch((await client(srv.base).get('/')).data, /Hello world/);
    const d = await admin.post('/api/admin/dates', { title: 'Exam', date_on: `${nextYear}-03-03`, kind: 'Campus' }); assert.equal(d.status, 201);
    assert.equal((await admin.post('/api/admin/dates', { title: 'Bad', date_on: 'soon' })).status, 400);
    const so = await admin.post('/api/admin/social', { url: 'https://www.instagram.com/reel/AbCdEfGhI/', caption: 'cap' }); assert.equal(so.status, 201); assert.equal(so.data.kind, 'reel');
    assert.match((await client(srv.base).get('/')).data, /gx-ig/);
    assert.equal((await admin.put('/api/admin/settings', { stats: { members: 10, events: 2, projects: 3 }, social: { handle: '@geekroom' } })).status, 200);
    const st = (await admin.get('/api/admin/settings')).data; assert.deepEqual(st.stats, { members: 10, events: 2, projects: 3 }); assert.equal(st.social.handle, 'geekroom');
    assert.match((await client(srv.base).get('/')).data, /data-n="10"/);
    assert.equal((await admin.del('/api/admin/members/' + newMember.id)).status, 200);
    assert.equal((await admin.get('/api/admin/projects')).data.some((p) => p.id === project.id), false, 'member projects deleted with member');
    assert.equal((await admin.get('/api/admin/members')).data.length, 12);
  });

  await t.test('daily backup is a valid database copy', async () => {
    const dir = path.join(DATA, 'backups');
    let files = [];
    for (let i = 0; i < 60 && !files.length; i++) { await sleep(250); try { files = fs.readdirSync(dir).filter((f) => /^geek-room-\d{4}-\d{2}-\d{2}\.sqlite$/.test(f)); } catch { /* wait */ } }
    assert.equal(files.length, 1, srv.log);
    const { DatabaseSync } = require('node:sqlite');
    const b = new DatabaseSync(path.join(dir, files[0]), { readOnly: true });
    assert.equal(b.prepare('select count(*) n from members').get().n, 12);
    assert.equal(b.prepare('pragma integrity_check').get().integrity_check, 'ok'); b.close();
    assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.partial')), false);
  });

  await t.test('restart keeps data, sessions and does not reseed; SIGTERM exits cleanly', async () => {
    const code = await srv.stop(); assert.equal(code, 0); assert.match(srv.log, /SIGTERM: closing/);
    const before = srv.log;
    srv = await start(ENV);
    assert.doesNotMatch(srv.log, /Loaded the default content/);
    assert.equal((await client(srv.base).post('/api/auth/admin', { username: 'admin', password: 'test-admin-passphrase' })).status, 200);
    const c2 = client(srv.base); c2.jar.set('gr_admin', admin.jar.get('gr_admin'));
    assert.equal((await c2.get('/api/admin/members')).data.length, 12, 'cookie signed before the restart still works (secret persisted)');
    assert.ok(before.length > 0);
    // data outside the project folder only
    assert.ok(fs.existsSync(path.join(DATA, 'geek-room.sqlite'))); assert.ok(fs.existsSync(path.join(DATA, 'session-secret')));
  });
});

test('first start without ADMIN_PASSWORD or SESSION_SECRET, empty site', async (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'geekroom-test2-'));
  let srv = await start({ DATA_DIR: d, SEED_SAMPLE: 'off', BACKUP_DIR: 'off', NODE_ENV: 'production' });
  t.after(async () => { try { await srv.stop(); } catch { /* ignore */ } fs.rmSync(d, { recursive: true, force: true }); });
  const pw = (srv.log.match(/password: (\S+)/) || [])[1]; assert.ok(pw && pw.length === 16, srv.log);
  assert.doesNotMatch(srv.log, /Loaded the default content/);
  const c = client(srv.base);
  assert.equal((await c.get('/health')).status, 200);
  assert.equal((await c.get('/api/admin/members')).status, 401);
  const li = await c.post('/api/auth/admin', { username: 'admin', password: pw }); assert.equal(li.status, 200);
  assert.match(li.headers.get('set-cookie'), /Secure/, 'production sets Secure cookies');
  assert.equal((await c.get('/api/admin/members')).data.length, 0);
  assert.equal((await c.get('/')).status, 200);
  assert.equal(fs.existsSync(path.join(d, 'backups')), false, 'BACKUP_DIR=off');
  await srv.stop();
  srv = await start({ DATA_DIR: d, SEED_SAMPLE: 'off', BACKUP_DIR: 'off', NODE_ENV: 'production' });
  assert.doesNotMatch(srv.log, /ADMIN_PASSWORD is not set/, 'generated password is not shown again');
  assert.equal((await client(srv.base).post('/api/auth/admin', { username: 'admin', password: pw })).status, 200, 'same password after restart');
});
<<<<<<< HEAD
=======

test('port handling: busy default port moves on; busy explicit PORT fails clearly', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'geekroom-test3-'));
  const blocker = net.createServer().listen(3210, '0.0.0.0');
  await new Promise((r) => blocker.once('listening', r));
  const run = (env) => new Promise((resolve) => {
    const c = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.js')], { env: { PATH: process.env.PATH, DATA_DIR: d, BACKUP_DIR: 'off', SEED_SAMPLE: 'off', ...env }, cwd: ROOT });
    let log = ''; c.stdout.on('data', (x) => { log += x; }); c.stderr.on('data', (x) => { log += x; });
    c.once('exit', (code) => resolve({ code, log }));
    setTimeout(() => { if (c.exitCode === null) { resolve({ code: null, log, stop: () => c.kill('SIGTERM') }); } }, 3000);
  });
  try {
    const a = await run({});
    assert.equal(a.code, null, a.log); assert.match(a.log, /3210 is busy, trying 3211/); assert.match(a.log, /listening on 0\.0\.0\.0:3211/); assert.match(a.log, /Set PORT=3211/);
    assert.equal((await fetch('http://127.0.0.1:3211/health')).status, 200); a.stop();
    await sleep(500);
    const b = await run({ PORT: '3210' });
    assert.equal(b.code, 1); assert.match(b.log, /Port 3210 is already in use by another app/);
  } finally { blocker.close(); fs.rmSync(d, { recursive: true, force: true }); }
});
>>>>>>> 5616128 (ai_chat_bot)
