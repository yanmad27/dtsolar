'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Columns3, List, Plus } from 'lucide-react';
import { Button, DateRangePicker, SegmentedControl, presetValue, toApiRange, useShellSearch, vnDateOf, type DateRangeValue } from '@/core';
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

function Maintenance() {
  const params = useSearchParams();
  const { now } = useOrgNow();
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[length:var(--text-page-title)] font-bold leading-tight text-ink">Bảo trì</h1>
        <div className="flex items-center gap-2">
          <SegmentedControl label="Chế độ xem" options={VIEWS} value={view} onChange={changeView} />
          {range && <DateRangePicker value={range} now={now} onChange={(v) => setPicked(v)} />}
          <Button onClick={() => { /* D6b-3: open the create form */ }}><Plus size={16} aria-hidden /> Tạo phiếu bảo trì</Button>
        </div>
      </div>
      <div className="flex items-start gap-5">
        <div className="min-w-0 flex-1 space-y-5">
          <TicketKpis summary={summary.data} days={range ? rangeDays(range) : 7} thisWeek={!!range && !!today && range.preset === '7d' && range.to === today}
            loading={!range || summary.isPending} error={summary.isError} onRetry={() => void summary.refetch()} compact={!!selectedId} />
          {view === 'board'
            ? <MaintenanceBoard filters={filters} summary={summary.data} today={today} selectedId={selectedId} onOpen={setSelectedId} />
            : <MaintenanceList filters={filters} today={today} selectedId={selectedId} onOpen={setSelectedId} />}
        </div>
        {selectedId && <div className="sticky top-4 w-[21rem] shrink-0"><TicketDrawer ticketId={selectedId} today={today} onClose={() => setSelectedId(null)} /></div>}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><Maintenance /></Suspense>;
}
