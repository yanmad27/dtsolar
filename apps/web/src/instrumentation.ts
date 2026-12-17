/**
 * Next server observability (#393). Runs once per server process; a no-op (and no OpenTelemetry package is loaded) unless
 * OBSERVABILITY_ENABLED is truthy. Failures are swallowed: telemetry must never stop the web server.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!['true', '1', 'yes', 'on'].includes(process.env.OBSERVABILITY_ENABLED?.trim().toLowerCase() ?? '')) return;
  try {
    const { startWebObservability } = await import('./observability/bootstrap');
    startWebObservability(process.env);
  } catch (e) {
    process.stderr.write(`observability disabled: ${(e as Error).message}\n`);
  }
}
