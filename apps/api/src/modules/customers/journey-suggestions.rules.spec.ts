import { computeSuggestions, type RuleInput, type RuleSite } from './journey-suggestions.rules';

const NOW = new Date('2025-01-20T03:00:00Z');
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const site = (o: Partial<RuleSite> & { id: string }): RuleSite => ({ name: `S${o.id}`, customerId: '1', lifecycleStage: 'lap_dat', isDraft: false, createdAt: day(200), telemetrySource: 'simulated', connectionStatus: 'chua_ket_noi', ...o });
const input = (o: Partial<RuleInput> & { sites: RuleSite[] }): RuleInput => ({
  now: NOW, wallNow: new Date('2026-12-16T00:00:00Z'), customers: new Map([['1', { id: '1', name: 'Khách A', code: 'KH-1', createdAt: day(300) }]]),
  stageEnteredAt: new Map(), latestActivityBySite: new Map(), latestActivityByCustomer: new Map(), openTicketBySite: new Map(), latestSampleBySite: new Map(), vendorBySite: new Map(), ...o,
});
const kinds = (r: ReturnType<typeof computeSuggestions>) => r.map((x) => x.id);

describe('journey suggestion rules', () => {
  it('lap_dat + recent simulated telemetry → van_hanh (mô phỏng); stale telemetry → nothing', () => {
    const s = site({ id: '10' });
    const r = computeSuggestions(input({ sites: [s], latestSampleBySite: new Map([['10', day(1)]]), stageEnteredAt: new Map([['10', day(5)]]), latestActivityByCustomer: new Map([['1', { type: 'ghi_chu', occurredAt: day(1) }]]) }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: 'stage:10:van_hanh', kind: 'stage', suggestedStage: 'van_hanh', simulated: true });
    expect(r[0].reason).toContain('mô phỏng');
    const stale = computeSuggestions(input({ sites: [s], latestSampleBySite: new Map([['10', day(8)]]), stageEnteredAt: new Map([['10', day(5)]]), latestActivityByCustomer: new Map([['1', { type: 'ghi_chu', occurredAt: day(1) }]]) }));
    expect(stale).toEqual([]);
  });

  it('vendor site uses the WALL clock for lastSampleAt and needs a connected status', () => {
    const s = site({ id: '11', telemetrySource: 'vendor' });
    const base = { sites: [s], stageEnteredAt: new Map([['11', day(5)]]), latestActivityByCustomer: new Map([['1', { type: 'ghi_chu' as const, occurredAt: day(1) }]]) };
    const fresh = new Date('2026-12-15T00:00:00Z');
    expect(kinds(computeSuggestions(input({ ...base, vendorBySite: new Map([['11', { status: 'connected', lastSampleAt: fresh }]]) })))).toEqual(['stage:11:van_hanh']);
    expect(kinds(computeSuggestions(input({ ...base, vendorBySite: new Map([['11', { status: 'error', lastSampleAt: fresh }]]) })))).toEqual([]);
    // sample is "recent" next to the frozen demo clock but old on the wall clock → no suggestion
    expect(kinds(computeSuggestions(input({ ...base, vendorBySite: new Map([['11', { status: 'connected', lastSampleAt: day(1) }]]) })))).toEqual([]);
  });

  it('connectionStatus alone is not live data (stale/missing telemetry, stale vendor sample)', () => {
    const base = { stageEnteredAt: new Map([['12', day(5)]]), latestActivityByCustomer: new Map([['1', { type: 'ghi_chu' as const, occurredAt: day(1) }]]) };
    expect(computeSuggestions(input({ ...base, sites: [site({ id: '12', connectionStatus: 'da_ket_noi' })] }))).toEqual([]);
    expect(computeSuggestions(input({ ...base, sites: [site({ id: '12', connectionStatus: 'da_ket_noi' })], latestSampleBySite: new Map([['12', day(8)]]) }))).toEqual([]);
    expect(computeSuggestions(input({ ...base, sites: [site({ id: '12', telemetrySource: 'vendor', connectionStatus: 'da_ket_noi' })], vendorBySite: new Map([['12', { status: 'connected', lastSampleAt: day(1) }]]) }))).toEqual([]);
  });

  it('van_hanh + open ticket → bao_tri with ticket evidence; bao_tri is never suggested again', () => {
    const t = { code: 'TK-1', title: 'Giảm sản lượng', createdAt: day(3), count: 2 };
    const r = computeSuggestions(input({ sites: [site({ id: '20', lifecycleStage: 'van_hanh' }), site({ id: '21', lifecycleStage: 'bao_tri' })], openTicketBySite: new Map([['20', t], ['21', t]]) }));
    expect(kinds(r)).toEqual(['stage:20:bao_tri']);
    expect(r[0].evidence.map((e) => e.value)).toEqual(expect.arrayContaining(['TK-1 - Giảm sản lượng', '17/01/2025', '2']));
  });

  it('activity-driven: forward-only, after stage entry, site-linked or sole-site customer', () => {
    const s = site({ id: '30', lifecycleStage: 'khao_sat' });
    const entered = new Map([['30', day(20)]]);
    const quiet = { latestActivityByCustomer: new Map() };
    const act = (type: 'gui_bao_gia' | 'khao_sat' | 'ghi_chu', ago: number) => ({ type, occurredAt: day(ago) });
    expect(kinds(computeSuggestions(input({ sites: [s], stageEnteredAt: entered, latestActivityBySite: new Map([['30', act('gui_bao_gia', 2)]]), latestActivityByCustomer: new Map([['1', act('gui_bao_gia', 2)]]) })))).toEqual(['stage:30:bao_gia']);
    // activity older than the stage entry, same-stage hint, or a note: nothing
    expect(kinds(computeSuggestions(input({ sites: [s], stageEnteredAt: entered, latestActivityBySite: new Map([['30', act('gui_bao_gia', 25)]]), ...quiet })))).not.toContain('stage:30:bao_gia');
    expect(kinds(computeSuggestions(input({ sites: [s], stageEnteredAt: entered, latestActivityBySite: new Map([['30', act('khao_sat', 2)]]), ...quiet })))).not.toContain('stage:30:khao_sat');
    expect(kinds(computeSuggestions(input({ sites: [s], stageEnteredAt: entered, latestActivityBySite: new Map([['30', act('ghi_chu', 2)]]), ...quiet })).filter((x) => x.kind === 'stage'))).toEqual([]);
    // customer-level activity (no site link) applies only when the customer has exactly one site
    const cust = new Map([['1', act('gui_bao_gia', 2)]]);
    expect(kinds(computeSuggestions(input({ sites: [s], stageEnteredAt: entered, latestActivityByCustomer: cust })))).toEqual(['stage:30:bao_gia']);
    expect(computeSuggestions(input({ sites: [s, site({ id: '31', lifecycleStage: 'van_hanh' })], stageEnteredAt: entered, latestActivityByCustomer: cust })).filter((x) => x.kind === 'stage')).toEqual([]);
  });

  it('never suggests a backward move', () => {
    const s = site({ id: '32', lifecycleStage: 'van_hanh' });
    expect(computeSuggestions(input({ sites: [s], latestActivityBySite: new Map([['32', { type: 'khao_sat', occurredAt: day(1) }]]) }))).toEqual([]);
  });

  it('stuck_stage > 30 days (estimated from createdAt without history); not for a site that has a suggestion; draft excluded', () => {
    const recentAct = new Map([['1', { type: 'ghi_chu' as const, occurredAt: day(1) }]]);
    const r = computeSuggestions(input({ sites: [site({ id: '40', lifecycleStage: 'bao_gia' })], stageEnteredAt: new Map([['40', day(31)]]), latestActivityByCustomer: recentAct }));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: 'stuck:40', kind: 'stuck_stage', days: 31, suggestedActivityType: 'goi_dien', simulated: false });
    expect(computeSuggestions(input({ sites: [site({ id: '40', lifecycleStage: 'bao_gia' })], stageEnteredAt: new Map([['40', day(30)]]), latestActivityByCustomer: recentAct }))).toEqual([]);
    const est = computeSuggestions(input({ sites: [site({ id: '41', lifecycleStage: 'tu_van', createdAt: day(60) })], latestActivityByCustomer: recentAct }));
    expect(est[0].evidence.some((e) => e.value.includes('ước tính'))).toBe(true);
    // draft: nothing, neither stage nor stuck nor customer reminder
    expect(computeSuggestions(input({ sites: [site({ id: '42', isDraft: true, connectionStatus: 'da_ket_noi', createdAt: day(90) })] }))).toEqual([]);
    // suggestion present → no stuck for that site
    const both = computeSuggestions(input({ sites: [site({ id: '43' })], latestSampleBySite: new Map([['43', day(1)]]), stageEnteredAt: new Map([['43', day(90)]]), latestActivityByCustomer: recentAct }));
    expect(kinds(both)).toEqual(['stage:43:van_hanh']);
  });

  it('no_activity > 14 days uses the org clock; later-dated records count as fresh; customerCreatedAt is the fallback', () => {
    const s = site({ id: '50', lifecycleStage: 'tu_van' });
    const stage = new Map([['50', day(5)]]);
    const old = computeSuggestions(input({ sites: [s], stageEnteredAt: stage, latestActivityByCustomer: new Map([['1', { type: 'goi_dien', occurredAt: day(15) }]]) }));
    expect(old).toHaveLength(1);
    expect(old[0]).toMatchObject({ id: 'inactive:1', kind: 'no_activity', days: 15 });
    expect(computeSuggestions(input({ sites: [s], stageEnteredAt: stage, latestActivityByCustomer: new Map([['1', { type: 'goi_dien', occurredAt: day(14) }]]) }))).toEqual([]);
    expect(computeSuggestions(input({ sites: [s], stageEnteredAt: stage, latestActivityByCustomer: new Map([['1', { type: 'goi_dien', occurredAt: day(-400) }]]) }))).toEqual([]);
    expect(computeSuggestions(input({ sites: [s], stageEnteredAt: stage }))[0]).toMatchObject({ kind: 'no_activity', days: 300 });
    // only operating sites → no reminder
    expect(computeSuggestions(input({ sites: [site({ id: '51', lifecycleStage: 'van_hanh' })] }))).toEqual([]);
  });

  it('sorts stage, stuck_stage, no_activity; days descending', () => {
    const r = computeSuggestions(input({
      customers: new Map([['1', { id: '1', name: 'A', code: 'K1', createdAt: day(300) }], ['2', { id: '2', name: 'B', code: 'K2', createdAt: day(300) }]]),
      sites: [site({ id: '60', lifecycleStage: 'van_hanh' }), site({ id: '61', customerId: '2', lifecycleStage: 'khao_sat' }), site({ id: '62', customerId: '2', lifecycleStage: 'bao_gia' })],
      openTicketBySite: new Map([['60', { code: 'T', title: 't', createdAt: day(2), count: 1 }]]),
      stageEnteredAt: new Map([['61', day(40)], ['62', day(50)]]),
    }));
    expect(kinds(r)).toEqual(['stage:60:bao_tri', 'stuck:62', 'stuck:61', 'inactive:2']);
  });
});
