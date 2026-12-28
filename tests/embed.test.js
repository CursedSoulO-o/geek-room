const { test } = require('node:test');
const assert = require('node:assert/strict');
const { checkEmbed } = require('../lib/embed');
const safeUrl = async (u) => new URL(u);
const fake = (headers, status = 200) => async () => ({ status, ok: status < 400, headers: new Headers(headers), body: { cancel: async () => {} } });
const run = (headers, status, url = 'https://app.example/', origin = 'https://club.example') => checkEmbed(url, origin, { safeUrl, fetchImpl: fake(headers, status) });

test('live preview framing check', async () => {
  assert.equal((await run({})).ok, true, 'no restrictions');
  const x = await run({ 'x-frame-options': 'DENY' }); assert.equal(x.ok, false); assert.match(x.note, /X-Frame-Options/); assert.match(x.note, /frame-ancestors https:\/\/club\.example/);
  assert.equal((await run({ 'x-frame-options': 'SAMEORIGIN' })).ok, false, 'another site sending SAMEORIGIN');
  assert.equal((await run({ 'x-frame-options': 'SAMEORIGIN' }, 200, 'https://club.example/')).ok, true, 'the site previewing itself');
  assert.equal((await run({ 'x-frame-options': 'SAMEORIGIN' }, 200, 'https://club.example/', 'http://club.example')).ok, true, 'server sees http behind a tunnel');
  assert.equal((await run({ 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" })).ok, false);
  assert.equal((await run({ 'content-security-policy': 'frame-ancestors *' })).ok, true);
  assert.equal((await run({ 'content-security-policy': 'frame-ancestors https://club.example' })).ok, true);
  assert.equal((await run({ 'content-security-policy': 'frame-ancestors https://other.example' })).ok, false);
  assert.equal((await run({ 'content-security-policy': 'frame-ancestors https://*.example' })).ok, true, 'wildcard host with scheme');
  assert.equal((await run({ 'content-security-policy': 'frame-ancestors https://*.other.example' })).ok, false);
  assert.equal((await run({}, 502)).ok, false, 'error pages are not previewed');
  assert.equal((await checkEmbed('http://app.example/', 'https://club.example', { safeUrl, fetchImpl: fake({}) })).ok, false, 'https only');
  assert.equal((await checkEmbed('https://x.example/', '', { safeUrl, fetchImpl: async () => { throw new Error('down'); } })).ok, false, 'unreachable');
  assert.equal((await checkEmbed('https://x.example/', '', { safeUrl: async () => { throw new Error('private network'); }, fetchImpl: fake({}) })).note, 'private network');
});
