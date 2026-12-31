'use strict';
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');

async function availablePort() {
  const s = net.createServer();
  s.listen(0, '127.0.0.1');
  await once(s,'listening');
  const port = s.address().port;
  await new Promise(resolve => s.close(resolve));
  return port;
}

async function run(enabled, check) {
  const port=await availablePort();
  const password=randomBytes(24).toString('hex');
  const env={...process.env,PORT:String(port),HOST:'127.0.0.1',NODE_ENV:'development',RENDER:'',RENDER_EXTERNAL_URL:'',ADMIN_ORIGIN:'',ADMIN_PASSWORD:enabled?password:'',ADMIN_SESSION_SECRET:enabled?randomBytes(32).toString('hex'):''};
  const child=spawn(process.execPath,['server.js'],{env,stdio:['ignore','pipe','pipe']});
  let stderr=''; child.stderr.on('data',c=>stderr+=c);
  const base='http://127.0.0.1:'+port;
  try {
    let ready=false;
    for(let i=0;i<80;i++){
      try {ready=(await fetch(base+'/healthz')).ok;}catch{}
      if(ready)break;
      await new Promise(r=>setTimeout(r,50));
    }
    assert.ok(ready,stderr);
    const request=(path,options={})=>fetch(base+path,options);
    await check(request,password,base);
  } finally {child.kill(); await once(child,'exit');}
}
(async()=>{
  await run(false,async req=>{
    assert.equal((await req('/admin')).status,503);
    assert.equal((await req('/admin/api/summary')).status,503);
    assert.equal((await req('/healthz')).status,200);
  });
  await run(true,async (req,password,base)=>{
    assert.equal((await req('/admin')).status,200);
    assert.equal((await req('/admin/app.js')).status,200);
    assert.equal((await req('/admin/api/summary')).status,401);
    assert.equal((await req('/admin/api/security')).status,401);
    const login=(password,origin=base)=>req('/admin/api/login',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({password})});
    assert.equal((await login(password,'https://example.invalid')).status,401);
    assert.equal((await login('test-wrong-password')).status,401);
    const result=await login(password);
    assert.equal(result.status,200);
    const cookie=result.headers.get('set-cookie').split(';')[0];
    assert.match(result.headers.get('set-cookie'),/HttpOnly/);
    const {csrf}=await result.json();
    const headers={Cookie:cookie};
    assert.equal((await req('/api/board?day=1&private=example')).status,200);
    assert.equal((await req('/unknown-private-path')).status,404);
    const summary=await (await req('/admin/api/summary',{headers})).json();
    assert.equal(summary.requests24h,2);
    assert.ok(summary.events.some(e=>e.path==='/api/board'));
    assert.ok(!JSON.stringify(summary.events).includes('private'));
    assert.ok(summary.securityEvents.some(e=>e.type==='failed admin login'));
    assert.ok((await (await req('/admin/api/security',{headers})).json()).checks.length>0);
    assert.equal((await req('/admin/api/logout',{method:'POST',headers})).status,401);
    assert.equal((await req('/admin/api/logout',{method:'POST',headers:{...headers,'X-CSRF-Token':csrf}})).status,200);
    assert.equal((await req('/admin/api/summary',{headers})).status,401);
    for(let i=0;i<8;i++)assert.equal((await login('test-wrong-password')).status,401);
    assert.equal((await login(password)).status,429);
  });
  console.log('Admin integration checks passed');
})().catch(err=>{console.error(err);process.exitCode=1;});
