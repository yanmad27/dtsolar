import {app,shot,BASE,tok,call,ids} from './lib.mjs';
const {b,p,logs}=await app(1); const t=await tok(1);
await p.goto(BASE+'/maintenance'); await p.waitForTimeout(3000);
await p.getByRole('button',{name:/Thao tác phiếu/}).click(); await p.waitForTimeout(300); await p.getByRole('menuitem',{name:'Đổi người phụ trách'}).click(); await p.waitForTimeout(500);
await p.selectOption('#assign-tech',{label:'Lê Kỹ Thuật'}); await p.getByRole('button',{name:'Lưu'}).click(); await p.waitForTimeout(2000);
await p.reload(); await p.waitForTimeout(3000); await shot(p,'new-org-20-assigned-after-reload');
const tl=async()=>{const r=await call(t,'GET','/tickets?pageSize=50'); return r.body.items.map(x=>`${x.id}:${x.code}:${x.status}:${x.assignee?.fullName??null}`);};
const al=async()=>{const r=await call(t,'GET','/alerts?pageSize=100'); return r.body.items.map(x=>x.id);};
const alertId=(await al())[0];
const rows=[]; const snap=async(l)=>rows.push({step:l,alerts:await al(),tickets:await tl()});
await snap('baseline (assigned ticket)');
// UI: alerts page create ticket again
await p.goto(BASE+'/alerts-analysis'); await p.waitForTimeout(3000); await p.getByRole('button',{name:'Tạo phiếu bảo trì'}).click(); await p.waitForTimeout(3000); console.log('ui repeat url',p.url()); await shot(p,'new-org-21-ticket-repeat-from-alert-ui'); await snap('after UI repeat click on alert');
// API repeats
for(const i of [1,2]){ const r=await call(t,'POST','/tickets',{alertId}); rows.push({step:`API POST /tickets {alertId} #${i}`,status:r.status,ticketId:r.body?.id}); }
await snap('after 2 API repeats');
// concurrent
const rs=await Promise.all([1,2,3,4,5].map(()=>call(t,'POST','/tickets',{alertId}))); rows.push({step:'5 concurrent POST',statuses:rs.map(r=>r.status+':'+r.body?.id)}); await snap('after 5 concurrent');
// repeat detection (3 more) counts
for(let i=0;i<3;i++){ const r=await call(t,'POST',`/sites/${ids().site}/detect`); rows.push({step:'detect #'+(i+1),status:r.status,created:r.body.created?.length,updated:r.body.updated?.length,unchanged:r.body.unchanged?.length,cooldown:r.body.cooldown}); }
await snap('after 3 API detects');
const rs2=await Promise.all([1,2,3].map(()=>call(t,'POST',`/sites/${ids().site}/detect`))); rows.push({step:'3 concurrent detect',res:rs2.map(r=>r.status)}); await snap('after concurrent detects');
console.log(JSON.stringify(rows,null,1)); 
const fs=await import('fs'); fs.writeFileSync('/tmp/e2ef/dups.json',JSON.stringify(rows,null,1));
console.log(JSON.stringify(logs)); await b.close();
