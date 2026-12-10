import {app,shot,BASE,tok,call} from './lib.mjs';
const {b,p,logs}=await app(1); const t=await tok(1);
await p.goto(BASE+'/alerts-analysis'); await p.waitForTimeout(3000);
await p.getByRole('button',{name:'Tạo phiếu bảo trì'}).click(); await p.waitForTimeout(3000);
console.log('url',p.url());
const tk=await call(t,'GET','/tickets?pageSize=50'); console.log(JSON.stringify(tk.body.items.map(x=>x.id+':'+x.code+':'+x.status+':'+JSON.stringify(x.assignee))));
console.log(JSON.stringify(logs)); await b.close();
