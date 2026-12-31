'use strict';
const crypto = require('crypto');

function setupAdmin(server, options) {
  const events = [];
  const sessions = new Map();
  const attempts = new Map();
  const started = Date.now();
  const maxEvents = 300;
  const password = process.env.ADMIN_PASSWORD || '';
  const sessionSecret = process.env.ADMIN_SESSION_SECRET || '';
  const active = password.length >= 16 && sessionSecret.length >= 32;
  if (!active) console.warn('[admin] Disabled: set ADMIN_PASSWORD (16+ characters) and ADMIN_SESSION_SECRET (32+ characters) in Render Environment.');

  function record(req, status, ms, route) {
    const path = route || '/';
    if (path.startsWith('/admin')) return;
    events.unshift({ at: Date.now(), method: req.method, path: path.slice(0, 160), status, ms: Math.round(ms) });
    if (events.length > maxEvents) events.length = maxEvents;
  }
  function json(res, code, body, headers = {}) {
    res.writeHead(code, Object.assign({
      'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer'
    }, headers));
    res.end(JSON.stringify(body));
  }
  function deny(res) { json(res, 401, { ok: false, error: 'Unauthorized' }); }
  function tokenHash(token) { return crypto.createHmac('sha256', sessionSecret).update(token).digest('hex'); }
  function auth(req) {
    const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('unity_admin='));
    if (!cookie) return null;
    const token = cookie.slice('unity_admin='.length);
    if (!/^[a-f0-9]{64}$/.test(token)) return null;
    const key = tokenHash(token);
    const s = sessions.get(key);
    if (!s || s.exp < Date.now()) { sessions.delete(key); return null; }
    return { key, session: s };
  }
  function csrf(req, session) {
    const value = req.headers['x-csrf-token'];
    return typeof value === 'string' && value.length === session.csrf.length &&
      crypto.timingSafeEqual(Buffer.from(value), Buffer.from(session.csrf));
  }
  function sameOrigin(req) {
    if (req.headers['sec-fetch-site'] === 'cross-site') return false;
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      const expected = process.env.ADMIN_ORIGIN || (process.env.RENDER_EXTERNAL_URL || ('http://' + req.headers.host));
      return new URL(origin).origin === new URL(expected).origin;
    } catch { return false; }
  }
  function cookieClear(res) {
    res.setHeader('Set-Cookie', 'unity_admin=; HttpOnly; Secure; SameSite=Strict; Path=/admin; Max-Age=0');
  }
  function handle(req, res, url) {
    if (!url.pathname.startsWith('/admin')) return false;
    if (!active) { json(res, 503, { ok: false, error: 'Admin not configured' }); return true; }
    const p = url.pathname;
    if (p === '/admin/app.js' && req.method === 'GET') {
      const script = require('fs').readFileSync(require('path').join(__dirname, 'admin-app.js'));
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': script.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(script); return true;
    }
    if (p === '/admin' && req.method === 'GET') {
      const html = require('fs').readFileSync(require('path').join(__dirname, 'admin.html'));
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length,
        'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      });
      res.end(html); return true;
    }
    const client = String(req.socket.remoteAddress || 'unknown');
    const ipKey = crypto.createHash('sha256').update(client).digest('hex');
    if (p === '/admin/api/login' && req.method === 'POST') {
      if (!sameOrigin(req)) { deny(res); return true; }
      const a = attempts.get(ipKey) || { count: 0, after: Date.now() + 15 * 60 * 1000 };
      if (a.after < Date.now()) { a.count = 0; a.after = Date.now() + 15 * 60 * 1000; }
      if (a.count >= 8) { json(res, 429, { ok: false, error: 'Too many attempts' }); return true; }
      attempts.set(ipKey, a);
      let body = '', tooBig = false;
      req.on('data', chunk => {
        body += chunk;
        if (body.length > 1024) { tooBig = true; req.destroy(); }
      });
      req.on('end', () => {
        if (tooBig) return;
        let supplied = '';
        try { supplied = JSON.parse(body).password; } catch {}
        supplied = typeof supplied === 'string' ? supplied : '';
        const candidate = crypto.createHash('sha256').update(supplied).digest();
        const expected = crypto.createHash('sha256').update(password).digest();
        if (!crypto.timingSafeEqual(candidate, expected)) {
          a.count++; json(res, 401, { ok: false, error: 'Invalid credentials' }); return;
        }
        attempts.delete(ipKey);
        const token = crypto.randomBytes(32).toString('hex');
        const csrfToken = crypto.randomBytes(24).toString('hex');
        sessions.set(tokenHash(token), { exp: Date.now() + 8 * 60 * 60 * 1000, csrf: csrfToken });
        const secure = process.env.NODE_ENV === 'production' || !!process.env.RENDER;
        json(res, 200, { ok: true, csrf: csrfToken }, { 'Set-Cookie': 'unity_admin=' + token + '; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=28800' + (secure ? '; Secure' : '') });
      });
      return true;
    }
    const user = auth(req);
    if (!user) { deny(res); return true; }
    if (p === '/admin/api/summary' && req.method === 'GET') {
      const recent = events.filter(e => e.at > Date.now() - 24 * 60 * 60 * 1000);
      json(res, 200, {
        ok: true, uptimeSeconds: Math.floor((Date.now() - started) / 1000),
        captured: events.length, requests24h: recent.length,
        errors24h: recent.filter(e => e.status >= 500).length,
        blocked24h: recent.filter(e => e.status === 401 || e.status === 403 || e.status === 429).length,
        events: events.slice(0, 100), csrf: user.session.csrf,
        note: 'In-memory statistics only; reset after service restart. Paths omit query strings. No IP addresses, cookies, or request bodies are recorded.'
      }); return true;
    }
    if (p === '/admin/api/logout' && req.method === 'POST') {
      if (!sameOrigin(req) || !csrf(req, user.session)) { deny(res); return true; }
      sessions.delete(user.key);
      cookieClear(res);
      json(res, 200, { ok: true }); return true;
    }
    json(res, 404, { ok: false, error: 'Not Found' }); return true;
  }
  setInterval(() => {
    const now = Date.now();
    for (const [k,v] of sessions) if (v.exp < now) sessions.delete(k);
    for (const [k,v] of attempts) if (v.after < now) attempts.delete(k);
  }, 60000).unref();
  return { handle, record };
}
module.exports = setupAdmin;
