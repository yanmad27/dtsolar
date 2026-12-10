'use client';
import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Columns3, List, Plus } from 'lucide-react';
import { PermissionCode } from '@dt/shared';
import { Button, Can, DateRangePicker, ErrorState, SegmentedControl, presetValue, toApiRange, useShellSearch, vnDateOf, type DateRangeValue } from '@/core';
import { useAuth } from '@/lib/api/auth';
import { CreateTicketModal } from '@/components/maintenance/CreateTicketModal';
import { TicketActions } from '@/components/maintenance/TicketActions';
import { canManageTickets } from '@/components/maintenance/ticketPermissions';
import { TicketDrawer } from './TicketDrawer';
import { MaintenanceBoard } from '@/components/maintenance/MaintenanceBoard';
import { MaintenanceList } from '@/components/maintenance/MaintenanceList';
import { TicketKpis } from '@/components/maintenance/TicketKpis';
import { rangeDays, readView, writeView, type MaintenanceView } from '@/components/maintenance/ticketLogic';
import { useOrgNow, useTicketSummary } from '@/lib/api/hooks';

const SEARCH_PLACEHOLDER = 'Tìm kiếm phiếu bảo trì (mã phiếu, tên công trình, người phụ trách, vấn đề...)';
const VIEWS = [
  { value: 'board' as const, label: 'Bảng Kanban', icon: <Columns3 /> },
  { value: 'list' as const, label: 'Danh sách', icon: <List /> },
];

/** Drawer column: sticky, fills from its top edge to the viewport bottom (own scroll area, footer pinned). */
function DrawerColumn({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number | null>(null);
  useLayoutEffect(() => {
    const fit = () => { const top = ref.current ? Math.max(ref.current.getBoundingClientRect().top, 16) : 16; setH(Math.max(window.innerHeight - top - 16, 360)); };
    fit();
    window.addEventListener('scroll', fit, { passive: true });
    window.addEventListener('resize', fit);
    return () => { window.removeEventListener('scroll', fit); window.removeEventListener('resize', fit); };
  }, []);
  return <div ref={ref} className="sticky top-4 w-[25rem] shrink-0 [&>aside]:rounded-r-none [&>aside]:border-r-0" style={h ? { height: h } : undefined}>{children}</div>;
}

function Maintenance() {
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const [creating, setCreating] = useState(false);
  const { now, error: clockError, refetch: refetchClock } = useOrgNow();
  const [view, setView] = useState<MaintenanceView>('board');
  useEffect(() => setView(readView()), []);
  const [picked, setPicked] = useState<DateRangeValue | null>(null);
  const range = picked ?? (now ? presetValue('7d', now) : null);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  useShellSearch({ placeholder: SEARCH_PLACEHOLDER, label: 'Tìm kiếm phiếu bảo trì', value: search, onChange: setSearch });
  // Selected card: `?ticket=` (from /alerts-analysis) until the user picks another. D6b-2 opens the drawer from the same state.
  const ticketParam = params.get('ticket');
  const [selectedId, setSelectedId] = useState<string | null>(ticketParam);
  // Navigation to another `?ticket=` (or back/forward) re-selects; later card clicks still win until the URL changes again.
  useEffect(() => setSelectedId(ticketParam), [ticketParam]);
  const today = now ? vnDateOf(now) : null;

  const filters = range ? { ...toApiRange(range), q } : null;
  const summary = useTicketSummary(filters && { from: filters.from, to: filters.to });
  const changeView = (v: MaintenanceView) => { setView(v); writeView(v); };

  if (clockError) return <div className="rounded-card border border-line bg-surface"><ErrorState title="Không thể tải thời gian của tổ chức" onRetry={refetchClock} /></div>;
  // Closing also drops `?ticket=` so a reload does not reopen it and the same link can select it again.
  const closeDrawer = () => { setSelectedId(null); if (ticketParam) router.replace('/maintenance'); };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[length:var(--text-page-title)] font-bold leading-tight text-ink">Bảo trì</h1>
        <div className="flex items-center gap-2">
          <SegmentedControl label="Chế độ xem" options={VIEWS} value={view} onChange={changeView} />
          {range && <DateRangePicker value={range} now={now} onChange={(v) => setPicked(v)} />}
          <Can permission={PermissionCode.TICKETS_WRITE}>{canManageTickets(user) && <Button onClick={() => setCreating(true)}><Plus size={16} aria-hidden /> Tạo phiếu bảo trì</Button>}</Can>
        </div>
      </div>
      <div className={`flex items-start gap-3 ${selectedId ? '-mr-6' : ''}`}>
        <div className="min-w-0 flex-1 space-y-5">
          <TicketKpis summary={summary.data} days={range ? rangeDays(range) : 7} thisWeek={!!range && !!today && range.preset === '7d' && range.to === today}
            loading={!range || summary.isPending} error={summary.isError} onRetry={() => void summary.refetch()} compact={!!selectedId} />
          {view === 'board'
            ? <div className="border-t border-[#eef1f5] pt-3.5"><MaintenanceBoard filters={filters} summary={summary.data} today={today} selectedId={selectedId} onOpen={setSelectedId} renderActions={(t) => <TicketActions ticket={t} onOpen={setSelectedId} />} /></div>
            : <MaintenanceList filters={filters} today={today} selectedId={selectedId} onOpen={setSelectedId} />}
        </div>
        {selectedId && <DrawerColumn><TicketDrawer ticketId={selectedId} today={today} onClose={closeDrawer} /></DrawerColumn>}
      </div>
      {creating && <CreateTicketModal open onClose={() => setCreating(false)} onCreated={setSelectedId} />}
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><Maintenance /></Suspense>;
}
