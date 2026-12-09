'use client';
import { useQuery } from '@tanstack/react-query';
import type { MeDto } from '@dt/shared';
import { api } from '@/lib/api/client';

/**
 * R5: the demo org carries ONE org-level "mô phỏng" marker (tenant dropdown / landing / login), so per-widget badges are
 * hidden for it. `demoNow` comes from `GET /auth/me` (P0); until that field ships it is absent and badges stay visible.
 */
export function useIsDemoOrg(): boolean {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api<MeDto>('/auth/me'), staleTime: 60_000 });
  return ((q.data as (MeDto & { demoNow?: string | null }) | undefined)?.demoNow ?? null) !== null;
}
