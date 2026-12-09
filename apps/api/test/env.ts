// e2e must not trip the auth throttle even if .env.example (AUTH_THROTTLE_LIMIT=10) was copied to .env.
// Tests that need a low limit (throttle.e2e-spec.ts) set it explicitly before booting the app.
process.env.AUTH_THROTTLE_LIMIT = '1000';
process.env.LOG_LEVEL ??= 'error'; // keep jest output readable; logging.spec sets its own sink
// Unique BullMQ prefix + realtime channel per test file (setupFiles runs once per file): no job or event can reach
// another jest process, another worktree's dev worker, or a parallel lane on the shared Redis.
process.env.QUEUE_PREFIX = `jest-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

// Flake fix (#112). supertest / app.listen(0) without a host binds the dual-stack wildcard `[::]:<port>`, but every client in the
// suite connects to 127.0.0.1:<port>. On macOS a loopback-specific listener of ANOTHER process on the same port (any agent's proxy
// or dev server living in the ephemeral range) outranks the wildcard, so the request is answered by that stranger (407 from a local
// proxy, 401 from another API) instead of by the app under test. Binding the test servers to 127.0.0.1 makes the kernel pick a port
// that is free on that address and makes the app the only listener there.
// supertest reads server.address().port synchronously after listen(0), and net's listen(port, host) resolves the host
// asynchronously, so the loopback bind is done with a pre-bound TCP handle (synchronous). Falls back to the stock behaviour if the
// binding is unavailable.
/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-explicit-any */
const net = require('node:net') as typeof import('node:net');
const realListen = net.Server.prototype.listen;
function loopbackHandle(): unknown {
  try {
    const w = process.emitWarning;
    process.emitWarning = () => undefined; // process.binding is deprecated; keep jest output clean
    try {
      const { TCP, constants } = (process as any).binding('tcp_wrap');
      const h = new TCP(constants.SERVER);
      return h.bind('127.0.0.1', 0) === 0 ? h : undefined;
    } finally { process.emitWarning = w; }
  } catch { return undefined; }
}
net.Server.prototype.listen = function patchedListen(this: import('node:net').Server, ...args: unknown[]) {
  if (args[0] === 0 && (args.length === 1 || typeof args[1] === 'function')) {
    const h = loopbackHandle();
    if (h) { const cb = args[1]; return (realListen as any).call(this, h, ...(cb ? [cb] : [])); }
  }
  return (realListen as any).apply(this, args);
} as typeof net.Server.prototype.listen;
