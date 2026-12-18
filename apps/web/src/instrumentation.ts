/**
 * Next server observability (#393). Runs once per server process. The `NEXT_RUNTIME === 'nodejs'` block is the documented
 * form: the edge bundle drops it, so no OpenTelemetry/http/async_hooks code reaches it. A no-op unless OBSERVABILITY_ENABLED
 * is truthy; failures are swallowed (telemetry must never stop the web server).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    if (!['true', '1', 'yes', 'on'].includes(process.env.OBSERVABILITY_ENABLED?.trim().toLowerCase() ?? '')) return;
    if (process.env.NEXT_PHASE === 'phase-production-build') return; // `next build` also loads this file: no SDK, no export
    try {
      const { startWebObservability } = await import('./observability/bootstrap');
      startWebObservability(process.env);
    } catch (e) {
      process.stderr.write(`observability disabled: ${(e as Error).message}\n`);
    }
  }
}
