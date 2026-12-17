import {open,login,shot,BASE,API,call} from './lib.mjs'; import fs from 'fs';
// org3 setup via API (data prep only)
const code='E2EC'+Date.now().toString(36).toUpperCase().slice(-5); const o={code,email:'owner3@e2e.vn',pw:'E2E_PASSWORD_PLACEHOLDER'}; fs.writeFileSync('/tmp/e2ef/org3.json',JSON.stringify(o));
const s=await fetch(API+'/auth/signup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationName:'Công ty E2E Ba',organizationCode:code,fullName:'Võ Chủ Ba',email:o.email,password:o.pw})}); const t=(await s.json()).accessToken;
const c=await call(t,'POST','/customers',{name:'KH Ba'}); const st=await call(t,'POST','/sites',{customerId:c.body.id,name:'NM Ba',capacityKwp:150,connectorVendor:'huawei_fusionsolar'}); console.log('org3 site',st.status,JSON.stringify(st.body).slice(0,150));
const ALLOW=/^(DT|ENERGY|Huawei|Growatt|Deye|Sungrow|FusionSolar|ShinePhone|iSolarCloud|Cloud|String|Inverter|INV|MWp|kWp|MWh|kWh|OpenStreetMap|contributors|DTSOLAR|Leaflet|PR|CT|Solar|ABC|TNHH|Next|dd|yyyy|Email|Adapter|SUN2000|KTL|MAX|Kanban|AI|CP|Tây|Ninh)$/i;
const out={};
for(const [label,org,pw,user] of [['dtsolar','DTSOLAR','E2E_DTSOLAR_PASSWORD_PLACEHOLDER','admin@dtsolar.vn'],['neworg',code,o.pw,o.email]]){
 const {b,p}=await open(); await login(p,org,user,pw);
 let routes=['/dashboard','/customers','/projects','/projects/add','/monitoring','/alerts-analysis','/maintenance','/reports','/settings'];
 if(label==='neworg'){ const sid=st.body.id; routes.push('/sites/'+sid+'/monitoring'); } else { const t2=(await (await fetch(API+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({organizationCode:'DTSOLAR',email:'admin@dtsolar.vn',password:'E2E_DTSOLAR_PASSWORD_PLACEHOLDER'})})).json()).accessToken; const al=await call(t2,'GET','/alerts?pageSize=100'); routes.push('/sites/'+al.body.items.find(x=>x.fixtureKey==='alert-la1-output-drop').siteId+'/monitoring'); }
 for(const r of routes){ await p.goto(BASE+r); await p.waitForTimeout(3000); const d=await p.evaluate(()=>({text:document.body.innerText, attrs:[...document.querySelectorAll('[placeholder],[aria-label],[title]')].map(e=>(e.getAttribute('placeholder')||'')+' | '+(e.getAttribute('aria-label')||'')+' | '+(e.getAttribute('title')||'')).join('\n'), lang:document.documentElement.lang, title:document.title}));
  const toks=[...new Set((d.text+"\n"+d.attrs).match(/\p{L}{4,}/gu)||[])].filter(w=>/^[A-Za-z]+$/.test(w)&&!ALLOW.test(w));
  out[label+r]={lang:d.lang,title:d.title,moPhong:(d.text.match(/mô phỏng/gi)||[]).length,duLieuMoPhong:/Dữ liệu mô phỏng/.test(d.text),vendors:['Huawei','Growatt','Deye','Sungrow'].filter(v=>d.text.includes(v)),ascii:toks};
  const f=r.replace(/\//g,'-').replace(/^-/,''); await shot(p,`copy-${label}-${f}`); }
 // tenant dropdown marker
 await p.goto(BASE+'/dashboard'); await p.waitForTimeout(2000); await p.getByRole('button',{name:/DTSOLAR|E2EC/}).first().click().catch(()=>{}); await p.waitForTimeout(600); await shot(p,`copy-${label}-tenant-dropdown`); out[label+'#tenantMenu']={text:await p.evaluate(()=>{ const c=[...document.querySelectorAll('div')].filter(e=>/Đăng xuất/.test(e.innerText||'')&&(e.innerText||'').length<200); return (c.at(-1)?.innerText||'').replace(/\n+/g,' | '); })};
 await b.close(); }
// landing/login/signup
const {b,p}=await open(); for(const r of ['/','/login','/signup']){ await p.goto(BASE+r); await p.waitForTimeout(2500); const d=await p.evaluate(()=>document.body.innerText); out['public'+r]={moPhong:(d.match(/mô phỏng/gi)||[]).length,marker:/Dữ liệu[^.]*mô phỏng/.test(d),ascii:[...new Set(d.match(/\p{L}{4,}/gu)||[])].filter(w=>/^[A-Za-z]+$/.test(w)).filter(w=>!ALLOW.test(w)),lang:await p.evaluate(()=>document.documentElement.lang)}; await shot(p,'copy-public-'+(r==='/'?'landing':r.slice(1))); } await b.close();
fs.writeFileSync('/tmp/e2ef/copy.json',JSON.stringify(out,null,1)); console.log(JSON.stringify(out,null,1).slice(0,9000));
