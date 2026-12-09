export type PlantStatus = 'hoat_dong' | 'giam_hieu_suat' | 'su_co';
export type Severity = 'cao' | 'trung_binh' | 'thap';
export type TicketStatus = 'moi_tao' | 'dang_xu_ly' | 'cho_khach_xac_nhan' | 'hoan_thanh';

export interface Tenant { id: string; code: string; name: string }
export interface User { id: string; tenantId: string; email: string; name: string; role: 'admin' | 'engineer' }
export interface Customer { id: string; tenantId: string; name: string; contact: string; phone: string; province: string }
export interface Weather { condition: string; temperatureC: number; irradianceWm2: number; cloudPct: number }
export interface Plant {
  id: string; slug: string; name: string; customerId: string; province: string;
  capacityKwp: number; status: PlantStatus; adapter: string; prPercent: number; weather: Weather;
}
export interface Inverter { id: string; plantId: string; code: string; model: string; status: 'online' | 'offline' | 'warning'; temperatureC: number; powerKw: number }
export interface ProductionPoint { date: string; plantId: string; energyMwh: number; prPercent: number }
export interface IntradayPoint { time: string; powerKw: number; expectedKw: number }
export interface Alert {
  id: string; plantId: string; severity: Severity; title: string; description: string;
  occurredAt: string; status: 'mo' | 'da_xu_ly'; inverterCode?: string;
  /** Additive (D5a): present for real (MySQL) alerts. */
  siteId?: string; fixtureKey?: string | null; dropPercent?: number; simulated?: boolean;
}
export interface RootCauseAnalysis {
  alertId: string; cause: string; confidencePct: number; explanation: string;
  recommendedActions: string[]; generatedBy: string;
}
export interface Technician { id: string; name: string; phone: string; area: string }
export interface MaintenanceTicket {
  id: string; plantId: string; alertId?: string; title: string; status: TicketStatus;
  technicianId?: string; createdAt: string; dueAt: string; severity: Severity; note?: string;
}
export interface SeedData {
  tenant: Tenant; users: User[]; customers: Customer[]; plants: Plant[]; inverters: Inverter[];
  production: ProductionPoint[]; intraday: Record<string, IntradayPoint[]>;
  alerts: Alert[]; tickets: MaintenanceTicket[]; technicians: Technician[];
}

// Transitional demo shapes (in-memory seed, flagged simulated).
export interface DashboardData {
  today: string;
  kpis: { customers: number; plants: number; capacityMwp: number; openIncidents: number };
  production: { date: string; energyMwh: number; prPercent: number }[];
  totalEnergyMwh: number;
  plantStatus: { hoat_dong: number; giam_hieu_suat: number; su_co: number };
  simulated: boolean;
  recentAlerts: (Alert & { plantName?: string; plantSlug?: string })[];
  aiSuggestion: { alertId: string; siteId?: string; /** Additive (D5a). */ analysisId?: string; fixtureKey?: string | null; headline: string; detail: string; recommendation: string } | null;
  /** Additive (D4a). Average PR (%) of `production`; null without telemetry. */
  prAvgPercent?: number | null;
  /** Additive (D4a). Energy of the 7 days before `production` (MWh) for the delta; null without data. */
  totalEnergyPrevMwh?: number | null;
  /** Additive (D4a). Telemetry coverage; `hasData: false` = honest empty state. */
  telemetry?: { hasData: boolean; lastSampleAt: string | null };
  /** Additive (D6a). Ticket counters from MySQL (open = not completed; completedThisWeek from Monday UTC+7). */
  tickets?: { open: number; inProgress: number; overdue: number; completedThisWeek: number };
}
export type TicketView = MaintenanceTicket & { plantName?: string; plantSlug?: string };
export interface CreateTicketBody { alertId?: string; plantSlug: string; title: string; technicianId?: string; priority?: Severity }
export interface UpdateTicketBody { status?: TicketStatus; technicianId?: string; note?: string }
