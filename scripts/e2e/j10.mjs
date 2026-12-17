import {app,shot,BASE,tok,call,ids} from './lib.mjs';
const ID=ids();
const {b,p,logs}=await app(1); const t=await tok(1);
await p.goto(BASE+`/maintenance?ticket=${ID.ticket}`); await p.waitForTimeout(3000);
const step=async(label,n,file)=>{ await p.getByRole('button',{name:'Cập nhật trạng thái'}).first().click(); await p.waitForTimeout(400);
 const items=await p.evaluate(()=>[...document.querySelectorAll('[role=menuitem]')].map(a=>a.innerText)); console.log('menu',JSON.stringify(items));
 await p.getByRole('menuitem',{name:label}).click(); await p.waitForTimeout(1500);
 
 await p.reload(); await p.waitForTimeout(3000); await shot(p,file); const r=await call(t,'GET',`/tickets/${ID.ticket}`); console.log(label,'->',r.body.status, 'alert status', (await call(t,'GET',`/alerts/${ID.alert}`)).body.status); };
await step('Đang xử lý',1,'new-org-22-status-dang-xu-ly');
await step('Chờ',2,'new-org-23-status-cho-xac-nhan');
await step('Hoàn thành',3,'new-org-24-status-hoan-thanh');
const ev=(await call(t,'GET',`/tickets/${ID.ticket}`)).body.events.map(e=>e.type+':'+e.fromStatus+'>'+e.toStatus); console.log(JSON.stringify(ev));
// post-completion repeat create from resolved alert
const r=await call(t,'POST','/tickets',{alertId:ID.alert}); console.log('create after resolved',r.status,JSON.stringify(r.body).slice(0,200));
console.log('tickets after',JSON.stringify((await call(t,'GET','/tickets?pageSize=50')).body.items.map(x=>x.code+':'+x.status)));
await p.goto(BASE+'/dashboard'); await p.waitForTimeout(3000); await shot(p,'new-org-25-dashboard-final');
console.log(JSON.stringify(logs)); await b.close();
