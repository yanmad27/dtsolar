// note: the simulate button now lives on the simulated site's /projects/[id] page (Cài đặt only keeps the org-wide demo reset)
import {open,login,shot,BASE,API,call} from './lib.mjs';
const {b,p,logs}=await open(); await login(p,'DTSOLAR','admin@dtsolar.vn','E2E_DTSOLAR_PASSWORD_PLACEHOLDER');
const t=(await (await fetch(API+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationCode:'DTSOLAR',email:'admin@dtsolar.vn',password:'E2E_DTSOLAR_PASSWORD_PLACEHOLDER'})})).json()).accessToken;
const snap=async()=>{const a=await call(t,'GET','/alerts?pageSize=100'); return {total:a.body.total,la1:a.body.items.filter(x=>x.siteName==='NM ĐMT Long An 1').map(x=>x.id+':'+x.status+':'+(x.fixtureKey||'-')+':'+x.dropPercent)};};
console.log('before',JSON.stringify(await snap()));
const sites=await call(t,'GET','/sites?pageSize=200'); const la1=sites.body.items.find(x=>x.name==='NM ĐMT Long An 1'); console.log('site',la1?.id);
await p.goto(BASE+'/projects/'+la1.id); await p.waitForTimeout(3000); await p.getByRole('button',{name:/Chạy mô phỏng sụt giảm/}).click(); await p.waitForTimeout(4000); await shot(p,'rearm-dtsolar-project');
console.log((await p.locator('main').innerText()).slice(0,500));
console.log('after',JSON.stringify(await snap()));
await p.goto(BASE+'/sites/1/monitoring'); await p.waitForTimeout(3000);
console.log(JSON.stringify(logs)); await b.close();
