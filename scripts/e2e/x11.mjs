import {app,shot,BASE,tok,call,ids} from './lib.mjs';
const ID=ids();
const {b,p}=await app(1); const t=await tok(1);
await p.goto(BASE+`/maintenance?ticket=${ID.ticket}`); await p.waitForTimeout(3000); await shot(p,'new-org-16-ticket-created');
await p.reload(); await p.waitForTimeout(3000); await shot(p,'new-org-17-ticket-after-reload');
console.log(await p.evaluate(()=>[...document.querySelectorAll('[role=dialog],aside')].map(d=>d.innerText.slice(0,1500))));
console.log(JSON.stringify(await p.evaluate(()=>[...document.querySelectorAll('[role=dialog] *,aside *')].filter(e=>['BUTTON','SELECT','INPUT','TEXTAREA'].includes(e.tagName)).map(e=>`${e.tagName}|${e.id}|${(e.getAttribute('aria-label')||'')}|${(e.innerText||'').slice(0,30)}`))));
const tk=await call(t,'GET','/tickets?pageSize=50'); console.log(JSON.stringify(tk.body.items.map(x=>x.id+':'+x.code+':'+x.status+':'+x.assignee)));
await b.close();
