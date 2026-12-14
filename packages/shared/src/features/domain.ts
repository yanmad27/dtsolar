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
  production: { date: string; energyMwh: number; prPercent: number | null }[];
  totalEnergyMwh: number;
  plantStatus: { hoat_dong: number; giam_hieu_suat: number; su_co: number };
  simulated: boolean;
  recentAlerts: (Alert & { plantName?: string; plantSlug?: string })[];
  aiSuggestion: { alertId: string; siteId?: string; /** Additive (D5a). */ analysisId?: string; fixtureKey?: string | null; headline: string; detail: string; recommendation: string; /** Additive (F5). */ siteName?: string; authored?: boolean } | null;
  /** Additive (D4a). Average PR (%) of `production`; null without telemetry. */
  prAvgPercent?: number | null;
  /** Additive (D4a). Energy of the 7 days before `production` (MWh) for the delta; null without data. */
  totalEnergyPrevMwh?: number | null;
  /** Additive (D4a). Telemetry coverage; `hasData: false` = honest empty state. */
  telemetry?: { hasData: boolean; lastSampleAt: string | null };
  /** Additive (D6a). Ticket counters from MySQL (open = not completed; completedThisWeek from Monday UTC+7). */
  tickets?: { open: number; inProgress: number; overdue: number; completedThisWeek: number };
  /** Additive (F5). The resolved window: `[from, to)` UTC instants (VN midnights) and the start of the previous window of the same length (it ends at `from`). */
  range?: { from: string; to: string; previousFrom: string };
  /** Additive (F5). Same figures at the end of the previous window (snapshots) / over it (production). */
  previous?: { kpis: { customers: number; plants: number; capacityMwp: number; openIncidents: number }; totalEnergyMwh: number | null; prAvgPercent: number | null };
  /** Additive (F5). `totalEnergyMwh` vs `previous.totalEnergyMwh`, in %; null without a previous total. */
  totalEnergyDeltaPct?: number | null;
  /** Additive (F5). Donut legend percent labels per status ("82,3"); authored (S2) on the default demo window, else computed. */
  plantStatusLabels?: { hoat_dong: string; giam_hieu_suat: string; su_co: string };
  /** Additive (F5). Which figures/blocks came from authored summaries (R2); all false outside a demo org's default window. */
  authored?: { openIncidentsPrevious: boolean; production: boolean; plantStatusLabels: boolean; aiSuggestion: boolean };
}
export type TicketView = MaintenanceTicket & { plantName?: string; plantSlug?: string };
export interface CreateTicketBody { alertId?: string; plantSlug: string; title: string; technicianId?: string; priority?: Severity }
export interface UpdateTicketBody { status?: TicketStatus; technicianId?: string; note?: string }
