import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AlertTypeCell } from './AlertTypeCell';

describe('AlertTypeCell', () => {
  it('keeps the full text with a title and a wrapping class for a 60-char unbroken device code', () => {
    const deviceCode = 'INV'.padEnd(60, 'X');
    const out = renderToStaticMarkup(<AlertTypeCell a={{ type: 'inverter_offline', detail: { type: 'inverter_offline', deviceCode, durationMinutes: 20 } }} />);
    expect(out).toContain(deviceCode);
    expect(out).toContain('title="');
    expect(out).toContain('[overflow-wrap:anywhere]');
    expect(out).not.toContain('truncate');
  });
});
