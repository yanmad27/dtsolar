import {app,shot,BASE,tok,call} from './lib.mjs';
const {b,p,logs}=await app(1); const t=await tok(1);
await p.goto(BASE+'/maintenance'); await p.waitForTimeout(3000);
await p.getByRole('button',{name:/Thao tác phiếu/}).click(); await p.waitForTimeout(300); await p.getByRole('menuitem',{name:'Đổi người phụ trách'}).click(); await p.waitForTimeout(700);
console.log(await p.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].map(d=>d.innerText.slice(0,300))));
console.log(JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('[role=dialog] select,[role=dialog] button')].map(e=>e.tagName+'|'+e.id+'|'+e.innerText.slice(0,30)))));
await shot(p,'new-org-19-assign-dialog');
await b.close();
