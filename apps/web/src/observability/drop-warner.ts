/**
 * Throttled stderr warning for dropped telemetry (mirrors apps/api/src/observability/log-sink.ts so operators grep one string).
 * Deliberately not through VictoriaLogs (that would feed the failing path); at most one line per `intervalMs`.
 */
export class DropWarner {
  private last = -Infinity;
  private suppressed = 0;
  constructor(private readonly write: (line: string) => void = (l) => { process.stderr.write(l); }, private readonly now: () => number = Date.now, private readonly intervalMs = 60_000) {}
  warn(source: string, count = 1): void {
    try {
      this.suppressed += count;
      const t = this.now();
      if (t - this.last < this.intervalMs) return;
      this.last = t;
      const n = this.suppressed;
      this.suppressed = 0;
      this.write(`[observability] WARN telemetry dropped (${source}): ${n} item(s) since last warning; backend unreachable or slow\n`);
    } catch { /* best effort */ }
  }
}
export const dropWarner = new DropWarner();
