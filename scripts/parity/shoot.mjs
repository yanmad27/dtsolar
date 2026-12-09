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

const BASE = process.env.BASE_URL ?? 'http://localhost:3802';
const API = process.env.API_URL ?? 'http://localhost:3801';
const CRED = { organizationCode: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' };
const DESIGN = path.join(root, 'docs/design');
const PROOF = path.join(DESIGN, 'proof');
const VIEW = { width: 1448, height: 1000 };

const screens = {
  dashboard: { url: '/dashboard', design: '07-dashboard.png', ready: 'Tổng quan doanh nghiệp' },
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
  },
  'alerts-analysis': {
    url: '/alerts-analysis', design: '02-alerts-analysis.png', ready: 'Danh sách cảnh báo',
    async prep(pg) { await pg.locator('tbody tr').first().click(); },
  },
  customers: {
    url: '/customers', design: '04-customers.png', ready: 'Tổng khách hàng',
    async prep(pg) { await pg.locator('tbody tr').first().click(); },
  },
  maintenance: {
    url: '/maintenance', design: '05-maintenance-kanban.png', ready: 'Phiếu mở',
    async prep(pg) { await pg.getByText('BT-250116-0043').first().click(); },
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
        return { x, y: dot ? dot.y + dot.height / 2 : r.y - 150 };
      });
      await pg.mouse.move(t12.x, t12.y);
    },
  },
};

const only = process.argv.slice(2);
const names = only.length ? only : Object.keys(screens);
fs.mkdirSync(path.join(PROOF, 'app'), { recursive: true });

const browser = await chromium.launch();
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
