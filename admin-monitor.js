'use strict';
const crypto = require('crypto');

function setupAdmin(server, options) {
  const events = [];
  const sessions = new Map();
  const attempts = new Map();
  const started = Date.now();
  const hourly = new Map();
  const secure = process.env.NODE_ENV === 'production' || !!process.env.RENDER;
  const maxSessions = 100;
  const securityEvents = [];
  function audit(type) {
    securityEvents.unshift({ at: Date.now(), type });
    if (securityEvents.length > 100) securityEvents.length = 100;
  }
  const maxEvents = 300;
  const password = process.env.ADMIN_PASSWORD || '';
  const sessionSecret = process.env.ADMIN_SESSION_SECRET || '';
  const active = password.length >= 16 && sessionSecret.length >= 32;
  if (!active) console.warn('[admin] Disabled: set ADMIN_PASSWORD (16+ characters) and ADMIN_SESSION_SECRET (32+ characters) in Render Environment.');

  function record(req, status, ms, route) {
    if (!active || route === '/healthz' || route.startsWith('/admin')) return;
    const known = ['/', '/index.html', '/api/board', '/api/report'];
    const path = known.includes(route) ? route : route.startsWith('/assets/') ? '/assets/*' : '(other)';
    const at = Date.now(), hour = Math.floor(at / 3600000);
    const bucket = hourly.get(hour) || { requests: 0, errors: 0, blocked: 0 };
    bucket.requests++;
    if (status >= 500) bucket.errors++;
    if ([401,403,429].includes(status)) bucket.blocked++;
    hourly.set(hour, bucket);
    events.unshift({ at, method: req.method, path, status, ms: Math.round(ms) });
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
    return typeof value === 'string' && /^[a-f0-9]{48}$/.test(value) &&
      crypto.timingSafeEqual(Buffer.from(value), Buffer.from(session.csrf));
  }
  function sameOrigin(req) {
    if (req.headers['sec-fetch-site'] === 'cross-site') return false;
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      const expected = process.env.ADMIN_ORIGIN || (process.env.RENDER_EXTERNAL_URL || ((secure ? 'https://' : 'http://') + req.headers.host));
      return new URL(origin).origin === new URL(expected).origin;
    } catch { return false; }
  }
  function cookieClear(res) {
    res.setHeader('Set-Cookie', 'unity_admin=; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=0' + (secure ? '; Secure' : ''));
  }
  function handle(req, res, url) {
    if (!url.pathname.startsWith('/admin')) return false;
    if (!active) { 
      if (url.pathname === '/admin' && req.method === 'GET') {
        res.writeHead(503, {'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
        res.end('Admin panel is installed but disabled. The owner must configure ADMIN_PASSWORD and ADMIN_SESSION_SECRET in Render.');
      } else json(res, 503, { ok: false, error: 'Admin not configured' });
      return true;
    }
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
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      });
      res.end(html); return true;
    }
    const client = String(req.socket.remoteAddress || 'unknown');
    // Do not trust arbitrary forwarded addresses for administrator authentication.
    const ipKey = crypto.createHmac('sha256', sessionSecret).update(client).digest('hex');
    if (p === '/admin/api/login' && req.method === 'POST') {
      if (!sameOrigin(req)) { audit('cross-origin login rejected'); deny(res); return true; }
      if (!/^application\/json(?:;|$)/i.test(String(req.headers['content-type'] || ''))) { req.resume(); json(res, 415, {ok:false,error:'Expected JSON'}); return true; }
      const a = attempts.get(ipKey) || { count: 0, after: Date.now() + 15 * 60 * 1000 };
      if (a.after < Date.now()) { a.count = 0; a.after = Date.now() + 15 * 60 * 1000; }
      if (a.count >= 8) { audit('login rate limited'); req.resume(); json(res, 429, { ok: false, error: 'Too many attempts' }); return true; }
      if (attempts.size >= 10000 && !attempts.has(ipKey)) { req.resume(); json(res,429,{ok:false,error:'Try again later'}); return true; }
      a.count++;
      attempts.set(ipKey, a);
      let size = 0, tooBig = false;
      const chunks = [];
      req.on('error', () => {});
      req.on('data', chunk => {
        if (tooBig) return;
        size += chunk.length;
        if (size > 1024) { tooBig = true; json(res,413,{ok:false,error:'Body too large'}); req.resume(); return; }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return;
        let supplied = '';
        try { supplied = JSON.parse(Buffer.concat(chunks).toString('utf8')).password; } catch {}
        supplied = typeof supplied === 'string' ? supplied : '';
        const candidate = crypto.createHash('sha256').update(supplied).digest();
        const expected = crypto.createHash('sha256').update(password).digest();
        if (!crypto.timingSafeEqual(candidate, expected)) {
          audit('failed admin login'); json(res, 401, { ok: false, error: 'Invalid credentials' }); return;
        }
        attempts.delete(ipKey);
        const token = crypto.randomBytes(32).toString('hex');
        const csrfToken = crypto.randomBytes(24).toString('hex');
        sessions.set(tokenHash(token), { exp: Date.now() + 8 * 60 * 60 * 1000, csrf: csrfToken });
        if (sessions.size > maxSessions) sessions.delete(sessions.keys().next().value);
        audit('successful admin login');
        json(res, 200, { ok: true, csrf: csrfToken }, { 'Set-Cookie': 'unity_admin=' + token + '; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=28800' + (secure ? '; Secure' : '') });
      });
      return true;
    }
    const user = auth(req);
    if (!user) { deny(res); return true; }
    if (p === '/admin/api/summary' && req.method === 'GET') {
      const hour = Math.floor(Date.now()/3600000);
      const totals = {requests:0,errors:0,blocked:0};
      for (const [h,b] of hourly) {
        if (h < hour - 23) { hourly.delete(h); continue; }
        for (const k of Object.keys(totals)) totals[k] += b[k];
      }
      json(res, 200, {
        ok: true, uptimeSeconds: Math.floor((Date.now() - started) / 1000),
        captured: events.length, requests24h: totals.requests,
        errors24h: totals.errors,
        blocked24h: totals.blocked,
        events: events.slice(0, 300), securityEvents, csrf: user.session.csrf,
        note: 'In-memory statistics only; reset after service restart. Only predefined route groups are recorded. Hourly request counts cover the current and preceding 23 hours. No IP addresses, cookies, or request bodies are recorded.'
      }); return true;
    }
    if (p === '/admin/api/security' && req.method === 'GET') {
      const checks = [
        { id:'secrets', title:'Admin secrets configured', status:active?'pass':'fail', detail:'Password and session secret are configured.' },
        { id:'https', title:'Production HTTPS cookie', status:(process.env.NODE_ENV==='production'||process.env.RENDER)?'pass':'review', detail:'Secure cookies are enabled only in production.' },
        { id:'proxy', title:'Reverse proxy configuration', status:process.env.TRUST_PROXY==='1'?'review':'pass', detail:'Verify trusted proxy settings against the deployment.' },
        { id:'retention', title:'Log retention', status:'review', detail:'Only 300 events in memory; no persistent audit history.' },
        { id:'dependencies', title:'Dependency vulnerability audit', status:'unknown', detail:'Run npm audit in CI; this endpoint does not execute scans.' },
        { id:'sql', title:'SQL injection', status:'not_applicable', detail:'The inspected leaderboard uses JSON storage, not SQL.' },
        { id:'headers', title:'Public response headers', status:'review', detail:'Review CSP, HSTS and proxy configuration in production.' }
      ];
      json(res,200,{ok:true,checks,note:'Configuration checks only; not a penetration test or complete vulnerability scan.'});return true;
    }
    if (p === '/admin/api/logout' && req.method === 'POST') {
      if (!sameOrigin(req) || !csrf(req, user.session)) { deny(res); return true; }
      sessions.delete(user.key);
      audit('admin logout');
      cookieClear(res);
      json(res, 200, { ok: true }); return true;
    }
    json(res, 404, { ok: false, error: 'Not Found' }); return true;
  }
  setInterval(() => {
    const now = Date.now();
    for (const h of hourly.keys()) if (h < Math.floor(now/3600000)-23) hourly.delete(h);
    for (const [k,v] of sessions) if (v.exp < now) sessions.delete(k);
    for (const [k,v] of attempts) if (v.after < now) attempts.delete(k);
  }, 60000).unref();
  return { handle, record };
}
module.exports = setupAdmin;
