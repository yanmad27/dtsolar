import { formatAlertTypeWithDetail, type AlertDto } from '@dt/shared';

/** "Loại cảnh báo" cell: wraps instead of truncating; `[overflow-wrap:anywhere]` keeps a long unbroken token (device code) inside the column. */
export function AlertTypeCell({ a }: { a: Pick<AlertDto, 'type' | 'detail'> }) {
  const full = formatAlertTypeWithDetail(a.type, a.detail);
  return <span title={full} className="block min-w-0 leading-[1.21] tracking-[-0.015em] [overflow-wrap:anywhere]">{full}</span>;
}
