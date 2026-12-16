import type { SeedStep } from '../seed-step';

/** MOCK survey figures for DTSOLAR (source `mock`, labelled "mô phỏng" in the UI). Insert-only: edits to an existing row survive a reseed. */
export const IMPACT_SURVEY_SEED = [
  { key: 'businesses_surveyed', label: 'Doanh nghiệp được khảo sát', value: 120, unit: 'business', sampleSize: null },
  { key: 'pain_multi_platform', label: 'Phải dùng nhiều nền tảng giám sát', value: 68, unit: 'percent', sampleSize: 120 },
  { key: 'pain_slow_detection', label: 'Phát hiện sự cố chậm', value: 54, unit: 'percent', sampleSize: 120 },
  { key: 'pain_lifecycle_data', label: 'Dữ liệu vòng đời công trình rời rạc', value: 47, unit: 'percent', sampleSize: 120 },
  { key: 'pain_maintenance_cost', label: 'Khó kiểm soát chi phí bảo trì', value: 41, unit: 'percent', sampleSize: 120 },
] as const;

const step: SeedStep = {
  name: 'impact-survey',
  async run({ ds, organizationId: org }) {
    for (const [i, s] of IMPACT_SURVEY_SEED.entries()) {
      await ds.query(
        "INSERT INTO impact_survey_items (organization_id, item_key, label, \"value\", unit, source, sample_size, sort_order) VALUES ($1, $2, $3, $4, $5, 'mock', $6, $7) ON CONFLICT (organization_id, item_key) DO NOTHING",
        [org, s.key, s.label, s.value, s.unit, s.sampleSize, i],
      );
    }
  },
};
export default step;
