import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Alert, MaintenanceTicket, RootCauseAnalysis, Severity, TicketStatus, Technician, Tenant, User } from '@helio/domain';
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

export type TicketView = MaintenanceTicket & { plantName?: string; plantSlug?: string };
export const useTickets = () => useQuery({ queryKey: ['tickets'], queryFn: () => api<TicketView[]>('/tickets') });
export const useTechnicians = () => useQuery({ queryKey: ['technicians'], queryFn: () => api<Technician[]>('/technicians') });
export const useCreateTicket = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: { alertId?: string; plantSlug: string; title: string; technicianId?: string; priority?: Severity }) =>
      api<TicketView>('/tickets', { method: 'POST', body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'] }),
  });
};
export const useUpdateTicket = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string; status?: TicketStatus; technicianId?: string; note?: string }) =>
      api<TicketView>(`/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'] }),
  });
};
