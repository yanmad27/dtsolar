import { useMutation, useQuery } from '@tanstack/react-query';
import type { Alert, RootCauseAnalysis, Tenant, User } from '@helio/domain';
import { api } from './client';

export interface DashboardData {
  today: string;
  kpis: { customers: number; plants: number; capacityMwp: number; openIncidents: number };
  production: { date: string; energyMwh: number; prPercent: number }[];
  totalEnergyMwh: number;
  plantStatus: { hoat_dong: number; giam_hieu_suat: number; su_co: number };
  recentAlerts: (Alert & { plantName?: string })[];
  aiSuggestion: { alertId: string; plantSlug: string; headline: string; detail: string; recommendation: string };
}

export const login = (b: { tenant: string; email: string; password: string }) =>
  api<{ token: string; user: User; tenant: Tenant }>('/auth/login', { method: 'POST', body: JSON.stringify(b) });
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<{ user: User; tenant: Tenant }>('/me') });
export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardData>('/dashboard') });
export const useAnalysis = () =>
  useMutation({ mutationFn: (alertId: string) => api<RootCauseAnalysis>(`/alerts/${alertId}/analysis`, { method: 'POST' }) });
