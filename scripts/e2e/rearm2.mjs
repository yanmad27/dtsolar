import {open,login,shot,BASE,API,call} from './lib.mjs';
const {b,p,logs}=await open(); await login(p,'DTSOLAR','admin@dtsolar.vn','E2E_PASSWORD_PLACEHOLDER');
await p.goto(BASE+'/settings'); await p.waitForTimeout(2500);
const o=await p.evaluate(()=>[...document.querySelectorAll('#demo-site option')].map(x=>x.value+'|'+x.textContent.trim()));
console.log('options',o.length,'has site1:',o.filter(x=>x.startsWith('1|')),'last',o.at(-1));
const t=(await (await fetch(API+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationCode:'DTSOLAR',email:'admin@dtsolar.vn',password:'E2E_PASSWORD_PLACEHOLDER'})})).json()).accessToken;
console.log(JSON.stringify(logs)); await b.close();
