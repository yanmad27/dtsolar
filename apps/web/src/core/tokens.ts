/** TS mirror of tokens.css for non-CSS consumers (charts, inline styles). */
export const colors = {
  brand: '#16a34a',
  brandDark: '#0f3d30',
  brandDarker: '#0b2e24',
  severity: { high: '#dc2626', medium: '#ea580c', low: '#2563eb' },
  ink: '#1e293b',
  muted: '#64748b',
  line: '#e2e8f0',
} as const;

/** Design-scale metrics at 1448 px (issue #122); mirrors tokens.css. */
export const scale = { pageTitle: 32, cardTitle: 20, body: 15, label: 15, inputHeight: 40, buttonHeight: 42, cardPadding: 20, gridGap: 12, sidebarPitch: 52 } as const;
