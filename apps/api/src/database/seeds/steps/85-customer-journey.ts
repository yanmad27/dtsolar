import type { SeedStep } from '../seed-step';
import { keepSite } from '../demo-profile';
import { keepUpdatedAt } from '../seed-sql';

const DAY = 86_400_000;
const CUSTOMER = 'KH-0009';
const SITE = 'long-an-1';

/** Demo stage history of NM ĐMT Long An 1 (offsets in days from its commissioning date, 09:00 VN). */
const STAGES = [
  { to: 'tu_van', d: -85, note: 'Tiếp nhận nhu cầu, tư vấn sơ bộ phương án điện mặt trời 5,2 MWp.' },
  { to: 'khao_sat', d: -70, note: 'Khảo sát hiện trạng mặt bằng và đấu nối.' },
  { to: 'bao_gia', d: -54, note: 'Gửi báo giá và phương án kỹ thuật.' },
  { to: 'lap_dat', d: -37, note: 'Ký hợp đồng, bắt đầu thi công lắp đặt.' },
  { to: 'van_hanh', d: 0, note: 'Nghiệm thu, đóng điện và đưa vào vận hành.' },
  { to: 'bao_tri', d: 245, note: 'Chuyển sang vận hành - bảo trì định kỳ.' },
] as const;

/** Demo activities (type, offset days from commissioning, hour VN, linked to the site?, note). */
const ACTIVITIES = [
  { type: 'goi_dien', d: -90, h: 10, site: false, note: 'Khách gọi hỏi về giải pháp điện mặt trời cho nhà xưởng, giá điện hiện tại khoảng 2.100 đ/kWh.' },
  { type: 'gap_mat', d: -82, h: 14, site: false, note: 'Gặp ban giám đốc tại nhà máy, trao đổi mục tiêu tiết kiệm chi phí điện và thời gian hoàn vốn.' },
  { type: 'khao_sat', d: -70, h: 8, site: true, note: 'Đo đạc mái, kiểm tra tủ điện trung thế, chụp ảnh hiện trạng.' },
  { type: 'gui_bao_gia', d: -54, h: 16, site: true, note: 'Gửi báo giá 5,2 MWp (inverter Sungrow), khách đề nghị bổ sung phương án hoàn vốn.' },
  { type: 'ky_hop_dong', d: -45, h: 15, site: true, note: 'Ký hợp đồng EPC, tạm ứng đợt 1.' },
  { type: 'ghi_chu', d: 1, h: 17, site: true, note: 'Bàn giao hồ sơ nghiệm thu và hướng dẫn vận hành cho đội kỹ thuật của khách.' },
  { type: 'goi_dien', d: 260, h: 9, site: true, note: 'Khách gọi báo sản lượng inverter INV-02 thấp bất thường, chuyển bộ phận bảo trì xử lý.' },
] as const;

/**
 * Pre-operation demo site for the lifecycle suggestions (#272): the named site KCN Đà Nẵng - Giai đoạn 1 (KH-0008) is "under installation" while its
 * simulated telemetry already runs, so the suggestions endpoint proposes `van_hanh` and reminds KH-0008 (no activity). Offsets in days from commissioning.
 */
const PRE_OP_SITE = 'kcn-da-nang';
const PRE_OP_STAGES = [
  { to: 'tu_van', d: -85, note: 'Tiếp nhận nhu cầu, tư vấn sơ bộ.' },
  { to: 'khao_sat', d: -70, note: 'Khảo sát hiện trạng mặt bằng.' },
  { to: 'bao_gia', d: -54, note: 'Gửi báo giá và phương án kỹ thuật.' },
  { to: 'lap_dat', d: -37, note: 'Ký hợp đồng, bắt đầu thi công lắp đặt.' },
] as const;

const at = (ymd: string, d: number, h: number): Date => new Date(Date.parse(`${ymd}T00:00:00Z`) + d * DAY + (h - 7) * 3_600_000);

/**
 * Demo customer history of KH-0009 / Long An 1 (`source='demo'`): stage history tư vấn → … → bảo trì and 7 activities, dated relative to the
 * site's commissioning date. Idempotent and additive: a demo row is inserted only when no row (soft-deleted included, so a deleted demo row
 * stays deleted) with the same natural key exists. Never updates or deletes anything and never touches `sites.lifecycle_stage`, so manual
 * stage changes or activities made later survive every re-run (the seed runs on each deploy).
 */
/**
 * Puts PRE_OP_SITE in `lap_dat` with demo history, only while nobody changed its stage (no non-demo history row) and it is not a draft.
 * Seed step 30 resets `lifecycle_stage` to the fixture value (van_hanh) just before this step on every run; this step then sets it again (keeping `updated_at`, so a second run changes nothing).
 */
async function preOperationSite(ds: import('typeorm').DataSource, org: string): Promise<void> {
  const [site] = (await ds.query('SELECT id, lifecycle_stage AS stage, to_char(commissioning_date, \'YYYY-MM-DD\') AS c FROM sites WHERE organization_id = $1 AND telemetry_source = \'simulated\' AND slug = $2 AND status <> \'ban_nhap\' AND deleted_at IS NULL', [org, PRE_OP_SITE])) as { id: string; stage: string; c: string | null }[];
  if (!site?.c) return;
  const [manual] = (await ds.query('SELECT id FROM site_stage_history WHERE organization_id = $1 AND site_id = $2 AND source <> \'demo\' LIMIT 1', [org, site.id])) as { id: string }[];
  if (manual) return;
  const [actor] = (await ds.query('SELECT id FROM users WHERE organization_id = $1 AND email = $2 AND deleted_at IS NULL', [org, 'manager@dtsolar.vn'])) as { id: string }[];
  const by = actor?.id ?? null;
  let prev: string | null = null;
  for (const st of PRE_OP_STAGES) {
    const from = prev;
    prev = st.to;
    const [hit] = (await ds.query('SELECT id FROM site_stage_history WHERE organization_id = $1 AND site_id = $2 AND to_stage = $3 AND source = \'demo\' LIMIT 1', [org, site.id, st.to])) as { id: string }[];
    if (hit) continue;
    const when = at(site.c, st.d, 9);
    await ds.query('INSERT INTO site_stage_history (organization_id, created_by, updated_by, site_id, from_stage, to_stage, entered_at, note, source, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, \'demo\', $9, $10)',
      [org, by, by, site.id, from, st.to, when, st.note, when, when]);
  }
  if (site.stage !== 'lap_dat') await keepUpdatedAt(ds, 'UPDATE sites SET lifecycle_stage = \'lap_dat\', updated_at = updated_at WHERE id = $1', [site.id]);
}

const step: SeedStep = {
  name: 'customer-journey',
  async run({ ds, organizationId: org, profile }) {
    if (keepSite(profile, PRE_OP_SITE)) await preOperationSite(ds, org); // minimal: the pre-operation demo site is not produced
    const [cust] = (await ds.query('SELECT id FROM customers WHERE organization_id = $1 AND code = $2 AND deleted_at IS NULL', [org, CUSTOMER])) as { id: string }[];
    if (!cust) return;
    const [site] = (await ds.query('SELECT id, to_char(commissioning_date, \'YYYY-MM-DD\') AS c FROM sites WHERE organization_id = $1 AND telemetry_source = \'simulated\' AND customer_id = $2 AND slug = $3 AND deleted_at IS NULL', [org, cust.id, SITE])) as { id: string; c: string | null }[];
    if (!site?.c) return;
    const [actor] = (await ds.query('SELECT id FROM users WHERE organization_id = $1 AND email = $2 AND deleted_at IS NULL', [org, 'manager@dtsolar.vn'])) as { id: string }[];
    const by = actor?.id ?? null;

    let prev: string | null = null;
    for (const s of STAGES) {
      const from = prev;
      prev = s.to;
      const [hit] = (await ds.query('SELECT id FROM site_stage_history WHERE organization_id = $1 AND site_id = $2 AND to_stage = $3 AND source = \'demo\' LIMIT 1', [org, site.id, s.to])) as { id: string }[];
      if (hit) continue;
      const when = at(site.c, s.d, 9);
      await ds.query('INSERT INTO site_stage_history (organization_id, created_by, updated_by, site_id, from_stage, to_stage, entered_at, note, source, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, \'demo\', $9, $10)',
        [org, by, by, site.id, from, s.to, when, s.note, when, when]);
    }

    for (const a of ACTIVITIES) {
      const when = at(site.c, a.d, a.h);
      const [hit] = (await ds.query('SELECT id FROM customer_activities WHERE organization_id = $1 AND customer_id = $2 AND type = $3 AND occurred_at = $4 AND source = \'demo\' LIMIT 1', [org, cust.id, a.type, when])) as { id: string }[];
      if (hit) continue;
      await ds.query('INSERT INTO customer_activities (organization_id, created_by, updated_by, customer_id, site_id, type, occurred_at, note, source, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, \'demo\', $9, $10)',
        [org, by, by, cust.id, a.site ? site.id : null, a.type, when, a.note, when, when]);
    }
  },
};
export default step;
