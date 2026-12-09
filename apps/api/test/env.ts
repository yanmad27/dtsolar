// e2e must not trip the auth throttle even if .env.example (AUTH_THROTTLE_LIMIT=10) was copied to .env.
// Tests that need a low limit (throttle.e2e-spec.ts) set it explicitly before booting the app.
process.env.AUTH_THROTTLE_LIMIT = '1000';
process.env.LOG_LEVEL ??= 'error'; // keep jest output readable; logging.spec sets its own sink
// Unique BullMQ prefix + realtime channel per test file (setupFiles runs once per file): no job or event can reach
// another jest process, another worktree's dev worker, or a parallel lane on the shared Redis.
process.env.QUEUE_PREFIX = `jest-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

// #112: every e2e spec starts its app with `await app.listen(0, '127.0.0.1')`. supertest's own per-request `listen(0)` binds the
// dual-stack wildcard [::]:<port> while clients connect to 127.0.0.1:<port>; on macOS another process's 127.0.0.1:<port> listener
// outranks that wildcard bind, so the request reached a stranger (407 from a local proxy, 401 from another API). A server that is
// already listening on loopback is reused by supertest as is.
