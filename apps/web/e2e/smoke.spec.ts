import { expect, test } from '@playwright/test';
import path from 'node:path';

// Seed demo values (CLAUDE.md); override for another tenant.
const ORG = process.env.E2E_ORG ?? 'DTSOLAR';
const EMAIL = process.env.E2E_EMAIL ?? 'admin@dtsolar.vn';
const PASSWORD = process.env.E2E_PASSWORD ?? 'demo123';
const PROOF = path.resolve(__dirname, '../../../docs/design/proof');

test('login → dashboard → customers', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Đăng nhập' })).toBeVisible();
  await page.getByLabel('Mã doanh nghiệp').fill(ORG);
  await page.getByLabel('Email').fill(EMAIL);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  // Dashboard: headings, KPI with a value, chart card rendered.
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Tổng quan doanh nghiệp' })).toBeVisible();
  // First-run Tour may overlay the page; dismiss it when it appears (it renders after data loads, so wait for the KPI first).
  const kpi = page.getByText('Tổng khách hàng', { exact: true });
  await expect(kpi).toBeVisible();
  const skip = page.getByRole('button', { name: 'Bỏ qua' });
  if (await skip.isVisible()) await skip.click();
  await expect(skip).toBeHidden();
  const kpiValue = kpi.locator('xpath=following::*[normalize-space(text())!=""][1]');
  await expect(kpiValue).toHaveText(/\d/);
  await expect(page.getByText(/^Sản lượng điện \d+ ngày$/).first()).toBeVisible();
  await expect(page.getByText('Trạng thái công trình', { exact: true }).first()).toBeVisible();
  await expect(page.locator('svg.recharts-surface').first()).toBeVisible();
  await page.screenshot({ path: path.join(PROOF, 'e2e-smoke-1-dashboard.png') });

  // Customers: heading and a populated table.
  await page.goto('/customers');
  await expect(page.getByRole('heading', { name: 'Khách hàng', exact: true })).toBeVisible();
  const rows = page.getByRole('table').locator('tbody tr:not([data-skeleton-row])');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(0);
  await page.screenshot({ path: path.join(PROOF, 'e2e-smoke-2-customers.png') });
});
