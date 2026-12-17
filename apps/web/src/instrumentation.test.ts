import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./observability/bootstrap', () => { throw new Error('SDK must not load'); });

import { register } from './instrumentation';

afterEach(() => { vi.unstubAllEnvs(); });

describe('register()', () => {
  it('is a no-op (SDK never imported) when OBSERVABILITY_ENABLED is off or the runtime is not node', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('OBSERVABILITY_ENABLED', '');
    await expect(register()).resolves.toBeUndefined();
    vi.stubEnv('OBSERVABILITY_ENABLED', 'true');
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    await expect(register()).resolves.toBeUndefined();
  });
  it('swallows a failing start when enabled', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('OBSERVABILITY_ENABLED', 'true');
    const w = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    await expect(register()).resolves.toBeUndefined();
    expect(w).toHaveBeenCalled();
    w.mockRestore();
  });
});
