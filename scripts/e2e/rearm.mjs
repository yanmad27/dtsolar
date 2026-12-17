// note: the first select on /settings is now the integration-site select; re-arm targets #demo-site
import {open,login,shot,BASE,API,call} from './lib.mjs';
const {b,p,logs}=await open(); await login(p,'DTSOLAR','admin@dtsolar.vn','E2E_DTSOLAR_PASSWORD_PLACEHOLDER');
const t=(await (await fetch(API+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationCode:'DTSOLAR',email:'admin@dtsolar.vn',password:'E2E_DTSOLAR_PASSWORD_PLACEHOLDER'})})).json()).accessToken;
const snap=async()=>{const a=await call(t,'GET','/alerts?pageSize=100'); return {total:a.body.total,la1:a.body.items.filter(x=>x.siteName==='NM ĐMT Long An 1').map(x=>x.id+':'+x.status+':'+(x.fixtureKey||'-')+':'+x.dropPercent)};};
console.log('before',JSON.stringify(await snap()));
await p.goto(BASE+'/settings'); await p.waitForTimeout(2500);
console.log(JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('main select,main button')].map(e=>e.tagName+'|'+e.id+'|'+e.innerText.slice(0,40)))));
const sel=p.locator('#demo-site'); const v=await p.evaluate(()=>{const o=[...document.querySelectorAll('#demo-site option')].filter(x=>/NM ĐMT Long An 1$/.test(x.textContent.trim())); return o.map(x=>x.value+'|'+x.textContent.trim());}); console.log('opts',v); await sel.selectOption(v[0].split('|')[0]); await p.getByRole('button',{name:/Chạy mô phỏng sụt giảm/}).click(); await p.waitForTimeout(4000); await shot(p,'rearm-dtsolar-settings');
console.log((await p.locator('main').innerText()).slice(0,500));
console.log('after',JSON.stringify(await snap()));
await p.goto(BASE+'/sites/1/monitoring'); await p.waitForTimeout(3000);
console.log(JSON.stringify(logs)); await b.close();
