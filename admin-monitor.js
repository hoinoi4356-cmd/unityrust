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
  function servePreview(res) {
    const nonce=crypto.randomBytes(18).toString('base64');
    const html="\n<!doctype html><html lang=\"uk\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Unity Rust • Admin Preview</title>\n<style>\n*{box-sizing:border-box}body{margin:0;background:#0b0e13;color:#e3e7ed;font:14px system-ui,Arial,sans-serif}a{color:#8edca1}button,select{font:inherit}header{height:68px;border-bottom:1px solid #252b35;display:flex;align-items:center;justify-content:space-between;padding:0 28px;background:#11161e}header strong{letter-spacing:.13em;color:#eaf1f7}header strong span{color:#8edca1}header a{text-decoration:none}main{max-width:1280px;margin:auto;padding:28px 20px;display:grid;gap:18px}h1{font-size:30px;margin:0}h2{font-size:17px;margin:0}p{margin:0;color:#9daaba;line-height:1.55}.notice{border:1px solid #71582e;background:#292215;padding:13px 15px;border-radius:8px;color:#ffdb91;line-height:1.45}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.card,.panel{background:#121821;border:1px solid #29313e;border-radius:10px;padding:18px}.card strong{display:block;font-size:32px;margin:8px 0 2px;font-variant-numeric:tabular-nums}.card small{color:#92a0b0}.green{color:#8edca1}.red{color:#ff9797}.amber{color:#ffcd83}.panel-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:15px}.panel-head select,.panel-head button{border:1px solid #394658;color:#dfe6ef;background:#1a2532;padding:8px 10px;border-radius:6px;cursor:pointer}.cols{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:14px}.scroll{overflow:auto;max-height:350px}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:11px 8px;border-bottom:1px solid #28313c;font-size:13px}th{color:#91a1b3;font-size:12px}.status{border-radius:4px;padding:3px 6px;background:#263743;font-weight:bold}.check{padding:12px 0;border-bottom:1px solid #28313c;display:flex;justify-content:space-between;gap:10px}.check:last-child{border:0}.check p{font-size:12px;margin-top:3px}.chart{display:flex;align-items:end;gap:5px;height:95px;margin:15px 0 4px}.chart span{flex:1;background:#88d99c;border-radius:3px 3px 0 0;opacity:.75}.foot{display:flex;justify-content:space-between;color:#91a1b3;font-size:12px}@media(max-width:770px){.grid{grid-template-columns:repeat(2,1fr)}.cols{grid-template-columns:1fr}header{padding:0 15px}} \n</style></head><body>\n<header><strong>UNITY <span>RUST</span> / ADMIN</strong><a href=\"/admin\">Захищений вхід</a></header>\n<main><div><h1>Панель адміністратора</h1><p>Моніторинг · Security Center · HTTP-журнал</p></div>\n<div class=\"notice\"><b>Демонстраційний режим — без пароля.</b> Усі показники та записи нижче вигадані. Реальні логи, IP-адреси, облікові дані та налаштування сервера недоступні в цьому режимі.</div>\n<div class=\"grid\"><div class=\"card\"><small>Запити за 24 години</small><strong id=\"requests\">1 482</strong><small>Тестові HTTP-запити</small></div><div class=\"card\"><small>Успішні відповіді</small><strong class=\"green\" id=\"success\">1 472</strong><small>HTTP 2xx</small></div><div class=\"card\"><small>Відхилені запити</small><strong class=\"amber\" id=\"blocked\">8</strong><small>HTTP 401 / 403 / 429</small></div><div class=\"card\"><small>Помилки сервера</small><strong class=\"red\" id=\"errors\">2</strong><small>HTTP 5xx</small></div></div>\n<section class=\"panel\"><div class=\"panel-head\"><h2>Активність за день</h2><button id=\"pause\">Призупинити демо</button></div><div class=\"chart\" id=\"chart\"></div><div class=\"foot\"><span>00:00</span><span>12:00</span><span>23:59</span></div></section>\n<div class=\"cols\"><section class=\"panel\"><div class=\"panel-head\"><h2>Live Logs · Demo</h2><select id=\"filter\" aria-label=\"Фільтр журналу\"><option value=\"all\">Усі запити</option><option value=\"blocked\">Відхилені</option><option value=\"errors\">Помилки</option></select></div><div class=\"scroll\"><table><thead><tr><th>Час</th><th>Метод</th><th>Маршрут</th><th>Статус</th><th>мс</th></tr></thead><tbody id=\"rows\"></tbody></table></div></section>\n<section class=\"panel\"><div class=\"panel-head\"><h2>Security Center · Demo</h2></div><div class=\"check\"><div><b>HTTPS / TLS</b><p>Приклад перевірки налаштувань.</p></div><b class=\"green\">PASS</b></div><div class=\"check\"><div><b>Доступ до адмін API</b><p>Приклад захищеного маршруту.</p></div><b class=\"green\">PASS</b></div><div class=\"check\"><div><b>Ліміти запитів</b><p>Приклад обмеження входів.</p></div><b class=\"green\">PASS</b></div><div class=\"check\"><div><b>Аудит залежностей</b><p>Потребує фактичного аудиту.</p></div><b class=\"amber\">CHECK</b></div><div class=\"check\"><div><b>SQL Injection / XSS</b><p>Приклад категорії ризику; не результат сканування.</p></div><b class=\"amber\">CHECK</b></div><div class=\"check\"><div><b>Збереження журналу</b><p>Приклад тимчасового зберігання.</p></div><b class=\"amber\">CHECK</b></div></section></div></main>\n<script nonce=\"__NONCE__\">'use strict';const rows=[], totals={requests:1482,success:1472,blocked:8,errors:2};let running=true;const entries=[['GET','/',200,21],['GET','/api/board',200,34],['POST','/api/report',200,88],['GET','/assets/*',200,12],['POST','/demo-login',401,35],['GET','/demo-protected',403,16],['GET','/demo-error',503,220],['GET','/demo-limit',429,10]];const $=id=>document.getElementById(id);function add(e,t,update){rows.unshift({time:new Date(t).toLocaleTimeString(),entry:e});if(rows.length>60)rows.pop();if(update){totals.requests++;if(e[2]>=500)totals.errors++;else if(e[2]>=400)totals.blocked++;else totals.success++;}render();}function render(){const filter=$('filter').value;const filtered=rows.filter(r=>filter==='all'||(filter==='blocked'&&r.entry[2]>=400&&r.entry[2]<500)||(filter==='errors'&&r.entry[2]>=500));$('rows').replaceChildren();for(const r of filtered){const tr=document.createElement('tr');for(const x of [r.time,...r.entry]){const td=document.createElement('td');td.textContent=x;tr.append(td);}tr.children[3].className=r.entry[2]>=500?'red':r.entry[2]>=400?'amber':'green';$('rows').append(tr);}for(const k in totals)$(k).textContent=totals[k].toLocaleString('uk-UA');}for(let i=12;i>0;i--)add(entries[i%entries.length],Date.now()-i*5000,false);for(let i=0;i<24;i++){const b=document.createElement('span');b.style.height=(12+((i*37+13)%86))+'%';$('chart').append(b);}$('filter').addEventListener('change',render);$('pause').addEventListener('click',()=>{running=!running;$('pause').textContent=running?'Призупинити демо':'Продовжити демо';});setInterval(()=>{if(running)add(entries[Math.floor(Math.random()*entries.length)],Date.now(),true);},3000);</script></body></html>".replace('__NONCE__', nonce);
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"});
    res.end(html);
  }
  function handle(req, res, url) {
    if (!url.pathname.startsWith('/admin')) return false;
    if (url.pathname === '/admin/preview' && req.method === 'GET') { servePreview(res); return true; }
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
