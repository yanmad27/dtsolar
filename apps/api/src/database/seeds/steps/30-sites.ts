import type { SeedStep } from '../seed-step';
import { phs } from '../../../core/sql';
import { updateKeepingUpdatedAt } from '../seed-sql';
import { buildCustomers, buildSites, DEVICE_STATUS } from '../dtsolar-fixture';

const MODELS: Record<string, string> = { huawei_fusionsolar: 'SUN2000-100KTL', growatt: 'MAX 100KTL3 LV', deye: 'SUN-100K-G', sungrow: 'SG110CX' };
const STATION_KEY: Record<string, string> = { huawei_fusionsolar: 'stationCode', growatt: 'plantId', deye: 'stationId', sungrow: 'psId' };
const vnDate = (d: Date) => new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/**
 * 158 sites by stable `slug`, devices by `serial` (named sites only; filler sites need no devices or telemetry). Existing rows are
 * converged to the spec only where a seed-owned field differs (capacity re-basing, re-parenting, rename of long-an-2, Long An 1 -> Sungrow);
 * soft-deleted sites/customers are skipped. Extra seeded inverters beyond the spec count are soft-deleted; missing devices inserted.
 */
const step: SeedStep = {
  name: 'sites',
  async run({ ds, organizationId }) {
    const sites = buildSites(buildCustomers());
    const cust = new Map(((await ds.query('SELECT id, code FROM customers WHERE organization_id = $1 AND deleted_at IS NULL', [organizationId])) as { id: string; code: string }[]).map((c) => [c.code, c.id]));
    const have = new Map(((await ds.query('SELECT * FROM sites WHERE organization_id = $1', [organizationId])) as Record<string, unknown>[]).map((s) => [s.slug as string, s]));
    const COLS = ['customer_id', 'name', 'slug', 'code', 'address', 'province', 'latitude', 'longitude', 'capacity_kwp', 'commissioning_date', 'lifecycle_stage', 'status', 'connector_vendor', 'connector_config', 'system_type', 'inverter_count', 'connection_status', 'created_at', 'updated_at'];
    // A site with any non-demo stage-history row has had its stage changed by a user: the seed must not revert `lifecycle_stage` (history and stage would disagree).
    const userStaged = new Set(((await ds.query("SELECT DISTINCT site_id AS id FROM site_stage_history WHERE organization_id = $1 AND source <> 'demo'", [organizationId])) as { id: string }[]).map((r) => String(r.id)));
    const toInsert: unknown[][] = [];
    for (const s of sites) {
      const customerId = cust.get(s.customerCode);
      if (!customerId) continue;
      const cur = have.get(s.slug);
      if (cur?.deleted_at) continue;
      if (cur?.telemetry_source === 'vendor') continue; // connected to real data (demo allowance): the seed never converges or simulates it
      const want: Record<string, unknown> = {
        customer_id: customerId, name: s.name, slug: s.slug, code: s.code, address: `${s.province}, Việt Nam`, province: s.province, latitude: s.lat.toFixed(7), longitude: s.lng.toFixed(7),
        capacity_kwp: s.capacityKwp.toFixed(2), commissioning_date: vnDate(s.createdAt), lifecycle_stage: s.stage, status: s.status, connector_vendor: s.vendor,
        connector_config: JSON.stringify({ [STATION_KEY[s.vendor]]: s.station }), system_type: s.systemType, inverter_count: s.inverterCount, connection_status: s.connectionStatus,
        created_at: s.createdAt, updated_at: s.createdAt,
      };
      if (!cur) { toInsert.push(COLS.map((k) => want[k])); continue; }
      const norm = (k: string, v: unknown) => (k === 'created_at' ? (v as Date).getTime() : k === 'connector_config' ? JSON.stringify(typeof v === 'string' ? JSON.parse(v) : v) : k === 'commissioning_date' ? (v instanceof Date ? v.toISOString().slice(0, 10) : v) : k === 'customer_id' ? String(v) : k === 'latitude' || k === 'longitude' || k === 'capacity_kwp' ? Number(v) : v ?? null);
      // connector_config is only converged together with the vendor (user-set station ids stay otherwise).
      const diff = COLS.filter((k) => k !== 'updated_at' && k !== 'connector_config' && norm(k, cur[k]) !== norm(k, want[k]));
      if (cur.connector_vendor !== s.vendor) diff.push('connector_config');
      if (userStaged.has(String(cur.id))) { const i = diff.indexOf('lifecycle_stage'); if (i >= 0) diff.splice(i, 1); }
      if (!diff.length) continue;
      const set = [...diff, 'updated_at'];
      const sets = set.map((k, i) => `${k} = $${i + 1}${k === 'connector_config' ? '::jsonb' : ''}`).join(', ');
      // An explicit updated_at equal to the stored one would be bumped by the trigger (MySQL kept it): suppress the trigger for that case.
      const params = [...set.map((k) => want[k]), cur.id];
      const sql = `UPDATE sites SET ${sets} WHERE id = $${set.length + 1}`;
      if ((cur.updated_at as Date).getTime() === s.createdAt.getTime()) await updateKeepingUpdatedAt(ds, 'sites', sql, params);
      else await ds.query(sql, params);
    }
    for (let i = 0; i < toInsert.length; i += 100) {
      const part = toInsert.slice(i, i + 100);
      const w = COLS.length + 1;
      await ds.query(`INSERT INTO sites (organization_id, ${COLS.join(', ')}) VALUES ${part.map((_, r) => `(${phs(w, r * w + 1).split(', ').map((p, j) => (j > 0 && COLS[j - 1] === 'connector_config' ? `${p}::jsonb` : p)).join(', ')})`).join(', ')}`,
        part.flatMap((v) => [organizationId, ...v]));
    }

    const ids = new Map(((await ds.query('SELECT id, slug, deleted_at, telemetry_source FROM sites WHERE organization_id = $1', [organizationId])) as { id: string; slug: string; deleted_at: Date | null; telemetry_source: string }[]).map((r) => [r.slug, r]));
    const devs = new Map(((await ds.query('SELECT id, serial, vendor, model, rated_kw, created_at, updated_at, deleted_at FROM devices WHERE organization_id = $1', [organizationId])) as Record<string, unknown>[]).map((d) => [d.serial as string, d]));
    for (const s of sites.filter((x) => x.named)) {
      const row = ids.get(s.slug);
      if (!row || row.deleted_at || row.telemetry_source === 'vendor') continue;
      const inverters = s.devices.filter((d) => d.startsWith('INV')).length;
      const wanted = new Set<string>();
      for (const suffix of s.devices) {
        const serial = `${s.slug.toUpperCase()}-${suffix}`;
        wanted.add(serial);
        const isInv = suffix.startsWith('INV');
        const rated = isInv ? (Math.round((s.capacityKwp / inverters) * 10) / 10).toFixed(2) : null;
        const model = isInv ? MODELS[s.vendor] : 'SmartLogger';
        const cur = devs.get(serial);
        if (!cur) {
          await ds.query('INSERT INTO devices (organization_id, site_id, type, vendor, model, serial, rated_kw, status, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)',
            [organizationId, row.id, isInv ? 'inverter' : 'datalogger', s.vendor, model, serial, rated,
              DEVICE_STATUS[serial] ?? (s.status === 'su_co' ? 'offline' : 'online'), s.createdAt, s.createdAt]);
        } else if (!cur.deleted_at) {
          // Backdating (spec 0) converges too: created_at = updated_at = the site's, written only when something differs (no-op re-run).
          const ts = (cur.created_at as Date).getTime() !== s.createdAt.getTime() || (cur.updated_at as Date).getTime() !== s.createdAt.getTime();
          if (ts || cur.vendor !== s.vendor || cur.model !== model || (isInv && Number(cur.rated_kw) !== Number(rated))) {
            await ds.query('UPDATE devices SET vendor = $1, model = $2, rated_kw = $3, created_at = $4, updated_at = $5 WHERE id = $6', [s.vendor, model, rated, s.createdAt, s.createdAt, cur.id]);
          }
        }
      }
      for (const [serial, d] of devs) {
        if (serial.startsWith(`${s.slug.toUpperCase()}-INV-`) && !wanted.has(serial) && !d.deleted_at) await ds.query('UPDATE devices SET deleted_at = now() WHERE id = $1', [d.id]);
      }
    }
  },
};
export default step;
