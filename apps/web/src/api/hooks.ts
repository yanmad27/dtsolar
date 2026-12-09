import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateTicketBody, DashboardData, RootCauseAnalysis, Technician, TicketView, UpdateTicketBody, Tenant, User } from '@helio/domain';
import { api } from './client';

export const login = (b: { tenant: string; email: string; password: string }) =>
  api<{ token: string; user: User; tenant: Tenant }>('/auth/login', { method: 'POST', body: JSON.stringify(b) });
export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<{ user: User; tenant: Tenant }>('/me') });
export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardData>('/dashboard') });
export const useAnalysis = () =>
  useMutation({ mutationFn: (alertId: string) => api<RootCauseAnalysis>(`/alerts/${alertId}/analysis`, { method: 'POST' }) });

export const useTickets = () => useQuery({ queryKey: ['tickets'], queryFn: () => api<TicketView[]>('/tickets') });
export const useTechnicians = () => useQuery({ queryKey: ['technicians'], queryFn: () => api<Technician[]>('/technicians') });
export const useCreateTicket = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: CreateTicketBody) =>
      api<TicketView>('/tickets', { method: 'POST', body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'] }),
  });
};
export const useUpdateTicket = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...b }: { id: string } & UpdateTicketBody) =>
      api<TicketView>(`/tickets/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tickets'] }),
  });
};
