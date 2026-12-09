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
