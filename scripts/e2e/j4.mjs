import {app,shot,BASE,ids} from './lib.mjs';
const {b,p,logs}=await app(1); await p.goto(BASE+`/sites/${ids().site}/monitoring`); await p.waitForTimeout(3000);
await p.reload(); await p.waitForTimeout(3000); await shot(p,'new-org-07-monitoring-day-today-after-reload');
await p.getByRole('button',{name:'Ngày trước'}).click(); await p.waitForTimeout(2500); await shot(p,'new-org-08-monitoring-day-yesterday');
console.log((await p.locator('main').innerText()).slice(0,350));
await p.getByText('Tháng',{exact:true}).first().click(); await p.waitForTimeout(1500); await p.reload(); await p.waitForTimeout(3000); await shot(p,'new-org-09-monitoring-month-after-reload'); console.log('month after reload url',p.url(), (await p.locator('main').innerText()).slice(0,120).replace(/\n/g,' '));
await p.getByText('Năm',{exact:true}).first().click(); await p.waitForTimeout(1500); await p.reload(); await p.waitForTimeout(3000); await shot(p,'new-org-10-monitoring-year-after-reload'); console.log('year after reload url',p.url(), (await p.locator('main').innerText()).slice(0,120).replace(/\n/g,' '));
console.log(JSON.stringify(logs)); await b.close();
