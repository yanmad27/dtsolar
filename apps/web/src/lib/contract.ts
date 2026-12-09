// TEMP: replace with @dt/shared at integration. Mirrors /tmp/helio-plan/contract-v1.md.
export type RoleCode = 'OWNER' | 'MANAGER' | 'TECHNICIAN' | 'VIEWER';
export type PermissionCode = string;
export type Severity = 'cao' | 'trung_binh' | 'thap';

export interface UserDto {
  id: string;
  organizationId: string;
  organizationCode: string;
  organizationName: string;
  email: string;
  fullName: string;
  role: RoleCode;
  permissions: PermissionCode[];
}
export interface LoginBody { organizationCode: string; email: string; password: string }
export interface AuthResponse { accessToken: string; expiresIn: number; user: UserDto }
export interface ApiError { statusCode: number; error: string; message: string | string[]; details?: unknown }

export interface AlertDto {
  id: string; plantId: string; severity: Severity; title: string; description: string;
  occurredAt: string; status: 'mo' | 'da_xu_ly'; inverterCode?: string;
  plantName?: string; plantSlug?: string;
}
export interface DashboardData {
  simulated: true;
  today: string;
  kpis: { customers: number; plants: number; capacityMwp: number; openIncidents: number };
  production: { date: string; energyMwh: number; prPercent: number }[];
  totalEnergyMwh: number;
  plantStatus: { hoat_dong: number; giam_hieu_suat: number; su_co: number };
  recentAlerts: AlertDto[];
  aiSuggestion: { alertId: string; plantSlug: string; headline: string; detail: string; recommendation: string };
}
export interface RootCauseAnalysis {
  alertId: string; cause: string; confidencePct: number; explanation: string;
  recommendedActions: string[]; generatedBy: string;
}
