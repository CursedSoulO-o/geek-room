// "Sign in with Google" (OpenID Connect, authorization-code flow), no packages.
//   start    -> redirect to Google with a random `state` and `nonce` (kept in a short-lived signed cookie)
//   callback -> check `state`, swap the code for tokens server-to-server (the client secret never reaches a browser),
//               check the ID token's issuer, audience, expiry, nonce and verified email, then hand back who signed in.
// Per OIDC Core 3.1.3.7 the ID token that comes straight from Google's token endpoint over TLS needs no separate signature check.
// Signing in with Google does NOT make anyone a member: server.js decides that (invite / admin approval).
const crypto = require('crypto');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

class GoogleError extends Error { constructor(msg, code = 'google_failed') { super(msg); this.code = code; } }

function createGoogle(env, fetchImpl = fetch) {
  const id = env.GOOGLE_CLIENT_ID || '', secret = env.GOOGLE_CLIENT_SECRET || '';
  const authUrl = env.GOOGLE_AUTH_URL || AUTH_URL, tokenUrl = env.GOOGLE_TOKEN_URL || TOKEN_URL; // overridable only so tests can use a fake Google
  const enabled = !!(id && secret);
  const rnd = () => crypto.randomBytes(18).toString('base64url');

  function redirectUri(req) {
    if (env.GOOGLE_REDIRECT_URI) return env.GOOGLE_REDIRECT_URI;
    if (env.PUBLIC_URL) return env.PUBLIC_URL.replace(/\/+$/, '') + '/api/auth/google/callback';
    return `${req.protocol}://${req.get('host')}/api/auth/google/callback`;
  }
  function start(req) {
    const state = rnd(), nonce = rnd();
    const q = new URLSearchParams({ client_id: id, redirect_uri: redirectUri(req), response_type: 'code', scope: 'openid email profile', state, nonce, prompt: 'select_account' });
    return { url: `${authUrl}?${q}`, state, nonce };
  }
  async function finish(req, { code, state }, saved) {
    if (!saved || !state || !crypto.timingSafeEqual(Buffer.from(String(saved.s).padEnd(64)), Buffer.from(String(state).padEnd(64)))) throw new GoogleError('The sign-in session expired. Try again.', 'state');
    if (!code) throw new GoogleError('Google did not return a sign-in code.', 'no_code');
    let tok;
    try {
      const r = await fetchImpl(tokenUrl, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(15000),
        body: new URLSearchParams({ code: String(code), client_id: id, client_secret: secret, redirect_uri: redirectUri(req), grant_type: 'authorization_code' }) });
      tok = await r.json();
      if (!r.ok || !tok.id_token) throw new Error((tok && tok.error) || `HTTP ${r.status}`);
    } catch (e) { throw new GoogleError('Google sign-in could not be completed. Try again.', 'token'); }
    let c;
    try { c = JSON.parse(Buffer.from(String(tok.id_token).split('.')[1], 'base64url').toString()); } catch { throw new GoogleError('Google sent an unreadable response.', 'bad_token'); }
    const now = Date.now() / 1000;
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)) throw new GoogleError('Unexpected token issuer.', 'bad_token');
    if (c.aud !== id) throw new GoogleError('Token was issued for another app.', 'bad_token');
    if (!(c.exp > now - 30)) throw new GoogleError('The sign-in expired. Try again.', 'expired');
    if (!c.nonce || c.nonce !== saved.n) throw new GoogleError('The sign-in session did not match. Try again.', 'state');
    if (!c.sub || !c.email || c.email_verified !== true) throw new GoogleError('Your Google email is not verified.', 'unverified');
    return { sub: String(c.sub), email: String(c.email).toLowerCase(), name: String(c.name || c.email.split('@')[0]).slice(0, 60), picture: c.picture || '' };
  }
  return { enabled, start, finish };
}
module.exports = { createGoogle, GoogleError };
