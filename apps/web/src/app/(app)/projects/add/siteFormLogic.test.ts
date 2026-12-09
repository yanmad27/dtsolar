import { describe, expect, it } from 'vitest';
import { commissioningDateError, createTokenGate, parseDecimal } from './siteFormLogic';

describe('commissioningDateError', () => {
  it('accepts empty and valid dates', () => {
    expect(commissioningDateError('')).toBeUndefined();
    expect(commissioningDateError('20/01/2025')).toBeUndefined();
  });
  it('rejects impossible and incomplete dates', () => {
    expect(commissioningDateError('31/02/2026')).toBeTruthy();
    expect(commissioningDateError('20/01')).toBeTruthy();
  });
});

describe('createTokenGate', () => {
  it('drops a response started before a config change', () => {
    const gate = createTokenGate();
    const t = gate.begin();
    expect(gate.isCurrent(t)).toBe(true);
    gate.invalidate();
    expect(gate.isCurrent(t)).toBe(false);
    expect(gate.isCurrent(gate.begin())).toBe(true);
  });
  it('a newer test supersedes an older one', () => {
    const gate = createTokenGate();
    const a = gate.begin();
    const b = gate.begin();
    expect(gate.isCurrent(a)).toBe(false);
    expect(gate.isCurrent(b)).toBe(true);
  });
});

describe('parseDecimal', () => {
  it('parses vi-VN and plain numbers', () => {
    expect(parseDecimal('1.250,5')).toBe(1250.5);
    expect(parseDecimal('1.000')).toBe(1000);
    expect(parseDecimal('10.5')).toBe(10.5);
    expect(parseDecimal('abc')).toBeNaN();
  });
});

import { buildDraftBody, deriveChecklist, deriveProvince, validateSite, DEFAULTS, type FormValues } from './siteFormLogic';

const full: FormValues = {
  customerId: '1', name: DEFAULTS.name, code: '', address: DEFAULTS.address, systemType: 'ap_mai', capacity: DEFAULTS.capacity, date: '2025-01-20',
  vendor: 'huawei_fusionsolar', inverterCount: '10', connectionStatus: 'da_ket_noi', notes: DEFAULTS.notes, lat: '10.6', lng: '106.4', stage: 'van_hanh',
};

describe('deriveChecklist', () => {
  const base = { customerId: '1', address: DEFAULTS.address, capacity: '1.000,00', devices: [], connectionTested: false, docsReady: false };
  it('shows 3/6 for the design defaults', () => {
    const items = deriveChecklist(base);
    expect(items).toHaveLength(6);
    expect(items.filter((i) => i.checked).map((i) => i.id)).toEqual(['customer', 'address', 'capacity']);
  });
  it('checks inverter once every row has model and serial, and connection once tested', () => {
    expect(deriveChecklist({ ...base, devices: [{ model: 'A', serial: '' }] }).find((i) => i.id === 'inverter')?.checked).toBe(false);
    const items = deriveChecklist({ ...base, devices: [{ model: 'A', serial: 'S1' }], connectionTested: true });
    expect(items.filter((i) => i.checked)).toHaveLength(5);
  });
  it('unchecks when fields are cleared', () => {
    expect(deriveChecklist({ ...base, customerId: '', address: ' ', capacity: '0' }).some((i) => i.checked)).toBe(false);
  });
});

describe('validateSite', () => {
  it('accepts the defaults', () => expect(validateSite(full, false)).toEqual({}));
  it('requires every starred field on full save', () => {
    const e = validateSite({ ...full, customerId: '', name: '', date: '', address: '', systemType: '', capacity: '', vendor: '', inverterCount: '' }, false);
    expect(Object.keys(e).sort()).toEqual(['address', 'capacity', 'customerId', 'date', 'inverterCount', 'name', 'systemType', 'vendor']);
  });
  it('rejects an empty date on full save but not on draft', () => {
    expect(validateSite({ ...full, date: '' }, false).date).toBeTruthy();
    expect(validateSite({ ...full, date: '' }, true).date).toBeUndefined();
  });
  it('draft needs only customer and name', () => {
    expect(validateSite({ ...full, address: '', systemType: '', capacity: '', vendor: '', inverterCount: '' }, true)).toEqual({});
    expect(Object.keys(validateSite({ ...full, customerId: '', name: '' }, true)).sort()).toEqual(['customerId', 'name']);
  });
  it('rejects bad formats even for drafts, and notes over 500', () => {
    const e = validateSite({ ...full, capacity: '-5', inverterCount: '2,5', lat: '99', notes: 'x'.repeat(501) }, true);
    expect(Object.keys(e).sort()).toEqual(['capacity', 'inverterCount', 'latitude', 'notes']);
  });
});

describe('buildDraftBody / deriveProvince', () => {
  it('sends only filled fields plus customer and name', () => {
    const b = buildDraftBody({ ...full, address: '', systemType: '', capacity: '', vendor: '', inverterCount: '', notes: '', date: '', lat: '', lng: '' });
    expect(b).toEqual({ customerId: '1', name: DEFAULTS.name, connectionStatus: 'da_ket_noi', lifecycleStage: 'van_hanh' });
  });
  it('parses vi-VN capacity and derives province', () => {
    const b = buildDraftBody(full);
    expect(b).toMatchObject({ capacityKwp: 1000, inverterCount: 10, province: 'Long An', connectorVendor: 'huawei_fusionsolar' });
    expect(deriveProvince('')).toBeNull();
  });
});
