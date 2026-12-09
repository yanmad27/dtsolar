// e2e must not trip the auth throttle even if .env.example (AUTH_THROTTLE_LIMIT=10) was copied to .env.
// Tests that need a low limit (throttle.e2e-spec.ts) set it explicitly before booting the app.
process.env.AUTH_THROTTLE_LIMIT = '1000';
process.env.LOG_LEVEL ??= 'error'; // keep jest output readable; logging.spec sets its own sink
