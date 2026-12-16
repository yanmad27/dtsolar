import {open,login,shot,BASE} from './lib.mjs';
const {b,p,logs}=await open(); await p.setViewportSize({width:1440,height:1500}); await login(p,'DTSOLAR','admin@dtsolar.vn','E2E_DTSOLAR_PASSWORD_PLACEHOLDER');
await p.goto(BASE+'/alerts-analysis'); await p.waitForTimeout(3500);
await p.locator('main tr',{hasText:'Long An 1'}).first().click(); await p.waitForTimeout(1500);
const ev=p.getByText('Xem bằng chứng').first(); if(await ev.count()){ await ev.click(); await p.waitForTimeout(800); }
await p.waitForTimeout(500);
await shot(p,'dtsolar-step-5-analysis-evidence-confidence-plan');
const t=await p.locator('body').innerText(); console.log('plan visible text:',/Khuyến nghị xử lý[\s\S]*Theo dõi sản lượng sau vệ sinh/.test(t));
console.log(JSON.stringify(logs)); await b.close();
