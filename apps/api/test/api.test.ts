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

  it('creates a ticket from an alert, assigns, completes; rejects invalid status', async () => {
    const { token } = await login();
    const headers = { authorization: `Bearer ${token}` };
    const c = await app.inject({ method: 'POST', url: '/api/tickets', headers, payload: { alertId: 'alert-la1-output-drop', plantSlug: 'long-an-1', title: 'Kiểm tra INV-02' } });
    expect(c.statusCode).toBe(201);
    const t = c.json();
    expect(t.status).toBe('moi_tao');
    expect(t.alertId).toBe('alert-la1-output-drop');
    expect(t.plantSlug).toBe('long-an-1');
    const a = await app.inject({ method: 'PATCH', url: `/api/tickets/${t.id}`, headers, payload: { technicianId: 'tech-1', status: 'dang_xu_ly', note: 'Đã nhận việc' } });
    expect(a.json()).toMatchObject({ technicianId: 'tech-1', status: 'dang_xu_ly', note: 'Đã nhận việc' });
    const d = await app.inject({ method: 'PATCH', url: `/api/tickets/${t.id}`, headers, payload: { status: 'hoan_thanh' } });
    expect(d.json().status).toBe('hoan_thanh');
    const list = await app.inject({ url: '/api/tickets', headers });
    expect(list.json().find((x: { id: string }) => x.id === t.id).status).toBe('hoan_thanh');
    expect((await app.inject({ method: 'PATCH', url: `/api/tickets/${t.id}`, headers, payload: { status: 'bogus' } })).statusCode).toBe(400);
    expect((await app.inject({ method: 'PATCH', url: '/api/tickets/nope', headers, payload: { status: 'moi_tao' } })).statusCode).toBe(404);
  });
});
