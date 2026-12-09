'use client';
import { useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import type { MonitoringRange } from '@dt/shared';
import { Button, DatePicker } from '@/core';
import { shiftDate } from './helpers';

/**
 * Date picker + prev/next. `committed` is the ISO date used for the API; the picker keeps its own draft so
 * partial typing (which core DatePicker reports as '') never resets the text. Only a complete valid date is committed.
 */
export function DateField({ committed, range, onCommit }: { committed: string; range: MonitoringRange; onCommit: (iso: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const step = (delta: 1 | -1) => { setDraft(null); onCommit(shiftDate(committed, range, delta)); };
  return (
    <div className="flex items-end gap-2">
      <Button variant="secondary" aria-label="Kỳ trước" onClick={() => step(-1)}><ChevronLeft size={16} /></Button>
      <DatePicker id="monitoring-date" label="Ngày" leadingIcon={<CalendarDays />} triggerInField value={draft ?? committed}
        onChange={(v) => { setDraft(v); if (v) onCommit(v); }} />
      <Button variant="secondary" aria-label="Kỳ sau" onClick={() => step(1)}><ChevronRight size={16} /></Button>
    </div>
  );
}
