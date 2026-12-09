#!/usr/bin/env node
// Parity screenshot tool: captures the six design screens from a running app and writes
// docs/design/proof/app/<screen>.png (raw 1448x1000) and docs/design/proof/parity-<screen>.png (2896x1086 side-by-side).
// Usage: BASE_URL=http://localhost:3802 API_URL=http://localhost:3801 node scripts/parity/shoot.mjs [screen ...]
// Needs playwright-core (resolved from PW_NODE_MODULES, default /tmp/pwtool/node_modules). See README.md.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const { chromium } = createRequire((process.env.PW_NODE_MODULES ?? '/tmp/pwtool/node_modules') + '/')('playwright-core');

// Browser: playwright-core's own Chromium (revision pinned by the playwright-core version; 1.65.2 -> Chrome for Testing 159.0.8154.6).
// Override with BROWSER_PATH=/path/to/chrome or BROWSER_CHANNEL=chrome (system Chrome); the logged version must then be recorded.
const BASE = process.env.BASE_URL ?? 'http://localhost:3802';
const API = process.env.API_URL ?? 'http://localhost:3801';
const CRED = { organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' };
const must = (ok, msg) => { if (!ok) throw new Error('state assertion failed: ' + msg); };
const bodyText = (pg) => pg.evaluate(() => document.body.innerText);
const DESIGN = path.join(root, 'docs/design');
const PROOF = path.join(DESIGN, 'proof');
const VIEW = { width: 1448, height: 1000 };

const screens = {
  dashboard: { url: '/dashboard', design: '07-dashboard.png', ready: 'Tổng quan doanh nghiệp',
    async check(pg) { must((await bodyText(pg)).includes('7 ngày qua (14/01/2025 – 20/01/2025)'), 'dashboard range text'); },
  },
  'projects-add': {
    url: '/projects/add', design: '01-projects-add.png', ready: 'Thêm công trình',
    async prep(pg) {
      await pg.locator('#sf-name').fill('NM ĐMT Long An 2');
      await pg.locator('#sf-customer').click();
      await pg.getByText('Công ty CP Năng Lượng Long An').first().click();
      await pg.locator('#sf-address').fill('Xã Tân Lập, Huyện Thủ Thừa, Tỉnh Long An');
      await pg.locator('#sf-capacity').fill('1.000,00');
      await pg.locator('#sf-notes').fill('Công trình giai đoạn 1, sử dụng inverter Huawei SUN2000-100KTL-M1.');
      await pg.evaluate(() => document.activeElement?.blur());
    },
    async check(pg) {
      const v = (id) => pg.locator('#' + id).inputValue();
      must((await v('sf-name')) === 'NM ĐMT Long An 2', 'name');
      must((await pg.locator('#sf-customer').innerText()).includes('Công ty CP Năng Lượng Long An'), 'customer');
      must((await v('sf-address')) === 'Xã Tân Lập, Huyện Thủ Thừa, Tỉnh Long An', 'address');
      must((await v('sf-capacity')) === '1.000,00', 'capacity');
      must((await v('sf-systype')) === 'ap_mai' && (await v('sf-date')) === '20/01/2025' && (await v('sf-count')) === '10', 'systype/date/count defaults');
      must((await v('sf-brand')) === 'huawei_fusionsolar' && (await v('sf-conn')) === 'da_ket_noi' && (await v('sf-vendor')) === 'huawei_fusionsolar', 'brand/connection/adapter defaults');
      must((await v('sf-notes')) === 'Công trình giai đoạn 1, sử dụng inverter Huawei SUN2000-100KTL-M1.', 'notes');
      must(!(await pg.evaluate(() => document.activeElement?.matches('input,textarea,select'))), 'no focused field');
    },
  },
  'alerts-analysis': {
    url: '/alerts-analysis', design: '02-alerts-analysis.png', ready: 'Danh sách cảnh báo',
    async prep(pg) { await pg.locator('tbody tr').first().click(); },
    async check(pg) {
      const row = pg.locator('tbody tr').first();
      must(/bg-brand-50/.test((await row.getAttribute('class')) ?? ''), 'first alert row selected');
      must((await row.innerText()).includes('NM ĐMT Long An 1') && (await row.innerText()).includes('20/01/2025'), 'first row is NM ĐMT Long An 1 20/01/2025');
      const rt = await row.innerText();
      must(/\b09:24\b/.test(rt), 'selected row time 09:24 (got ' + JSON.stringify(rt) + ')');
      must(/(^|\s)Cao(\s|$)/.test(rt), 'selected row severity Cao');
      const sel = await pg.evaluate(() => Object.fromEntries(['f-site', 'f-type', 'f-sev'].map((id) => [id, document.getElementById(id)?.selectedOptions?.[0]?.text])));
      must(sel['f-site'] === 'Tất cả công trình' && sel['f-type'] === 'Tất cả loại' && sel['f-sev'] === 'Tất cả', 'default filters (got ' + JSON.stringify(sel) + ')');
      must((await bodyText(pg)).includes('7 ngày qua'), 'default range 7 ngày qua');
      // scope to the analysis section: smallest ancestor of its heading that holds the analysis content
      const an = await pg.evaluate(() => {
        const h = [...document.querySelectorAll('h1,h2,h3,h4')].find((e) => e.textContent.trim() === 'Phân tích nguyên nhân gốc (AI)');
        let n = h; while (n && !(n.innerText.includes('86%') && /Giảm 18,7%/.test(n.innerText))) n = n.parentElement;
        return n ? n.innerText : '';
      });
      must(an.includes('Phân tích nguyên nhân gốc (AI)') && an.includes('86%') && /Giảm 18,7%/.test(an), 'analysis panel for NM ĐMT Long An 1 (86%, Giảm 18,7%)');
    },
  },
  customers: {
    url: '/customers', design: '04-customers.png', ready: 'Tổng khách hàng',
    async prep(pg) { await pg.locator('tbody tr').first().click(); },
    async check(pg) {
      const t = await bodyText(pg);
      must(t.includes('Xem chi tiết khách hàng') && t.includes('Anh Nguyễn Văn Minh') && t.includes('0903 123 456'), 'customer detail panel');
      must((await pg.locator('tbody tr').first().innerText()).includes('Công ty CP ABC Solar'), 'first row is Công ty CP ABC Solar');
    },
  },
  maintenance: {
    url: '/maintenance', design: '05-maintenance-kanban.png', ready: 'Phiếu mở',
    async prep(pg) { await pg.getByText('BT-250116-0043').first().click(); },
    async check(pg) {
      const d = await pg.evaluate(() => [...document.querySelectorAll('aside')].map((a) => a.innerText).find((t) => t.startsWith('BT-250116-0043')));
      must(!!d, 'drawer (aside) starts with BT-250116-0043');
      must(d.includes('Thông tin chung') && d.includes('Cập nhật trạng thái'), 'drawer content');
    },
  },
  'site-monitoring': {
    design: '06-site-monitoring.png', ready: 'Giám sát công trình',
    async url() {
      const tok = (await (await fetch(API + '/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(CRED) })).json()).accessToken;
      for (let page = 1; page < 20; page++) {
        const r = await (await fetch(`${API}/api/v1/sites?page=${page}&pageSize=100`, { headers: { authorization: 'Bearer ' + tok } })).json();
        const items = r.items ?? r;
        const hit = items.find((s) => s.name === 'NM ĐMT Long An 1');
        if (hit) return `/sites/${hit.id}/monitoring`;
        if (!items.length || (r.items && !r.items.length)) break;
      }
      throw new Error('site "NM ĐMT Long An 1" not found');
    },
    async prep(pg) {
      await pg.waitForSelector('.recharts-surface');
      await pg.waitForTimeout(1500);
      const t12 = await pg.evaluate(() => {
        const t = [...document.querySelectorAll('.recharts-xAxis .recharts-cartesian-axis-tick text')].find((e) => e.textContent === '12:00');
        const r = t.getBoundingClientRect(); const x = r.x + r.width / 2;
        const dot = [...document.querySelectorAll('.recharts-dot, .recharts-area-dots circle')].map((e) => e.getBoundingClientRect()).find((d) => Math.abs(d.x + d.width / 2 - x) < 8);
        if (!dot) throw new Error('state assertion failed: 12:00 chart point not found');
        return { x, y: dot.y + dot.height / 2 };
      });
      await pg.mouse.move(t12.x, t12.y);
      await pg.waitForTimeout(500);
    },
    async check(pg) {
      // the recharts wrapper itself is a 0x0 absolutely positioned box: check its computed style and that its content has a real on-screen box
      const wrap = pg.locator('.recharts-tooltip-wrapper', { hasText: '12:00' }).first();
      must((await wrap.count()) > 0, 'tooltip wrapper with 12:00 exists');
      const vis = await wrap.evaluate((e) => {
        const c = getComputedStyle(e); const k = e.firstElementChild; const r = (k ?? e).getBoundingClientRect();
        return { ok: c.visibility === 'visible' && c.display !== 'none' && +c.opacity > 0 && !!k && getComputedStyle(k).visibility === 'visible' && r.width > 20 && r.height > 20 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, box: JSON.stringify(r) };
      });
      must(vis.ok, 'tooltip wrapper visible with on-screen content box ' + vis.box);
      const tip = await wrap.evaluate((e) => e.innerText);
      must(tip.includes('12:00') && tip.includes('61,2') && tip.includes('78,4'), 'tooltip at 12:00 with 61,2 MWp / PR 78,4 % (got ' + JSON.stringify(tip) + ')');
      const t = await bodyText(pg);
      must(t.includes('Ngày 20/01/2025') && t.includes('NM ĐMT Long An 1'), 'day 20/01/2025 on NM ĐMT Long An 1');
    },
  },
};

const only = process.argv.slice(2);
const names = only.length ? only : Object.keys(screens);
fs.mkdirSync(path.join(PROOF, 'app'), { recursive: true });

const browser = await chromium.launch({ ...(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : {}), ...(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {}) });
console.log('browser', browser.version());
const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh', reducedMotion: 'reduce' });
const pg = await ctx.newPage();
await pg.goto(BASE + '/login');
const ins = pg.locator('input');
await ins.nth(0).fill(CRED.organizationCode); await ins.nth(1).fill(CRED.email); await ins.nth(2).fill(CRED.password);
await pg.keyboard.press('Enter');
await pg.waitForURL(/dashboard/, { timeout: 30000 });

const settle = async () => { await pg.evaluate(() => document.fonts.ready); await pg.waitForLoadState('networkidle'); await pg.waitForTimeout(1500); };
for (const name of names) {
  const s = screens[name]; if (!s) throw new Error('unknown screen ' + name);
  const url = typeof s.url === 'function' ? await s.url() : s.url;
  await pg.mouse.move(0, 0);
  await pg.goto(BASE + url, { waitUntil: 'networkidle' });
  await pg.getByText(s.ready).first().waitFor();
  await pg.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}nextjs-portal{display:none!important}' });
  await settle();
  if (s.prep) { await s.prep(pg); await settle(); }
  if (s.check) await s.check(pg);
  const appPng = await pg.screenshot({ path: path.join(PROOF, 'app', name + '.png') });
  const b64 = (b) => b.toString('base64');
  const dsg = fs.readFileSync(path.join(DESIGN, s.design));
  const view = await ctx.newPage();
  await view.setViewportSize({ width: 2896, height: 1086 });
  await view.setContent(`<body style="margin:0;background:#888;width:2896px;height:1086px;position:relative;overflow:hidden"><img src="data:image/png;base64,${b64(dsg)}" style="position:absolute;left:0;top:0;width:1448px;height:1086px"><div style="position:absolute;left:1448px;top:0;width:1448px;height:86px;background:#888"></div><img src="data:image/png;base64,${b64(appPng)}" style="position:absolute;left:1448px;bottom:0;width:1448px;height:1000px"></body>`);
  await view.waitForFunction(() => [...document.images].every((i) => i.complete));
  await view.screenshot({ path: path.join(PROOF, `parity-${name}.png`), clip: { x: 0, y: 0, width: 2896, height: 1086 } });
  await view.close();
  console.log('ok', name, url);
}
await browser.close();
