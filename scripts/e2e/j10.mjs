import {app,shot,BASE,tok,call} from './lib.mjs';
const {b,p,logs}=await app(1); const t=await tok(1);
await p.goto(BASE+'/maintenance?ticket=95'); await p.waitForTimeout(3000);
const step=async(label,n,file)=>{ await p.getByRole('button',{name:'Cập nhật trạng thái'}).first().click(); await p.waitForTimeout(400);
 const items=await p.evaluate(()=>[...document.querySelectorAll('[role=menuitem]')].map(a=>a.innerText)); console.log('menu',JSON.stringify(items));
 await p.getByRole('menuitem',{name:label}).click(); await p.waitForTimeout(1500);
 const dlg=await p.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].map(d=>d.innerText.slice(0,150))); 
 await p.reload(); await p.waitForTimeout(3000); await shot(p,file); const r=await call(t,'GET','/tickets/95'); console.log(label,'->',r.body.status, 'alert status', (await call(t,'GET','/alerts/13')).body.status); };
await step('Đang xử lý',1,'new-org-22-status-dang-xu-ly');
await step('Chờ',2,'new-org-23-status-cho-xac-nhan');
await step('Hoàn thành',3,'new-org-24-status-hoan-thanh');
const ev=(await call(t,'GET','/tickets/95')).body.events.map(e=>e.type+':'+e.fromStatus+'>'+e.toStatus); console.log(JSON.stringify(ev));
// post-completion repeat create from resolved alert
const r=await call(t,'POST','/tickets',{alertId:'13'}); console.log('create after resolved',r.status,JSON.stringify(r.body).slice(0,200));
console.log('tickets after',JSON.stringify((await call(t,'GET','/tickets?pageSize=50')).body.items.map(x=>x.code+':'+x.status)));
await p.goto(BASE+'/dashboard'); await p.waitForTimeout(3000); await shot(p,'new-org-25-dashboard-final');
console.log(JSON.stringify(logs)); await b.close();
