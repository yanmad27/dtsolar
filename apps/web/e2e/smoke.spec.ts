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
  const onboarding = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith('/onboarding'));
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();

  // Dashboard: headings, KPI with a value, chart card rendered.
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Tổng quan doanh nghiệp' })).toBeVisible();
  // First-run Tour: the server auto-starts it only for non-demo users (the seeded DTSOLAR admin is a demo user, so it normally
  // stays closed). Wait for the onboarding response and the Tour's render, then dismiss it if it opened; never race a non-waiting check.
  const kpi = page.getByText('Tổng khách hàng', { exact: true });
  await expect(kpi).toBeVisible();
  const tour = page.getByRole('dialog');
  const { tour: tourState } = await (await onboarding).json();
  if (tourState.shouldAutoStart) {
    await expect(tour).toBeVisible();
    await tour.getByRole('button', { name: 'Bỏ qua' }).click();
  }
  await expect(tour).toBeHidden();
  // KPI tile (innermost container holding the label) shows a numeric value, no positional XPath.
  const tile = page.locator('div').filter({ has: kpi }).last();
  await expect(tile.getByText(/^\d[\d.,]*$/).first()).toBeVisible();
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
