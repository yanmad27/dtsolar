import type { SeedStep } from '../seed-step';
import { keepUpdatedAt } from '../seed-sql';
import { phs, quoteId } from '../../../core/sql';
import { keepSite } from '../demo-profile';
import { buildTickets } from '../dtsolar-tickets';

const COLS = ['code', 'site_id', 'alert_id', 'open_alert_id', 'analysis_id', 'title', 'issue', 'priority', 'status', 'assignee_id', 'due_date', 'notes', 'checklist', 'completed_at', 'created_at', 'updated_at'] as const;
const EV_COLS = ['ticket_id', 'type', 'from_status', 'to_status', 'assignee_id', 'actor_id', 'created_at', 'updated_at'] as const;
const time = (d: Date | string | null) => (d ? new Date(d).getTime() : null);

/**
 * 94 DTSOLAR tickets (spec 7) with their `ticket_events`, keyed by `code` (upsert on `(organization_id, code)`; soft-deleted rows are not
 * resurrected). A re-run rewrites identical values (no change, `updated_at` included); a ticket whose events differ from the fixture gets
 * its events replaced. `ticket_sequences` is raised (never lowered) to the highest fixture sequence of each creation day, so the next live
 * ticket continues after the fixtures (20/01/2025 -> BT-250120-0079).
 */
const step: SeedStep = {
  name: 'tickets',
  async run({ ds, organizationId: org, profile }) {
    const idOf = async (sql: string) => new Map(((await ds.query(sql, [org])) as { k: string; id: string }[]).map((r) => [r.k, r.id]));
    const users = await idOf('SELECT email k, id FROM users WHERE organization_id = $1 AND deleted_at IS NULL');
    const sites = await idOf('SELECT slug k, id FROM sites WHERE organization_id = $1 AND telemetry_source = \'simulated\' AND deleted_at IS NULL');
    const alerts = await idOf('SELECT fixture_key k, id FROM alerts WHERE organization_id = $1 AND deleted_at IS NULL AND fixture_key IS NOT NULL');
    const analyses = new Map(((await ds.query('SELECT alert_id k, id FROM alert_analyses WHERE organization_id = $1 AND version = 1', [org])) as { k: string; id: string }[]).map((r) => [r.k, r.id]));
    const actor = users.get('manager@dtsolar.vn') ?? null;
    const fx = buildTickets().filter((t) => keepSite(profile, t.siteSlug));
    // A seeded slug whose site is now connected to real data (demo allowance) is skipped, never simulated.
    const vendor = new Set(((await ds.query('SELECT slug FROM sites WHERE organization_id = $1 AND telemetry_source = \'vendor\' AND deleted_at IS NULL', [org])) as { slug: string }[]).map((r) => r.slug));
    for (const t of fx) {
      if (vendor.has(t.siteSlug)) continue;
      const siteId = sites.get(t.siteSlug);
      const assigneeId = users.get(t.assigneeEmail);
      if (!siteId && profile !== 'full') { console.warn(`Seed: ticket ${t.code} skipped (site ${t.siteSlug} missing)`); continue; } // minimal: the kept site is absent (deleted/not seeded)
      if (!siteId || !assigneeId) throw new Error(`Seed: ticket ${t.code} needs site ${t.siteSlug} and technician ${t.assigneeEmail} (run the sites and technicians steps first)`);
      const alertId = t.alertKey ? alerts.get(t.alertKey) ?? null : null;
      const vals = [t.code, siteId, alertId, alertId && t.status !== 'hoan_thanh' ? alertId : null, alertId ? analyses.get(alertId) ?? null : null, t.title, t.issue, t.priority, t.status, assigneeId, t.dueDate,
        t.notes, JSON.stringify(t.checklist), t.completedAt, t.createdAt, t.updatedAt];
      // A clash on the SECOND unique key (uq_tickets_org_open_alert) now raises 23505; MySQL's ON DUPLICATE KEY silently overwrote the first match.
      const cols = ['organization_id', ...COLS];
      const upd = COLS.filter((c) => c !== 'code');
      // Rewrites only a ticket whose values differ (IS DISTINCT FROM): a no-op re-run neither writes nor bumps updated_at (trigger).
      await keepUpdatedAt(ds, `INSERT INTO tickets (${cols.map(quoteId).join(', ')}) VALUES (${phs(cols.length).split(', ').map((p, i) => (cols[i] === 'checklist' ? `${p}::jsonb` : p)).join(', ')})
        ON CONFLICT (organization_id, code) DO UPDATE SET ${upd.map((c) => `${quoteId(c)} = EXCLUDED.${quoteId(c)}`).join(', ')}
        WHERE ${upd.map((c) => `tickets.${quoteId(c)} IS DISTINCT FROM EXCLUDED.${quoteId(c)}`).join(' OR ')}`, [org, ...vals]);
    }
    const rows = (await ds.query('SELECT id, code FROM tickets WHERE organization_id = $1 AND deleted_at IS NULL AND code = ANY($2::text[])', [org, fx.map((t) => t.code)])) as { id: string; code: string }[];
    const ids = new Map(rows.map((r) => [r.code, r.id]));
    const have = new Map<string, string[]>();
    const existing = (await ds.query('SELECT ticket_id, type, from_status, to_status, assignee_id, created_at FROM ticket_events WHERE organization_id = $1 AND ticket_id = ANY($2::bigint[]) ORDER BY ticket_id, id', [org, [...ids.values()]])) as
      { ticket_id: string; type: string; from_status: string | null; to_status: string | null; assignee_id: string | null; created_at: Date }[];
    for (const e of existing) (have.get(String(e.ticket_id)) ?? have.set(String(e.ticket_id), []).get(String(e.ticket_id))!).push(`${e.type}|${e.from_status}|${e.to_status}|${e.assignee_id}|${time(e.created_at)}`);
    const insert: unknown[][] = [];
    for (const t of fx) {
      const id = ids.get(t.code);
      if (!id) continue;
      const assigneeId = users.get(t.assigneeEmail)!;
      const want = t.events.map((e) => ({ e, assignee: e.assignee ? assigneeId : null }));
      if (want.map(({ e, assignee }) => `${e.type}|${e.from}|${e.to}|${assignee}|${e.at.getTime()}`).join('\n') === (have.get(id) ?? []).join('\n')) continue;
      await ds.query('DELETE FROM ticket_events WHERE organization_id = $1 AND ticket_id = $2', [org, id]);
      for (const { e, assignee } of want) insert.push([id, e.type, e.from, e.to, assignee, actor, e.at, e.at]);
    }
    for (let i = 0; i < insert.length; i += 200) {
      const part = insert.slice(i, i + 200);
      const w = EV_COLS.length + 1;
      await ds.query(`INSERT INTO ticket_events (organization_id, ${EV_COLS.join(', ')}) VALUES ${part.map((_, r) => `(${phs(w, r * w + 1)})`).join(', ')}`, part.flatMap((v) => [org, ...v]));
    }
    const seq = new Map<string, number>();
    for (const t of fx) seq.set(t.code.slice(3, 9), Math.max(seq.get(t.code.slice(3, 9)) ?? 0, Number(t.code.slice(10))));
    for (const [day, last] of seq) {
      await ds.query('INSERT INTO ticket_sequences (organization_id, day, last_value) VALUES ($1, $2, $3) ON CONFLICT (organization_id, day) DO UPDATE SET last_value = GREATEST(ticket_sequences.last_value, EXCLUDED.last_value)', [org, day, last]);
    }
  },
};
export default step;
