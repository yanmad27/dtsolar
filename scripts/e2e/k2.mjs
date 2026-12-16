import {app,BASE,tok,call,ids} from './lib.mjs';
const ID=ids();
import fs from 'fs';
const {b,p,logs}=await app(1); const t=await tok(1);
const vers=async()=>{const r=await call(t,'GET',`/alerts/${ID.alert}/analyses`); return {status:r.status,versions:(r.body.items||r.body).map(a=>a.version)};};
const out={before:await vers()};
await p.goto(BASE+'/alerts-analysis'); await p.waitForTimeout(3000);
for(let i=1;i<=2;i++){ await p.getByRole('button',{name:'Thao tác phân tích'}).click(); await p.waitForTimeout(300); await p.getByRole('menuitem',{name:'Phân tích'}).click(); await p.waitForTimeout(3500); out['after UI re-analysis #'+i]=await vers(); }
const rs=await Promise.all([1,2,3].map(()=>call(t,'POST',`/alerts/${ID.alert}/analysis`))); out['3 concurrent POST /alerts/{alert}/analysis']={statuses:rs.map(r=>r.status)}; out.afterConcurrent=await vers();
fs.writeFileSync('/tmp/e2ef/reanalysis.json',JSON.stringify(out,null,1)); console.log(JSON.stringify(out)); console.log(JSON.stringify(logs)); await b.close();
