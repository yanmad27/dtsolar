import fs from 'fs';
import { chromium } from 'playwright';
export const BASE='http://localhost:4602';
export async function open(){ const b=await chromium.launch(); const ctx=await b.newContext({viewport:{width:1440,height:900},locale:'vi-VN'}); const p=await ctx.newPage(); const logs=[]; p.on('console',m=>{ if(['error','warning'].includes(m.type())) logs.push({t:m.type(),text:m.text().slice(0,300),url:p.url()}); }); p.on('pageerror',e=>logs.push({t:'pageerror',text:String(e).slice(0,300),url:p.url()})); return {b,ctx,p,logs}; }
export const OUT=(process.env.E2E_OUT||'/tmp/e2ef/out')+'/';
export async function shot(p,name,full=false){ await p.screenshot({path:OUT+name+'.png',fullPage:full}); }
export async function dump(p){ return p.evaluate(()=>{const q=s=>[...document.querySelectorAll(s)].map(e=>(e.innerText||e.placeholder||e.name||'').trim().slice(0,60)); return {inputs:[...document.querySelectorAll('input,select,textarea')].map(e=>`${e.tagName}[${e.name||e.id}|${e.type}|${e.placeholder||''}]`), buttons:q('button,a[href]'), h:q('h1,h2,h3')};}); }
// The session no longer survives a storageState round-trip (refresh state is not in cookies/localStorage), so resume() logs in through the UI instead.
export async function resume(){ return app(1); }

export async function login(p,org,email,pw){ await p.goto(BASE+'/login'); await p.waitForTimeout(800); const i=p.locator('input'); const n=await i.count(); if(n>=3){ await i.nth(0).fill(org); await i.nth(1).fill(email); await i.nth(2).fill(pw);} await p.getByRole('button',{name:'Đăng nhập'}).last().click(); await p.waitForURL(/dashboard/,{timeout:20000}); await p.waitForTimeout(1200); await skipTour(p); }
// first-run product tour ("Bỏ qua") overlays the page and blocks clicks; dismiss it when present
export async function skipTour(p){ const b=p.getByRole('button',{name:'Bỏ qua'}); if(await b.count()){ await b.first().click().catch(()=>{}); await p.waitForTimeout(400); } }
export async function app(n=1){ const o=JSON.parse(fs.readFileSync(`/tmp/e2ef/org${n}.json`)); const r=await open(); await login(r.p,o.code,o.email,o.pw); return r; }
export const API='http://localhost:4601/api/v1';
export async function tok(n=1){ const o=JSON.parse(fs.readFileSync(`/tmp/e2ef/org${n}.json`)); const r=await fetch(API+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationCode:o.code,email:o.email,password:o.pw})}); const j=await r.json(); return j.accessToken||j.access_token||j; }
export async function call(t,method,path,body){ const r=await fetch(API+path,{method,headers:{authorization:'Bearer '+t,'content-type':'application/json'},body:body?JSON.stringify(body):undefined}); let j; try{j=await r.json()}catch{j=null} return {status:r.status,body:j}; }

// ids created during the journey (site/alert/ticket/technician), shared between scripts
const IDF='/tmp/e2ef/ids.json';
export function ids(){ try{ return JSON.parse(fs.readFileSync(IDF)); }catch{ return {}; } }
export function setIds(o){ fs.writeFileSync(IDF,JSON.stringify({...ids(),...o})); }
