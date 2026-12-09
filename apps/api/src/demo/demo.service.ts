import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateTicketBody, DashboardData, MaintenanceTicket, RootCauseAnalysis, SeedData, Severity, TicketStatus, TicketView, UpdateTicketBody,
} from '@dt/shared';
import { ROOT_CAUSE_ANALYZER, type RootCauseAnalyzer } from '../ai/root-cause-analyzer';
import type { AuthUser } from '../common/decorators';
import { buildSeed, TODAY } from '../database/seeds/demo-data/seed';

const STATUSES: TicketStatus[] = ['moi_tao', 'dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh'];
const SEVERITIES: Severity[] = ['cao', 'trung_binh', 'thap'];
const DEMO_ORG = 'DTSOLAR';
const dayPlus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Transitional: in-memory demo data (simulated) until plants/alerts/tickets move into MySQL. Belongs to DTSOLAR only. */
@Injectable()
export class DemoService {
  private readonly data: SeedData = buildSeed();
  constructor(@Inject(ROOT_CAUSE_ANALYZER) private readonly analyzer: RootCauseAnalyzer) {}

  private d(u: AuthUser): SeedData {
    if (!u.isDemo || u.organizationCode !== DEMO_ORG) throw new NotFoundException('Không có dữ liệu cho tổ chức này');
    return this.data;
  }
  private plantOf(d: SeedData, id: string) { return d.plants.find((p) => p.id === id); }
  private withPlant<T extends { plantId: string }>(d: SeedData, x: T) {
    const p = this.plantOf(d, x.plantId);
    return { ...x, plantName: p?.name, plantSlug: p?.slug };
  }

  dashboard(u: AuthUser): DashboardData {
    const d = this.d(u);
    const dates = [...new Set(d.production.map((p) => p.date))].sort();
    const daily = dates.map((date) => {
      const all = d.production.filter((p) => p.date === date);
      const rows = all.filter((p) => p.prPercent > 0);
      return { date, energyMwh: r1(all.reduce((s, p) => s + p.energyMwh, 0)), prPercent: r1(rows.reduce((s, p) => s + p.prPercent, 0) / Math.max(1, rows.length)) };
    });
    const count = (s: string) => d.plants.filter((p) => p.status === s).length;
    return {
      today: TODAY,
      simulated: true,
      kpis: {
        customers: d.customers.length, plants: d.plants.length,
        capacityMwp: Math.round(d.plants.reduce((s, p) => s + p.capacityKwp, 0) / 100) / 10,
        openIncidents: d.alerts.filter((a) => a.status === 'mo').length,
      },
      production: daily,
      totalEnergyMwh: r1(daily.reduce((s, x) => s + x.energyMwh, 0)),
      plantStatus: { hoat_dong: count('hoat_dong'), giam_hieu_suat: count('giam_hieu_suat'), su_co: count('su_co') },
      recentAlerts: [...d.alerts].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 4).map((a) => this.withPlant(d, a)),
      aiSuggestion: {
        alertId: 'alert-la1-output-drop', siteId: 'long-an-1', // transitional: demo slug until sites have ids
        headline: 'Công trình NM ĐMT Long An 1 đang có dấu hiệu giảm hiệu suất.',
        detail: 'Sản lượng ngày gần nhất thấp hơn 18,7% so với mức trung bình 7 ngày. Hiệu suất (PR) thấp hơn ngưỡng thông thường.',
        recommendation: 'Kiểm tra, vệ sinh tấm pin và rà soát inverter (đặc biệt INV-02) trong 1–2 ngày tới.',
      },
    };
  }

  customers(u: AuthUser) { return this.d(u).customers; }
  plants(u: AuthUser) { return this.d(u).plants; }
  technicians(u: AuthUser) { return this.d(u).technicians; }
  alerts(u: AuthUser) { const d = this.d(u); return d.alerts.map((a) => this.withPlant(d, a)); }
  tickets(u: AuthUser) { const d = this.d(u); return d.tickets.map((t) => this.withPlant(d, t)); }

  plant(u: AuthUser, slug: string) {
    const d = this.d(u);
    const plant = d.plants.find((p) => p.slug === slug);
    if (!plant) throw new NotFoundException('Không tìm thấy công trình');
    return {
      plant, customer: d.customers.find((c) => c.id === plant.customerId),
      inverters: d.inverters.filter((i) => i.plantId === plant.id), alerts: d.alerts.filter((a) => a.plantId === plant.id),
    };
  }

  timeseries(u: AuthUser, slug: string) {
    const d = this.d(u);
    const plant = d.plants.find((p) => p.slug === slug);
    if (!plant) throw new NotFoundException('Không tìm thấy công trình');
    return { daily: d.production.filter((p) => p.plantId === plant.id), intraday: d.intraday[plant.slug] ?? [] };
  }

  analyze(u: AuthUser, alertId: string): Promise<RootCauseAnalysis> {
    const d = this.d(u);
    const alert = d.alerts.find((a) => a.id === alertId);
    if (!alert) throw new NotFoundException('Không tìm thấy cảnh báo');
    return this.analyzer.analyze(alert, { plant: this.plantOf(d, alert.plantId) });
  }

  createTicket(u: AuthUser, b: Partial<Omit<CreateTicketBody, 'priority'>> & { priority?: string }): TicketView {
    const d = this.d(u);
    const plant = d.plants.find((p) => p.slug === b.plantSlug);
    if (!plant) throw new NotFoundException('Không tìm thấy công trình');
    if (!b.title?.trim()) throw new BadRequestException('Thiếu tiêu đề phiếu');
    const alert = b.alertId ? d.alerts.find((a) => a.id === b.alertId) : undefined;
    if (b.alertId && !alert) throw new NotFoundException('Không tìm thấy cảnh báo');
    if (b.technicianId && !d.technicians.some((t) => t.id === b.technicianId)) throw new NotFoundException('Không tìm thấy kỹ thuật viên');
    if (b.priority && !SEVERITIES.includes(b.priority as Severity)) throw new BadRequestException('Mức ưu tiên không hợp lệ');
    const ticket: MaintenanceTicket = {
      id: `tk-${String(d.tickets.length + 1).padStart(3, '0')}`, plantId: plant.id, alertId: alert?.id,
      title: b.title.trim(), status: 'moi_tao', technicianId: b.technicianId,
      createdAt: `${TODAY}T09:00:00+07:00`, dueAt: dayPlus(TODAY, 2),
      severity: (b.priority as Severity | undefined) ?? alert?.severity ?? 'trung_binh',
    };
    d.tickets.push(ticket);
    return this.withPlant(d, ticket);
  }

  updateTicket(u: AuthUser, id: string, b: Omit<UpdateTicketBody, 'status'> & { status?: string }): TicketView {
    const d = this.d(u);
    const t = d.tickets.find((x) => x.id === id);
    if (!t) throw new NotFoundException('Không tìm thấy phiếu bảo trì');
    if (b.status !== undefined && !STATUSES.includes(b.status as TicketStatus)) throw new BadRequestException('Trạng thái không hợp lệ');
    if (b.technicianId !== undefined && !d.technicians.some((x) => x.id === b.technicianId)) throw new NotFoundException('Không tìm thấy kỹ thuật viên');
    if (b.status !== undefined) t.status = b.status as TicketStatus;
    if (b.technicianId !== undefined) t.technicianId = b.technicianId;
    if (b.note !== undefined) t.note = b.note;
    return this.withPlant(d, t);
  }
}
