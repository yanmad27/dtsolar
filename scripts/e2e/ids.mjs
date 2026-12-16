// records the ids of the org-1 journey entities in /tmp/e2ef/ids.json (run after j3, j5, k1, j7)
import {tok,call,setIds,ids} from './lib.mjs';
const t=await tok(1); const o={};
const first=async(p)=>{const r=await call(t,'GET',p); const a=r.body?.items??r.body; return Array.isArray(a)&&a[0]?String(a[0].id):undefined;};
for(const [k,p] of [['site','/sites?pageSize=50'],['alert','/alerts?pageSize=100'],['ticket','/tickets?pageSize=50'],['tech','/technicians']]){ const v=await first(p); if(v) o[k]=v; }
setIds(o); console.log(JSON.stringify(ids()));
