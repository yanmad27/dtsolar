import { useMutation, useQuery } from '@tanstack/react-query';
import type { DashboardData, RootCauseAnalysis } from '../contract';
import { api } from './client';

export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: () => api<DashboardData>('/dashboard') });
export const useAnalysis = () =>
  useMutation({ mutationFn: (alertId: string) => api<RootCauseAnalysis>(`/alerts/${alertId}/analysis`, { method: 'POST' }) });
