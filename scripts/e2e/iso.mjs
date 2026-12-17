import {call,API,tok,ids} from './lib.mjs';
const ID=ids();
import fs from 'fs';
const code='E2EB'+Date.now().toString(36).toUpperCase().slice(-5);
const o={code,email:'owner2@e2e.vn',pw:'E2E_PASSWORD_PLACEHOLDER'}; fs.writeFileSync('/tmp/e2ef/org2.json',JSON.stringify(o));
const s=await fetch(API+'/auth/signup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationName:'Công ty E2E Hai',organizationCode:code,fullName:'Phạm Chủ Hai',email:o.email,password:o.pw})}); console.log('signup2',s.status);
const t1=await tok(1), t2=await tok(2);
const c1=(await call(t1,'GET','/customers')).body.items[0].id; const dev=(await call(t1,'GET',`/sites/${ID.site}`)).body; console.log('org1 customer',c1,'site devices',JSON.stringify((dev.devices||[]).map(d=>d.id)));
const devId=(dev.devices||[])[0]?.id;
// org2 controls
const c2=(await call(t2,'POST','/customers',{name:'KH Org2'})); const s2=await call(t2,'POST','/sites',{customerId:c2.body.id,name:'Site Org2',capacityKwp:100,connectorVendor:'huawei_fusionsolar'});
console.log('control customer',c2.status,'site',s2.status);
const rows=[]; const R=async(ent,kind,m,path,body)=>{const r=await call(t2,m,path,body); rows.push({ent,kind,req:`${m} ${path}${body?' '+JSON.stringify(body):''}`,expected:404,actual:r.status,msg:(r.body?.message||'').toString().slice(0,60)});};
await R('customer','read','GET','/customers/'+c1);
await R('customer','read','PATCH','/customers/'+c1,{name:'x'});
await R('customer','reference','POST','/sites',{customerId:c1,name:'Cross',capacityKwp:50,connectorVendor:'huawei_fusionsolar'});
await R('site','read','GET',`/sites/${ID.site}`);
await R('site','read','GET',`/sites/${ID.site}/monitoring?range=day`);
await R('site','reference','POST',`/sites/${ID.site}/detect`);
await R('site','reference','POST',`/sites/${ID.site}/telemetry/simulate`);
await R('site','reference','POST','/tickets',{siteId:ID.site,title:'cross site'});
await R('site','read','GET',`/sites/${ID.site}/monitoring/summary`);
await R('alert','read','GET',`/alerts/${ID.alert}`);
await R('alert','read','GET',`/alerts/${ID.alert}/analyses`);
await R('alert','reference','POST',`/alerts/${ID.alert}/analysis`);
await R('alert','reference','POST','/tickets',{alertId:ID.alert});
await R('ticket','read','GET',`/tickets/${ID.ticket}`);
await R('ticket','reference','POST',`/tickets/${ID.ticket}/status`,{status:'dang_xu_ly'});
await R('ticket','reference','PATCH',`/tickets/${ID.ticket}`,{notes:'x'});
await R('ticket','read','GET',`/files?entityType=ticket&entityId=${ID.ticket}`);
await R('technician','read','GET',`/technicians/${ID.tech}`);
await R('technician','read','GET',`/users/${ID.tech}`);
await R('technician','reference','POST','/tickets',{siteId:s2.body.id,title:'cross assignee',assigneeId:ID.tech});
if(devId) await R('device','read','GET','/devices/'+devId);
// list leakage
const lists={}; for(const p of ['/customers','/sites','/alerts','/tickets','/technicians']){ const r=await call(t2,'GET',p); lists[p]=(r.body.items||r.body).map(x=>x.id+':'+(x.name||x.code||x.fullName||'')); }
console.log(JSON.stringify(rows,null,1)); console.log(JSON.stringify(lists));
fs.writeFileSync('/tmp/e2ef/iso.json',JSON.stringify({rows,lists,c1,devId},null,1));
// verify org1 intact
console.log('org1 ticket still',(await call(t1,'GET',`/tickets/${ID.ticket}`)).body.status,'alerts',(await call(t1,'GET','/alerts')).body.total,'tickets',(await call(t1,'GET','/tickets')).body.total);
