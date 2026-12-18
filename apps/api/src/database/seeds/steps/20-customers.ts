import type { SeedStep } from '../seed-step';
import { phs } from '../../../core/sql';
import { keepUpdatedAt } from '../seed-sql';
import { keepCustomer } from '../demo-profile';
import { buildCustomers } from '../dtsolar-fixture';

const COLS = ['code', 'name', 'type', 'status', 'province', 'contact_name', 'contact_salutation', 'contact_title', 'phone', 'email', 'created_at', 'updated_at'] as const;

/**
 * 126 customers by stable `code`. Missing -> inserted with backdated created_at = updated_at. Existing -> only rows that differ
 * are updated (so a no-op re-run touches nothing, `updated_at` included). KH-0001..0008 are legacy: only name and created_at converge.
 * Soft-deleted customers are never resurrected.
 */
const step: SeedStep = {
  name: 'customers',
  async run({ ds, organizationId, profile }) {
    const fx = buildCustomers().filter((c) => keepCustomer(profile, c.code));
    const rows = (await ds.query('SELECT code, name, type, status, province, contact_name, contact_salutation, contact_title, phone, email, created_at, deleted_at FROM customers WHERE organization_id = $1', [organizationId])) as Record<string, unknown>[];
    const have = new Map(rows.map((r) => [r.code as string, r]));
    const insert: unknown[][] = [];
    for (const c of fx) {
      const cur = have.get(c.code);
      const vals = [c.code, c.name, c.type, c.status, c.province, c.contactName, c.contactSalutation, c.contactTitle, c.phone, c.email, c.createdAt, c.createdAt];
      if (!cur) { insert.push(vals); continue; }
      if (cur.deleted_at) continue;
      const cols = c.legacy ? (['name', 'created_at'] as const) : COLS.filter((k) => k !== 'updated_at');
      const want = Object.fromEntries(COLS.map((k, i) => [k, vals[i]]));
      const diff = cols.filter((k) => (k === 'created_at' ? (cur[k] as Date).getTime() !== (want[k] as Date).getTime() : (cur[k] ?? null) !== want[k]));
      if (!diff.length) continue;
      const set = [...new Set([...diff, 'updated_at'])];
      await keepUpdatedAt(ds, `UPDATE customers SET ${set.map((k, i) => `${k} = $${i + 1}`).join(', ')} WHERE organization_id = $${set.length + 1} AND code = $${set.length + 2}`,
        [...set.map((k) => (k === 'updated_at' ? c.createdAt : want[k])), organizationId, c.code]);
    }
    for (let i = 0; i < insert.length; i += 100) {
      const part = insert.slice(i, i + 100);
      const w = COLS.length + 1;
      await ds.query(`INSERT INTO customers (organization_id, ${COLS.join(', ')}) VALUES ${part.map((_, r) => `(${phs(w, r * w + 1)})`).join(', ')}`,
        part.flatMap((v) => [organizationId, ...v]));
    }
  },
};
export default step;
