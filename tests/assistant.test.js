// End-to-end checks for the assistant, knowledge base, Google sign-in, review and audit.
// Starts the real server plus a fake OpenAI-compatible model and a fake Google. Run: npm test
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, () => { const p = s.address().port; s.close(() => res(p)); }); });
const listen = (handler) => new Promise((res) => { const s = http.createServer(handler).listen(0, '127.0.0.1', () => res(s)); });

function start(env) {
  return new Promise(async (resolve, reject) => {
    const port = await freePort();
    const child = spawn(process.execPath, ['--no-warnings', path.join(ROOT, 'server.js')], { env: { PATH: process.env.PATH, PORT: String(port), ...env }, cwd: ROOT });
    let log = ''; child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
    const srv = { port, base: `http://127.0.0.1:${port}`, get log() { return log; }, stop: () => new Promise((r) => { child.once('exit', r); child.kill('SIGTERM'); }) };
    child.once('exit', (c) => reject(new Error('server exited early (' + c + '):\n' + log)));
    for (let i = 0; i < 100; i++) { try { if ((await fetch(srv.base + '/health')).status === 200) { child.removeAllListeners('exit'); return resolve(srv); } } catch { /* not yet */ } await sleep(100); }
    reject(new Error('server did not start:\n' + log));
  });
}
function client(base) {
  const jar = new Map();
  const call = async (method, url, body, { raw, headers = {} } = {}) => {
    const h = { 'X-Requested-With': 'geekroom', ...headers };
    if (jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    let payload; if (raw) payload = raw; else if (body !== undefined) { h['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
    const r = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const v = kv.slice(i + 1); if (v === '' || /Max-Age=0/i.test(c)) jar.delete(kv.slice(0, i)); else jar.set(kv.slice(0, i), v); }
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('ndjson') ? await r.text() : ct.includes('json') ? await r.json() : ct.startsWith('text/') ? await r.text() : Buffer.from(await r.arrayBuffer());
    return { status: r.status, data, headers: r.headers };
  };
  return { jar, call, get: (u) => call('GET', u), post: (u, b, o) => call('POST', u, b, o), patch: (u, b) => call('PATCH', u, b), put: (u, b) => call('PUT', u, b), del: (u) => call('DELETE', u) };
}
const events = (text) => String(text).split('\n').filter(Boolean).map((l) => JSON.parse(l));
const answerText = (evs) => evs.filter((e) => e.type === 'delta' || e.type === 'replace').reduce((a, e) => (e.type === 'replace' ? e.text : a + e.text), '');

// a hand-made one-page PDF (uncompressed) so the PDF reader is exercised without any library
function tinyPdf(text) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const stream = `BT /F1 12 Tf 72 700 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${off.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

test('assistant, knowledge, Google sign-in, review and audit', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'geekroom-ai-test-'));
  const modelCalls = [];
  const model = await listen((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; });
    req.on('end', () => {
      modelCalls.push({ url: req.url, auth: req.headers.authorization, body: b });
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      for (const part of ['The lab opens ', 'at nine in the morning [1].']) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: part } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`); res.end();
    });
  });
  const GID = 'test-client-id.apps.example', pending = new Map();
  const google = await listen((req, res) => {
    let b = ''; req.on('data', (d) => { b += d; });
    req.on('end', () => {
      const p = new URLSearchParams(b), who = JSON.parse(Buffer.from(p.get('code'), 'base64url').toString());
      const body = Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: GID, exp: Math.floor(Date.now() / 1000) + 600, nonce: who.nonce, sub: who.sub, email: who.email, email_verified: true, name: who.name })).toString('base64url');
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ id_token: `x.${body}.y` }));
    });
  });
  const srv = await start({ DATA_DIR: path.join(tmp, 'data'), ADMIN_PASSWORD: 'test-admin-passphrase', BACKUP_TIME: '00:00', SEED_SAMPLE: 'on', EMBED_CHECK: 'off',
    GOOGLE_CLIENT_ID: GID, GOOGLE_CLIENT_SECRET: 'shh', GOOGLE_TOKEN_URL: `http://127.0.0.1:${google.address().port}/token`, GOOGLE_AUTH_URL: 'http://127.0.0.1:1/auth' });
  t.after(async () => { await srv.stop(); model.close(); google.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

  const admin = client(srv.base), guest = client(srv.base), member = client(srv.base);
  assert.equal((await admin.post('/api/auth/admin', { username: 'admin', password: 'test-admin-passphrase' })).status, 200);

  await t.test('admin-only endpoints are closed to guests and members', async () => {
    for (const u of ['/api/admin/ai', '/api/admin/kb', '/api/admin/chats', '/api/admin/audit', '/api/admin/overview', '/api/admin/access']) assert.equal((await guest.get(u)).status, 401, u);
    assert.equal((await guest.post('/api/admin/kb/text', { title: 'x', text: 'y' })).status, 401);
  });

  await t.test('without a model the assistant still answers by quoting the site', async () => {
    const cfg = await guest.get('/api/chat/config'); assert.equal(cfg.data.enabled, true); assert.equal(cfg.data.mode, 'quotes');
    const r = await guest.post('/api/chat', { message: 'When is the Hack the Room hackathon?' });
    const evs = events(r.data); assert.equal(evs.at(-1).type, 'done'); assert.equal(evs.at(-1).mode, 'retrieval_only');
    assert.match(answerText(evs), /Hack the Room/);
    const none = events((await guest.post('/api/chat', { message: 'what is the price of bitcoin' })).data);
    assert.equal(none.at(-1).mode, 'not_found'); assert.match(answerText(none), /couldn't find/);
    assert.equal((await guest.post('/api/chat', { message: '' })).status, 400);
    assert.equal((await guest.post('/api/chat', { message: 'x'.repeat(601) })).status, 400);
  });

  await t.test('"any event update?" lists upcoming events only, and typos or follow-ups do not pull in unrelated events', async () => {
    const mk = await admin.post('/api/admin/projects', { title: 'Bharti AI', description: 'An academic assistant for students.', status: 'published', url: '', tags: ['AI'] });
    assert.ok([200, 201].includes(mk.status), JSON.stringify(mk.data));
    await sleep(2200); // website knowledge rebuilds shortly after a change
    const ask = async (message, history) => { const evs = events((await guest.post('/api/chat', { message, history })).data); return { evs, text: answerText(evs), mode: evs.at(-1).mode }; };
    const up = await ask('Any event update?');
    assert.equal(up.mode, 'retrieval_only'); assert.match(up.text, /upcoming Geek Room events, soonest first/);
    assert.ok(!/This event has finished/.test(up.text), 'finished events are not listed as updates');
    const dates = [...up.text.matchAll(/\*\*Date:\*\* (\d+) (\w+) (\d{4})/g)].map((m) => Date.parse(`${m[1]} ${m[2]} ${m[3]} UTC`));
    assert.ok(dates.length >= 2 && dates.every((d, i) => !i || d >= dates[i - 1]), 'sorted soonest first: ' + up.text);
    // the typo "Bharit" finds the project; the earlier event question must not be borrowed for it
    const b = await ask('Bharit AI', [{ role: 'user', content: 'Any event update?' }, { role: 'assistant', content: up.text }]);
    assert.match(b.text, /Bharti AI/, b.text); assert.ok(!/Date:\*\*/.test(b.text), 'no unrelated events: ' + b.text);
    // a short unrelated word must not match inside other words ("ai" in "maintainers")
    const z = await ask('ai zzz');
    assert.ok(!/maintainers/.test(z.text), z.text);
    // a real follow-up still works
    const f = await ask('when is it?', [{ role: 'user', content: 'Tell me about the Hack the Room hackathon' }]);
    assert.match(f.text, /Hack the Room/);
  });

  await t.test('provider, key and test connection; the key is never returned', async () => {
    const base = `http://127.0.0.1:${model.address().port}`;
    const put = await admin.put('/api/admin/ai', { provider: 'openai-compatible', base_url: base, model: 'fake-model', limits: { ip_per_min: 100, ip_per_day: 1000 } });
    assert.equal(put.status, 200, JSON.stringify(put.data));
    const kr = await admin.post('/api/admin/ai/keys', { provider: 'openai-compatible', key: 'sk-secret-test-key-123456' }); assert.equal(kr.status, 201, JSON.stringify(kr.data));
    for (const u of ['/api/admin/ai', '/api/chat/config']) assert.ok(!JSON.stringify((await admin.get(u)).data).includes('secret-test-key'), u + ' leaked the key');
    const test = await admin.post('/api/admin/ai/test'); assert.equal(test.data.ok, true, JSON.stringify(test.data));
    assert.equal(modelCalls.at(-1).auth, 'Bearer sk-secret-test-key-123456');
    assert.equal((await admin.put('/api/admin/ai', { base_url: 'not a url' })).status, 400);
  });

  await t.test('knowledge: txt, pdf and members-only isolation', async () => {
    const up = async (name, buf, scope) => admin.post(`/api/admin/kb/upload?filename=${encodeURIComponent(name)}&scope=${scope}`, undefined, { raw: buf, headers: { 'Content-Type': 'application/octet-stream' } });
    const a = await up('lab-hours.txt', Buffer.from('Robotics lab hours\n\nThe robotics lab opens at nine in the morning and closes at five in the evening on weekdays.'), 'public');
    assert.equal(a.status, 201, JSON.stringify(a.data)); assert.equal(a.data.status, 'indexed');
    const pdf = await up('rules.pdf', tinyPdf('Hackathon laptop rule: every team must bring its own laptop charger and extension cable.'), 'public');
    assert.equal(pdf.status, 201, JSON.stringify(pdf.data)); assert.equal(pdf.data.status, 'indexed');
    const secret = await admin.post('/api/admin/kb/text', { title: 'Committee notes', scope: 'members', text: 'The committee vault code word is PINEAPPLE-ZEBRA and only members may be told.' });
    assert.equal(secret.status, 201);
    assert.equal((await up('scan.pdf', Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'), 'public')).status, 400, 'a PDF with no text is refused clearly');
    assert.equal((await admin.post('/api/admin/kb/url', { url: 'http://127.0.0.1:1/x' })).status, 400, 'private addresses are refused');
    const s1 = (await admin.get('/api/admin/kb/search?q=vault+code+word&scope=public')).data; assert.equal(s1.relevant, false);
    const s2 = (await admin.get('/api/admin/kb/search?q=vault+code+word&scope=members')).data; assert.equal(s2.relevant, true);
  });

  await t.test('grounded answers stream, cite sources and never leak members-only text to guests', async () => {
    modelCalls.length = 0;
    const r = events((await guest.post('/api/chat', { message: 'What time does the robotics lab open?' })).data);
    assert.equal(r.at(-1).mode, 'grounded'); assert.match(answerText(r), /nine in the morning \[1\]/);
    const src = r.find((e) => e.type === 'sources'); assert.ok(src && src.sources.length >= 1);
    assert.match(modelCalls.at(-1).body, /robotics lab opens at nine/i, 'excerpts reach the model');
    modelCalls.length = 0;
    const g = events((await guest.post('/api/chat', { message: 'What is the vault code word?' })).data);
    assert.equal(g.at(-1).mode, 'not_found'); assert.equal(modelCalls.length, 0, 'no model call without relevant public material');
    assert.ok(!JSON.stringify(g).includes('PINEAPPLE'));
  });

  await t.test('members: temporary password, then members-only answers', async () => {
    const r = await admin.post('/api/admin/members', { username: 'asha.test', display_name: 'Asha Test', member_type: 'member', department: 'technical' });
    assert.equal(r.status, 201); assert.equal(r.data.member.status, 'active');
    await member.post('/api/auth/member', { username: 'asha.test', password: r.data.password });
    assert.equal((await member.post('/api/me/password', { current: r.data.password, next: 'a-new-password-1' })).status, 200);
    modelCalls.length = 0;
    const m = events((await member.post('/api/chat', { message: 'What is the vault code word?' })).data);
    assert.equal(m.at(-1).mode, 'grounded'); assert.match(modelCalls.at(-1).body, /PINEAPPLE-ZEBRA/);
    const dash = await member.get('/api/me/dashboard'); assert.equal(dash.status, 200); assert.equal(dash.data.status, 'active'); assert.ok(dash.data.completion.percent >= 0);
  });

  await t.test('project review: member projects wait for approval, then publish', async () => {
    const p = await member.post('/api/me/projects', { title: 'Review Me', description: 'A small project to test the queue.' });
    assert.equal(p.status, 201); assert.equal(p.data.status, 'pending');
    const pub = async () => (await fetch(srv.base + '/m/asha.test')).text();
    assert.ok(!(await pub()).includes('Review Me'), 'pending projects are not public');
    assert.equal((await admin.post(`/api/admin/projects/${p.data.id}/review`, { decision: 'reject' })).status, 400, 'a reason is required');
    const rej = await admin.post(`/api/admin/projects/${p.data.id}/review`, { decision: 'reject', note: 'Add a link' }); assert.equal(rej.data.status, 'rejected');
    assert.equal((await member.get('/api/me/projects')).data[0].review_note, 'Add a link');
    assert.equal((await admin.post(`/api/admin/projects/${p.data.id}/review`, { decision: 'approve' })).data.status, 'published');
    assert.ok((await pub()).includes('Review Me'));
    assert.equal((await member.patch('/api/me/projects/' + p.data.id, { title: 'Review Me v2' })).data.status, 'pending', 'an edit goes back to review');
    assert.ok(!(await pub()).includes('Review Me'));
    await admin.put('/api/admin/access', { review_required: false });
    assert.equal((await member.post('/api/me/projects', { title: 'No Review', description: 'Goes straight up.' })).data.status, 'published');
  });

  await t.test('live website preview on a project card', async () => {
    const mk = (b) => admin.post('/api/admin/projects', { title: 'Live Site', description: 'Shows the running site.', featured: true, ...b });
    assert.equal((await mk({ url: 'https://example.com/app', live_preview: true })).status, 201);
    const home = await (await fetch(srv.base + '/')).text();
    assert.match(home, /<a class="im tilt live"[^>]*href="https:\/\/example\.com\/app"[^>]*><iframe src="https:\/\/example\.com\/app"[^>]*sandbox="[^"]*"/);
    assert.equal((await fetch(srv.base + '/')).headers.get('x-frame-options'), 'SAMEORIGIN', 'the site can preview itself but no one else can frame it');
    await admin.post('/api/admin/projects', { title: 'Plain Http', description: 'x', featured: true, url: 'http://example.org/', live_preview: true });
    assert.ok(!(await (await fetch(srv.base + '/')).text()).includes('src="http://example.org'), 'only https sites are embedded');
  });

  await t.test('Google sign-in: an unknown account is only a request until approved; suspended is blocked', async () => {
    const via = async (email, sub) => {
      const g = client(srv.base);
      const st = await g.get('/api/auth/google/start'); assert.equal(st.status, 302);
      const loc = new URL(st.headers.get('location')); const state = loc.searchParams.get('state'), nonce = loc.searchParams.get('nonce');
      const code = Buffer.from(JSON.stringify({ email, sub, nonce, name: 'Gita Google' })).toString('base64url');
      const cb = await g.get(`/api/auth/google/callback?code=${code}&state=${state}`);
      return { g, loc: cb.headers.get('location'), cb };
    };
    assert.equal((await guest.get('/api/auth/config')).data.google, true);
    const bad = client(srv.base); const st = await bad.get('/api/auth/google/start'); const q = new URL(st.headers.get('location')).searchParams;
    const forged = await bad.get(`/api/auth/google/callback?code=${Buffer.from(JSON.stringify({ email: 'x@y.z', sub: '9', nonce: 'WRONG' })).toString('base64url')}&state=${q.get('state')}`);
    assert.match(forged.headers.get('location'), /err=/, 'a wrong nonce is refused');
    const noState = await client(srv.base).get('/api/auth/google/callback?code=abc&state=abc'); assert.match(noState.headers.get('location'), /err=/);

    const first = await via('gita@example.com', 'sub-gita');
    assert.equal(first.loc, '/member?pending=1'); assert.ok(!(await first.g.get('/api/auth/me')).data.member, 'no session for a request');
    const mem = (await admin.get('/api/admin/members')).data.find((m) => m.google_email === 'gita@example.com');
    assert.ok(mem && mem.status === 'pending');
    assert.ok(!(await (await fetch(srv.base + '/members')).text()).includes(mem.username), 'pending members are not public');
    assert.equal((await admin.patch('/api/admin/members/' + mem.id, { status: 'active' })).status, 200);
    const ok = await via('gita@example.com', 'sub-gita'); assert.equal(ok.loc, '/member');
    const me = await ok.g.get('/api/auth/me'); assert.equal(me.data.member.username, mem.username); assert.equal(me.data.member.must_change, false, 'Google members are not forced to set a password');
    assert.equal((await ok.g.get('/api/me/dashboard')).status, 200);
    await admin.patch('/api/admin/members/' + mem.id, { status: 'suspended' });
    assert.equal((await ok.g.get('/api/me/projects')).status, 401, 'suspending ends existing sessions');
    assert.match((await via('gita@example.com', 'sub-gita')).loc, /err=suspended/);
    const other = await via('gita@example.com', 'someone-else'); assert.match(other.loc, /err=mismatch/, 'a different Google account cannot take over a linked member');
    await admin.put('/api/admin/access', { google_signup: 'off' });
    assert.match((await via('new@example.com', 'sub-new')).loc, /err=not_invited/);
    await admin.put('/api/admin/access', { google_signup: 'request' });
    const sus = await member.post('/api/auth/member', { username: mem.username, password: 'wrong-password' }); assert.ok([401, 403].includes(sus.status));
  });

  await t.test('feedback, chat log, unanswered queue and audit trail', async () => {
    const r = events((await guest.post('/api/chat', { message: 'Tell me about the quantum canteen menu' })).data);
    const done = r.at(-1); assert.equal(done.mode, 'not_found'); assert.match(done.id, /^[0-9a-f-]{36}$/);
    assert.equal((await guest.post('/api/chat/feedback', { id: done.id, rating: -1 })).status, 200);
    const logs = (await admin.get('/api/admin/chats?rating=down')).data; assert.ok(logs.some((l) => l.id === done.id && l.rating === -1));
    assert.ok(!JSON.stringify(logs).includes('127.0.0.1'), 'no IP address in chat logs');
    const un = (await admin.get('/api/admin/unanswered')).data; assert.ok(un.some((u) => /quantum canteen/.test(u.question)));
    const audit = (await admin.get('/api/admin/audit?limit=300')).data.map((a) => a.action).join(' ');
    for (const a of ['google_access_requested', 'member_login_google', 'google_login_failed']) assert.match(audit, new RegExp(a), a);
    assert.ok(audit.length > 50);
    assert.ok(!JSON.stringify((await admin.get('/api/admin/audit?limit=300')).data).includes('127.0.0.1'), 'audit stores a hash, not the IP');
    const ov = (await admin.get('/api/admin/overview')).data; assert.ok(ov.assistant.docs >= 5); assert.ok(ov.assistant.chats_24h >= 1);
  });

  await t.test('moderation, switch-off and rate limits', async () => {
    const mod = events((await guest.post('/api/chat', { message: 'you are a stupid fucking idiot' })).data);
    assert.ok(['moderated', 'smalltalk', 'not_found'].includes(mod.at(-1).mode)); // never reaches the model as a grounded answer
    assert.notEqual(mod.at(-1).mode, 'grounded');
    await admin.put('/api/admin/ai', { limits: { ip_per_min: 2 } });
    const codes = []; for (let i = 0; i < 5; i++) codes.push((await client(srv.base).post('/api/chat', { message: 'hello there' })).status);
    assert.ok(codes.includes(429), 'per-minute limit applies: ' + codes);
    await admin.put('/api/admin/ai', { limits: { ip_per_min: 100 }, enabled: false });
    assert.equal((await client(srv.base).post('/api/chat', { message: 'hello' })).status, 503);
    assert.equal((await guest.get('/api/chat/config')).data.enabled, false);
  });
});
