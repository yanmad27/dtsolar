import {open,login,BASE} from './lib.mjs';
const {b,p,logs}=await open(); await login(p,'DTSOLAR','admin@dtsolar.vn','E2E_DTSOLAR_PASSWORD_PLACEHOLDER');
await p.goto(BASE+'/monitoring'); await p.waitForTimeout(3000);
const inp=await p.evaluate(()=>[...document.querySelectorAll('main input')].map(e=>e.placeholder||e.type));
console.log('inputs',inp);
const s=p.locator('main input[type=search],main input[placeholder*="Tìm"]').first();
if(await s.count()){ await s.fill('Long An 1'); await p.waitForTimeout(1500); console.log((await p.locator('main').innerText()).replace(/\n+/g,' | ').slice(0,500)); }
console.log(JSON.stringify(logs)); await b.close();
