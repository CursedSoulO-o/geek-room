const crypto = require('crypto');

// ---- passwords (scrypt, built in; no native modules) ----
const hashPassword = (pw) => {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
};
const verifyPassword = (pw, stored) => {
  try {
    const [, s, k] = String(stored).split('$');
    const key = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
    return crypto.timingSafeEqual(key, Buffer.from(k, 'hex'));
  } catch { return false; }
};
const safeEqual = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
// no look-alike characters (0/O, 1/l/I) so passwords are easy to read out and type
const ALPHA = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const genPassword = (n = 12) => Array.from({ length: n }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join('');

// ---- signed session tokens (HMAC-SHA256, no extra dependency) ----
const b64 = (b) => Buffer.from(b).toString('base64url');
const sign = (payload, secret, ttlSec) => {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  const mac = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return body + '.' + mac;
};
const verify = (token, secret) => {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const good = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (mac.length !== good.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(good))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
};
// short fingerprint of the current password hash: changing/resetting a password logs out old sessions
const pv = (hash) => crypto.createHash('sha256').update(String(hash)).digest('hex').slice(0, 10);

const parseCookies = (h) => Object.fromEntries(String(h || '').split(';').map((c) => c.trim().split(/=(.*)/s).slice(0, 2)).filter(([k]) => k));

module.exports = { hashPassword, verifyPassword, safeEqual, genPassword, sign, verify, pv, parseCookies };
