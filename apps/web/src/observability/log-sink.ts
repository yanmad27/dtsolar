import { dropWarner, type DropWarner } from './drop-warner';

/** Bounded, best-effort VictoriaLogs shipper (same behaviour as apps/api log-sink): never blocks, never throws, drops on failure. */
export class VictoriaLogsSink {
  private queue: string[] = [];
  private inFlight?: Promise<void>;
  private timer?: NodeJS.Timeout;
  dropped = 0;
  constructor(
    private readonly opts: { url: string; timeoutMs: number; queueMax: number },
    private readonly send: (url: string, init: RequestInit) => Promise<{ ok: boolean }> = (u, i) => fetch(u, i),
    private readonly warner: DropWarner = dropWarner,
  ) {}

  push(line: Record<string, unknown>): void {
    try {
      this.queue.push(JSON.stringify(line));
      if (this.queue.length > this.opts.queueMax) { const n = this.queue.length - this.opts.queueMax; this.dropped += n; this.warner.warn('victorialogs queue full', n); this.queue.splice(0, this.queue.length - this.opts.queueMax); }
      if (!this.inFlight && !this.timer) { this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, 1000); this.timer.unref(); }
    } catch { /* never break the request path */ }
  }

  flush(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.queue.length) return Promise.resolve();
    const batch = this.queue.splice(0, 200);
    const url = `${this.opts.url}/insert/jsonline?_stream_fields=service&_msg_field=_msg&_time_field=_time`;
    this.inFlight = (async () => {
      try {
        const res = await this.send(url, { method: 'POST', body: `${batch.join('\n')}\n`, headers: { 'content-type': 'application/stream+json' }, signal: AbortSignal.timeout(this.opts.timeoutMs) });
        if (!res.ok) { this.dropped += batch.length; this.warner.warn('victorialogs', batch.length); }
      } catch { this.dropped += batch.length; this.warner.warn('victorialogs', batch.length); }
    })().finally(() => { this.inFlight = undefined; if (this.queue.length && !this.timer) { this.timer = setTimeout(() => { this.timer = undefined; void this.flush(); }, 1000); this.timer.unref(); } });
    return this.inFlight;
  }
}
