import {app,shot,BASE,tok,call} from './lib.mjs';
const {b,p}=await app(1); const t=await tok(1);
await p.goto(BASE+'/maintenance'); await p.waitForTimeout(3000);
await p.getByRole('button',{name:'Tạo phiếu bảo trì'}).first().click(); await p.waitForTimeout(500);
await p.getByRole('button',{name:'Thêm kỹ thuật viên'}).click(); await p.waitForTimeout(500);
await p.fill('#tech-name','Lê Kỹ Thuật'); await p.fill('#tech-email','kythuat1@e2e.vn');
await p.getByRole('button',{name:'Tạo kỹ thuật viên'}).click(); await p.waitForTimeout(2000);
// black-box the one-time temporary password before the screenshot is committed
await p.evaluate(()=>{ for(const e of document.querySelectorAll('[role=dialog] *')){ if(!e.children.length && /^[A-Za-z0-9]{12}$/.test((e.textContent||'').trim())){ e.style.background='#000'; e.style.color='#000'; } } });
await shot(p,'new-org-18-technician-created');
console.log((await p.evaluate(()=>[...document.querySelectorAll('[role=dialog]')].map(d=>d.innerText.slice(0,400)))).join('\n---\n'));
console.log('techs',JSON.stringify((await call(t,'GET','/technicians')).body));
await b.close();
