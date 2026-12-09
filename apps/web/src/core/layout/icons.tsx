/** Outlined solar-panel grid (lucide has no equivalent); matches lucide's 24px stroke style. */
export function SolarPanelIcon({ size = 24, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 3h14l2.5 11h-19z" /><path d="M9.7 3 8.5 14M14.3 3l1.2 11M3.7 8.5h16.6" /><path d="M12 14v4M8 21h8" />
    </svg>
  );
}
