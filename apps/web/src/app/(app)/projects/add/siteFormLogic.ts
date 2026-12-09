import { resolveDateText } from '@/core';

/** Parses vi-VN ("1.000,5") or plain ("1000.5") decimals; NaN when not a number. */
export function parseDecimal(text: string): number {
  const t = text.trim();
  if (!t) return NaN;
  const n = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t;
  return /^-?\d+(\.\d+)?$/.test(n) ? Number(n) : NaN;
}

/** Vietnamese error for the visible commissioning-date text (DatePicker emits '' for invalid/partial text), or undefined when empty/valid. */
export const commissioningDateError = (text: string): string | undefined => resolveDateText(text).error;

/** Version token: a response is applied only when its token is still current (any vendor/config change calls `invalidate`). */
export function createTokenGate() {
  let current = 0;
  return {
    begin: () => ++current,
    invalidate: () => { current += 1; },
    isCurrent: (token: number) => token === current,
  };
}
