import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateTicketBody, MaintenanceTicket, SeedData, Severity, TicketStatus, TicketView, UpdateTicketBody,
} from '@dt/shared';
import type { AuthUser } from '../common/decorators';
import { buildSeed, TODAY } from '../database/seeds/demo-data/seed';

const STATUSES: TicketStatus[] = ['moi_tao', 'dang_xu_ly', 'cho_khach_xac_nhan', 'hoan_thanh'];
const SEVERITIES: Severity[] = ['cao', 'trung_binh', 'thap'];
const DEMO_ORG = 'DTSOLAR';
const dayPlus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Transitional: in-memory demo data (simulated) until plants/alerts/tickets move into MySQL. Belongs to DTSOLAR only. */
@Injectable()
export class DemoService {
  private readonly data: SeedData = buildSeed();

  private d(u: AuthUser): SeedData {
    if (!u.isDemo || u.organizationCode !== DEMO_ORG) throw new NotFoundException('Không có dữ liệu cho tổ chức này');
    return this.data;
  }
  private plantOf(d: SeedData, id: string) { return d.plants.find((p) => p.id === id); }
  private withPlant<T extends { plantId: string }>(d: SeedData, x: T) {
    const p = this.plantOf(d, x.plantId);
    return { ...x, plantName: p?.name, plantSlug: p?.slug };
  }

  technicians(u: AuthUser) { return this.d(u).technicians; }
  tickets(u: AuthUser) { const d = this.d(u); return d.tickets.map((t) => this.withPlant(d, t)); }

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
