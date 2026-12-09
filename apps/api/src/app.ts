import Fastify, { type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import {
  buildSeed, StubRootCauseAnalyzer, TODAY,
  type CreateTicketBody, type DashboardData, type MaintenanceTicket, type TicketView, type UpdateTicketBody, type RootCauseAnalyzer, type SeedData, type Severity, type TicketStatus,
} from '@helio/domain';

const STATUSES: TicketStatus[] = ['moi_tao', 'dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh'];
const SEVERITIES: Severity[] = ['cao', 'trung_binh', 'thap'];
const dayPlus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// Documented demo credentials (not secrets).
const DEMO = { tenant: 'DTSOLAR', email: 'admin@dtsolar.vn', password: 'demo123' };
const TOKEN = 'demo-token-dtsolar';

export function buildApp(opts: FastifyServerOptions = {}, analyzer: RootCauseAnalyzer = new StubRootCauseAnalyzer()) {
  const app = Fastify(opts);
  const data: SeedData = buildSeed();
  void app.register(cors, { origin: true });

  app.get('/api/health', async () => ({ status: 'ok' }));

  app.post<{ Body: { tenant?: string; email?: string; password?: string } }>('/api/auth/login', async (req, reply) => {
    const b = req.body ?? {};
    if (b.tenant?.toUpperCase() !== DEMO.tenant || b.email !== DEMO.email || b.password !== DEMO.password) {
      return reply.code(401).send({ error: 'Thông tin đăng nhập không đúng' });
    }
    return { token: TOKEN, user: data.users[0], tenant: data.tenant };
  });

  app.register(async (r) => {
    r.addHook('onRequest', async (req, reply) => {
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        return reply.code(401).send({ error: 'Chưa đăng nhập' });
      }
    });

    const plantOf = (id: string) => data.plants.find((p) => p.id === id);
    const withPlant = <T extends { plantId: string }>(x: T) => ({ ...x, plantName: plantOf(x.plantId)?.name, plantSlug: plantOf(x.plantId)?.slug });

    r.get('/me', async () => ({ user: data.users[0], tenant: data.tenant }));

    r.get('/dashboard', async (): Promise<DashboardData> => {
      const mwh = (date: string) => data.production.filter((p) => p.date === date);
      const dates = [...new Set(data.production.map((p) => p.date))].sort();
      const daily = dates.map((date) => {
        const rows = mwh(date).filter((p) => p.prPercent > 0);
        return {
          date,
          energyMwh: Math.round(mwh(date).reduce((s, p) => s + p.energyMwh, 0) * 10) / 10,
          prPercent: Math.round((rows.reduce((s, p) => s + p.prPercent, 0) / Math.max(1, rows.length)) * 10) / 10,
        };
      });
      const count = (s: string) => data.plants.filter((p) => p.status === s).length;
      const alertsOpen = data.alerts.filter((a) => a.status === 'mo');
      return {
        today: TODAY,
        kpis: {
          customers: data.customers.length,
          plants: data.plants.length,
          capacityMwp: Math.round(data.plants.reduce((s, p) => s + p.capacityKwp, 0) / 100) / 10,
          openIncidents: alertsOpen.length,
        },
        production: daily,
        totalEnergyMwh: Math.round(daily.reduce((s, d) => s + d.energyMwh, 0) * 10) / 10,
        plantStatus: { hoat_dong: count('hoat_dong'), giam_hieu_suat: count('giam_hieu_suat'), su_co: count('su_co') },
        recentAlerts: [...data.alerts].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 4).map(withPlant),
        aiSuggestion: {
          alertId: 'alert-la1-output-drop',
          plantSlug: 'long-an-1',
          headline: 'Công trình NM ĐMT Long An 1 đang có dấu hiệu giảm hiệu suất.',
          detail: 'Sản lượng ngày gần nhất thấp hơn 18,7% so với mức trung bình 7 ngày. Hiệu suất (PR) thấp hơn ngưỡng thông thường.',
          recommendation: 'Kiểm tra, vệ sinh tấm pin và rà soát inverter (đặc biệt INV-02) trong 1–2 ngày tới.',
        },
      };
    });

    r.get('/customers', async () => data.customers);
    r.get('/plants', async () => data.plants);
    r.get<{ Params: { slug: string } }>('/plants/:slug', async (req, reply) => {
      const plant = data.plants.find((p) => p.slug === req.params.slug);
      if (!plant) return reply.code(404).send({ error: 'Không tìm thấy công trình' });
      return {
        plant,
        customer: data.customers.find((c) => c.id === plant.customerId),
        inverters: data.inverters.filter((i) => i.plantId === plant.id),
        alerts: data.alerts.filter((a) => a.plantId === plant.id),
      };
    });
    r.get<{ Params: { slug: string } }>('/plants/:slug/timeseries', async (req, reply) => {
      const plant = data.plants.find((p) => p.slug === req.params.slug);
      if (!plant) return reply.code(404).send({ error: 'Không tìm thấy công trình' });
      return {
        daily: data.production.filter((p) => p.plantId === plant.id),
        intraday: data.intraday[plant.slug] ?? [],
      };
    });
    r.get('/alerts', async () => data.alerts.map(withPlant));
    r.post<{ Params: { id: string } }>('/alerts/:id/analysis', async (req, reply) => {
      const alert = data.alerts.find((a) => a.id === req.params.id);
      if (!alert) return reply.code(404).send({ error: 'Không tìm thấy cảnh báo' });
      return analyzer.analyze(alert, { plant: plantOf(alert.plantId) });
    });
    r.get('/tickets', async () => data.tickets.map(withPlant));
    r.post<{ Body: Partial<Omit<CreateTicketBody, 'priority'>> & { priority?: string } }>('/tickets', async (req, reply) => {
      const b = req.body ?? {};
      const plant = data.plants.find((p) => p.slug === b.plantSlug);
      if (!plant) return reply.code(404).send({ error: 'Không tìm thấy công trình' });
      if (!b.title?.trim()) return reply.code(400).send({ error: 'Thiếu tiêu đề phiếu' });
      const alert = b.alertId ? data.alerts.find((a) => a.id === b.alertId) : undefined;
      if (b.alertId && !alert) return reply.code(404).send({ error: 'Không tìm thấy cảnh báo' });
      if (b.technicianId && !data.technicians.some((t) => t.id === b.technicianId)) return reply.code(404).send({ error: 'Không tìm thấy kỹ thuật viên' });
      if (b.priority && !SEVERITIES.includes(b.priority as Severity)) return reply.code(400).send({ error: 'Mức ưu tiên không hợp lệ' });
      const ticket: MaintenanceTicket = {
        id: `tk-${String(data.tickets.length + 1).padStart(3, '0')}`,
        plantId: plant.id, alertId: alert?.id, title: b.title.trim(), status: 'moi_tao',
        technicianId: b.technicianId, createdAt: `${TODAY}T09:00:00+07:00`, dueAt: dayPlus(TODAY, 2),
        severity: (b.priority as Severity | undefined) ?? alert?.severity ?? 'trung_binh',
      };
      data.tickets.push(ticket);
      return reply.code(201).send(withPlant(ticket) satisfies TicketView);
    });
    r.patch<{ Params: { id: string }; Body: Omit<UpdateTicketBody, 'status'> & { status?: string } }>('/tickets/:id', async (req, reply) => {
      const t = data.tickets.find((x) => x.id === req.params.id);
      if (!t) return reply.code(404).send({ error: 'Không tìm thấy phiếu bảo trì' });
      const b = req.body ?? {};
      if (b.status !== undefined && !STATUSES.includes(b.status as TicketStatus)) return reply.code(400).send({ error: 'Trạng thái không hợp lệ' });
      if (b.technicianId !== undefined && !data.technicians.some((x) => x.id === b.technicianId)) return reply.code(404).send({ error: 'Không tìm thấy kỹ thuật viên' });
      if (b.status !== undefined) t.status = b.status as TicketStatus;
      if (b.technicianId !== undefined) t.technicianId = b.technicianId;
      if (b.note !== undefined) t.note = b.note;
      return withPlant(t);
    });
    r.get('/technicians', async () => data.technicians);
  }, { prefix: '/api' });

  return app;
}
