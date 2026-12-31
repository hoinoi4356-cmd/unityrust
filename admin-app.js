'use strict';
let csrf = '';
const el = id => document.getElementById(id);
function state(inside) { el('login').hidden=inside; el('dashboard').hidden=!inside; el('logout').hidden=!inside; }
async function refresh() {
  const res = await fetch('/admin/api/summary',{cache:'no-store'});
  if (!res.ok) { state(false); return; }
  const d=await res.json(); csrf=d.csrf; state(true);
  el('requests').textContent=d.requests24h;
  el('errors').textContent=d.errors24h;
  el('blocked').textContent=d.blocked24h;
  el('uptime').textContent=Math.floor(d.uptimeSeconds/60)+' хв';
  const securityRes=await fetch('/admin/api/security',{cache:'no-store'});
  if(securityRes.ok){const security=await securityRes.json();const target=el('security');target.replaceChildren();for(const check of security.checks){const line=document.createElement('p');line.textContent=check.status.toUpperCase()+' — '+check.title+': '+check.detail;target.appendChild(line);}}
  const audit=el('authEvents');audit.replaceChildren();
  for (const entry of d.securityEvents || []) {
    const line=document.createElement('p');line.textContent=new Date(entry.at).toLocaleString()+' — '+entry.type;audit.appendChild(line);
  }
  const tbody=el('events'); tbody.replaceChildren();
  for(const entry of d.events) {
    const tr=document.createElement('tr');
    for(const text of [new Date(entry.at).toLocaleTimeString(),entry.method,entry.path,entry.status,entry.ms]) {
      const td=document.createElement('td');td.textContent=String(text);tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
}
el('loginForm').addEventListener('submit',async e=>{
  e.preventDefault(); el('error').textContent='';
  try {
    const res=await fetch('/admin/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:el('password').value})});
    if(!res.ok){el('error').textContent='Невірний пароль або забагато спроб';return;}
    el('password').value=''; await refresh();
  } catch {el('error').textContent='Помилка мережі';}
});
el('logout').addEventListener('click',async ()=>{
  try {
    const response=await fetch('/admin/api/logout',{method:'POST',headers:{'X-CSRF-Token':csrf}});
    if(response.ok || response.status===401){csrf='';state(false);}
  } catch { /* Retain login state on connection failure. */ }
});
refresh().catch(()=>state(false));
setInterval(()=>{if(!el('dashboard').hidden)refresh().catch(()=>{});},5000);
