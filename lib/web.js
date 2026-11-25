// A small web framework on node:http, with the few Express features this app uses
// (app/Router, use/get/post/patch/put/delete, :params, static files, json/raw body parsing, sendFile).
// It exists so the project has ZERO npm dependencies: nothing to install, nothing native, nothing that can break
// during `npm install` on the phone. API names match Express, so the routes in server.js read the same.
const http = require('http');
const fs = require('fs');
const path = require('path');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff', '.map': 'application/json; charset=utf-8',
};
const SHORT = { html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8', text: 'text/plain; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8' };

const httpError = (status, msg, type) => Object.assign(new Error(msg), { status, type });
const bytes = (v) => (typeof v === 'number' ? v : (() => { const m = String(v).match(/^(\d+(?:\.\d+)?)\s*(kb|mb|b)?$/i); return m ? Math.floor(+m[1] * ({ kb: 1024, mb: 1048576, b: 1 }[(m[2] || 'b').toLowerCase()])) : 102400; })());

// ---------- path patterns: /a/:id/b  and  /files/* ----------
function compile(p) {
  if (p === '/' || p === '') return { re: /^\/?$/, names: [] };
  const names = [];
  const src = p.split('/').map((seg) => {
    if (seg === '*') { names.push('0'); return '(.*)'; }
    if (seg.startsWith(':')) { names.push(seg.slice(1)); return '([^/]+)'; }
    return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
  return { re: new RegExp('^' + src + '/?$'), names };
}
const decode = (s) => { try { return decodeURIComponent(s); } catch { throw httpError(400, 'Bad URL encoding', 'params.decode'); } };

// ---------- Router (the app is a Router with a few extras) ----------
function Router() {
  const layers = [];
  const r = (req, res, next) => r.handle(req, res, next);
  r.layers = layers;
  r.use = (a, b) => {
    const prefix = typeof a === 'string' ? a.replace(/\/+$/, '') : '';
    const fn = typeof a === 'string' ? b : a;
    layers.push({ prefix, fn });
    return r;
  };
  for (const m of ['get', 'post', 'put', 'patch', 'delete']) {
    r[m] = (p, ...fns) => { const c = compile(p); for (const fn of fns.flat()) layers.push({ method: m.toUpperCase(), ...c, fn }); return r; };
  }
  r.handle = (req, res, done) => {
    let i = 0;
    const next = (err) => {
      const L = layers[i++];
      if (!L) return done(err);
      if (L.method) { // route
        if (err || !(L.method === req.method || (req.method === 'HEAD' && L.method === 'GET'))) return next(err);
        const m = L.re.exec(req._path);
        if (!m) return next();
        try { req.params = Object.fromEntries(L.names.map((n, k) => [n, decode(m[k + 1])])); } catch (e) { return next(e); }
        return call(L.fn, err, req, res, next);
      }
      // middleware, optionally under a prefix
      const p = req._path;
      if (L.prefix && !(p === L.prefix || p.startsWith(L.prefix + '/'))) return next(err);
      if (!L.prefix) return call(L.fn, err, req, res, next);
      const saved = req._path, savedBase = req.baseUrl;
      req._path = p.slice(L.prefix.length) || '/';
      req.baseUrl = (savedBase || '') + L.prefix;
      return call(L.fn, err, req, res, (e) => { req._path = saved; req.baseUrl = savedBase; next(e); });
    };
    next();
  };
  return r;
}
function call(fn, err, req, res, next) {
  const isErr = fn.length === 4;
  if (err ? !isErr : isErr) return next(err);
  try {
    const out = isErr ? fn(err, req, res, next) : fn(req, res, next);
    if (out && typeof out.catch === 'function') out.catch(next);
  } catch (e) { next(e); }
}

// ---------- request / response helpers ----------
function decorate(req, res, app) {
  const u = new URL(req.url, 'http://local');
  req._path = u.pathname; req.baseUrl = ''; req.params = {};
  req.path = undefined; Object.defineProperty(req, 'path', { get: () => req._path, configurable: true });
  req.query = {}; for (const [k, v] of u.searchParams) req.query[k] = v;
  req.originalUrl = req.url;
  const trust = !!app.settings['trust proxy'];
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  req.ip = trust && xff.length ? xff[xff.length - 1] : (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  req.protocol = trust && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : (req.socket.encrypted ? 'https' : 'http');
  req.secure = req.protocol === 'https';
  req.get = (n) => req.headers[String(n).toLowerCase()];

  const head = req.method === 'HEAD';
  res.status = (c) => { res.statusCode = c; return res; };
  res.set = (a, b) => { if (typeof a === 'object') for (const [k, v] of Object.entries(a)) res.setHeader(k, v); else res.setHeader(a, b); return res; };
  res.get = (n) => res.getHeader(n);
  res.append = (n, v) => { res.appendHeader(n, v); return res; };
  res.type = (t) => { res.setHeader('Content-Type', SHORT[t] || (TYPES['.' + t]) || (/^text\//.test(t) && !/charset/.test(t) ? t + '; charset=utf-8' : t)); return res; };
  res.send = (body) => {
    if (res.headersSent) return res;
    if (body == null) body = '';
    if (typeof body === 'object' && !Buffer.isBuffer(body)) return res.json(body);
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', Buffer.isBuffer(body) ? 'application/octet-stream' : 'text/html; charset=utf-8');
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    res.setHeader('Content-Length', buf.length);
    res.end(head ? undefined : buf);
    return res;
  };
  res.json = (o) => { if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', SHORT.json); return res.send(Buffer.from(JSON.stringify(o))); };
  res.sendStatus = (c) => { res.statusCode = c; res.setHeader('Content-Type', SHORT.text); return res.send(http.STATUS_CODES[c] || String(c)); };
  res.redirect = (a, b) => { const code = typeof a === 'number' ? a : 302, to = typeof a === 'number' ? b : a; res.statusCode = code; res.setHeader('Location', to); res.setHeader('Content-Length', 0); res.end(); return res; };
  res.sendFile = (p, opts, cb) => {
    if (typeof opts === 'function') { cb = opts; opts = {}; }
    opts = opts || {};
    const full = opts.root ? path.resolve(opts.root, p) : path.resolve(p);
    const fail = (e) => (cb ? cb(e) : (!res.headersSent && res.sendStatus(404)));
    if (opts.root && !(full + path.sep).startsWith(path.resolve(opts.root) + path.sep)) return fail(Object.assign(new Error('Forbidden'), { status: 403 }));
    if (opts.dotfiles === 'deny' && full.split(path.sep).some((s) => s.startsWith('.') && s.length > 1 && s !== '..')) return fail(Object.assign(new Error('Not found'), { status: 404 }));
    fs.stat(full, (e, st) => {
      if (e || !st.isFile()) return fail(Object.assign(new Error('Not found'), { status: 404 }));
      const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', TYPES[path.extname(full).toLowerCase()] || 'application/octet-stream');
      res.setHeader('ETag', etag); res.setHeader('Last-Modified', st.mtime.toUTCString());
      if (opts.maxAge && !res.getHeader('Cache-Control')) {
        const secs = typeof opts.maxAge === 'number' ? Math.floor(opts.maxAge / 1000) : (/^(\d+)d$/.test(opts.maxAge) ? +RegExp.$1 * 86400 : 3600);
        res.setHeader('Cache-Control', `public, max-age=${secs}${opts.immutable ? ', immutable' : ''}`);
      }
      if (req.headers['if-none-match'] === etag) { res.statusCode = 304; res.end(); return cb && cb(); }
      res.setHeader('Content-Length', st.size);
      if (head) { res.end(); return cb && cb(); }
      const s = fs.createReadStream(full);
      s.on('error', (er) => { if (!res.headersSent) fail(er); else res.destroy(); });
      s.on('end', () => cb && cb());
      s.pipe(res);
    });
  };
}

// ---------- static files and body parsers ----------
function serveStatic(dir, { setHeaders } = {}) {
  const root = path.resolve(dir);
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let rel; try { rel = decode(req._path); } catch (e) { return next(e); }
    if (rel.includes('\0') || rel.endsWith('/')) return next();
    const full = path.join(root, rel);
    if (!full.startsWith(root + path.sep)) return next();
    fs.stat(full, (e, st) => {
      if (e || !st.isFile()) return next();
      if (setHeaders) setHeaders(res, full);
      res.sendFile(full, {}, () => {});
    });
  };
}
const typeIs = (req, types) => { const t = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase(); return types.some((x) => x === t || (x === 'application/json' && /\+json$/.test(t))); };
function parser({ limit, types, parse }) {
  const max = bytes(limit);
  return (req, res, next) => {
    if (req._bodyDone) return next();
    const has = 'transfer-encoding' in req.headers || +req.headers['content-length'] > 0;
    if (!has || !typeIs(req, types)) { if (req.body === undefined || req.body === null) req.body = {}; return next(); }
    req._bodyDone = true;
    if (+req.headers['content-length'] > max) { req.resume(); return next(httpError(413, 'Payload too large', 'entity.too.large')); }
    const chunks = []; let n = 0, dead = false;
    req.on('data', (c) => { if (dead) return; n += c.length; if (n > max) { dead = true; chunks.length = 0; req.resume(); next(httpError(413, 'Payload too large', 'entity.too.large')); } else chunks.push(c); });
    req.on('error', (e) => { if (!dead) { dead = true; next(e); } });
    req.on('end', () => {
      if (dead) return;
      try { req.body = parse(Buffer.concat(chunks)); } catch { return next(httpError(400, 'Malformed body', 'entity.parse.failed')); }
      next();
    });
  };
}

// ---------- the app ----------
function express() {
  const app = Router();
  app.settings = {};
  app.disable = (k) => { app.settings[k] = false; return app; };
  app.set = (k, v) => { app.settings[k] = v; return app; };
  const root = app.handle;
  const entry = (req, res) => {
    try { decorate(req, res, app); } catch { res.statusCode = 400; return res.end('Bad request'); }
    root(req, res, (err) => {
      if (res.headersSent) return res.destroy();
      if (err) { console.error('[error]', err && err.stack || err); return res.sendStatus(err.status && err.status < 600 ? err.status : 500); }
      res.sendStatus(404);
    });
  };
  // `app` itself is the Router function: wrap so http.createServer(entry) runs the full chain
  app.listen = (port, host, cb) => { const s = http.createServer(entry); s.keepAliveTimeout = 65000; s.listen(port, host, cb); return s; };
  app.callback = () => entry;
  return app;
}
express.Router = Router;
express.static = serveStatic;
express.json = ({ limit = '100kb' } = {}) => parser({ limit, types: ['application/json'], parse: (b) => { const t = b.toString('utf8').trim(); if (!t) return {}; if (t[0] !== '{' && t[0] !== '[') throw new Error('not an object'); return JSON.parse(t); } });
express.raw = ({ type = [], limit = '100kb' } = {}) => parser({ limit, types: [].concat(type).map((t) => t.toLowerCase()), parse: (b) => b });

module.exports = express;
