import { Bell } from 'lucide-react';

/** Small "Cần cập nhật" marker for list rows; renders nothing for 0/undefined. Tooltip (title) carries the count. */
export function NeedsUpdateBadge({ count, partial = false }: { count?: number; partial?: boolean }) {
  if (!count) return null;
  const text = `Cần cập nhật: ${count}${partial ? '+' : ''} mục${partial ? ' (hiển thị tối đa 100 đề xuất, số lượng có thể chưa đầy đủ)' : ''}`;
  return <span data-testid="needs-update" title={text} aria-label={text} className="ml-1.5 inline-flex shrink-0 items-center gap-0.5 rounded-full bg-sev-medium-bg px-1.5 py-px text-[11px] font-semibold text-sev-medium"><Bell size={11} aria-hidden="true" />{count}{partial ? '+' : ''}</span>;
}
