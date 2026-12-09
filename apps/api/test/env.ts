// Loose auth throttle for the main e2e suite; throttle.e2e-spec.ts lowers it.
process.env.AUTH_THROTTLE_LIMIT ??= '1000';
