import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

describe('api smoke', () => {
  const app = buildApp();
  const login = async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' } });
    return { res, token: res.json().token as string };
  };

  it('rejects bad login and unauthenticated access', async () => {
    const bad = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { tenant: 'DTSOLAR', email: 'x', password: 'y' } });
    expect(bad.statusCode).toBe(401);
    expect((await app.inject({ url: '/api/dashboard' })).statusCode).toBe(401);
  });

  it('logs in and serves dashboard', async () => {
    const { res, token } = await login();
    expect(res.statusCode).toBe(200);
    const d = await app.inject({ url: '/api/dashboard', headers: { authorization: `Bearer ${token}` } });
    const body = d.json();
    expect(body.kpis.plants).toBe(10);
    expect(body.production).toHaveLength(7);
    expect(body.recentAlerts[0].plantName).toBe('NM ĐMT Long An 1');
  });

  it('runs stub AI analysis for the Long An 1 alert', async () => {
    const { token } = await login();
    const r = await app.inject({ method: 'POST', url: '/api/alerts/alert-la1-output-drop/analysis', headers: { authorization: `Bearer ${token}` } });
    expect(r.statusCode).toBe(200);
    expect(r.json().confidencePct).toBeGreaterThan(0);
    expect(r.json().recommendedActions.length).toBeGreaterThan(0);
  });
});
