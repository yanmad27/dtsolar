/**
 * Observability entry point (#302). `main.ts` and `worker.ts` import this FIRST so the OpenTelemetry instrumentations can
 * patch http/express/pg/ioredis before Nest loads them. With OBSERVABILITY_ENABLED unset/false it does nothing and the
 * OpenTelemetry packages are never required (no overhead). A failing start is swallowed: telemetry must not stop the app.
 */
import { loadEnv, readObservabilityEnv } from './config/env';
import { roleOf } from './observability/role';

loadEnv();
const env = readObservabilityEnv();
if (env.enabled) {
  try {
    const role = roleOf(process.argv[1]);
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose: nothing OTel is loaded when disabled
    (require('./observability/bootstrap') as typeof import('./observability/bootstrap')).startObservability(role, env);
  } catch (e) {
    process.stderr.write(`observability disabled: ${(e as Error).message}\n`);
  }
}
