/** Outlined solar-panel grid (lucide has no equivalent); matches lucide's 24px stroke style. */
export function SolarPanelIcon({ size = 24, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3h14l2.5 11h-19z" /><path d="M9.7 3 8.5 14M14.3 3l1.2 11M3.7 8.5h16.6" /><path d="M12 14v4M8 21h8" />
    </svg>
  );
}

/** Crossed wrench and screwdriver (design "Bảo trì"); lucide has no crossed-tools glyph. */
export function ToolsIcon({ size = 24, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5 5 0 0 1-6.6 6.6l-.6.6" /><path d="m12 13-7.5 7.5a1.7 1.7 0 0 1-2.4-2.4L9.6 10.5" />
      <path d="M3 6.2 6.2 3l2.2 2.2L5.2 8.4zM8 7.5l12 12" />
      </svg>
  );
}
