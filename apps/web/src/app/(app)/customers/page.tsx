'use client';
import { useEffect, useState } from 'react';
import { Building2, ChevronLeft, ChevronRight, Eye, Mail, MapPin, Pencil, Phone, Plus, Search, Trash2, User, Users, Zap } from 'lucide-react';
import {
  CUSTOMER_STATUS_LABELS, CUSTOMER_STATUSES, CUSTOMER_TYPE_LABELS, CUSTOMER_TYPES, PermissionCode,
  type CustomerDto, type CustomerStatus, type CustomerType,
} from '@dt/shared';
import { Card } from '@/components/Card';
import { useAuth } from '@/lib/api/auth';
import { useCustomers, useDeleteCustomer } from '@/lib/api/hooks';
import { CustomerForm } from './CustomerForm';

const PAGE_SIZE = 10;
const fmt = (n: number) => n.toLocaleString('vi-VN');
const mwp = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MWp`);
const select = 'rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none';

function StatusChip({ s }: { s: CustomerStatus }) {
  return s === 'active'
    ? <span className="whitespace-nowrap rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">● {CUSTOMER_STATUS_LABELS[s]}</span>
    : <span className="whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">○ {CUSTOMER_STATUS_LABELS[s]}</span>;
}

export default function CustomersPage() {
  const { user } = useAuth();
  const canWrite = !!user?.permissions.includes(PermissionCode.CUSTOMERS_WRITE);
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<CustomerStatus | ''>('');
  const [type, setType] = useState<CustomerType | ''>('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState<CustomerDto | null>(null);
  const [form, setForm] = useState<{ customer?: CustomerDto } | null>(null);
  const del = useDeleteCustomer();
  const { data, isLoading, error } = useCustomers({ q, status, type, page, pageSize: PAGE_SIZE });

  useEffect(() => { // debounce search
    const t = setTimeout(() => { setQ(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const items = data?.items ?? [];
  const selected = items.find((c) => c.id === selectedId) ?? (saved && saved.id === selectedId ? saved : null) ?? items[0] ?? null;
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const sum = data?.summary;
  const filtered = !!(q || status || type);

  const cards = sum ? [
    { label: 'Tổng khách hàng', value: sum.total, delta: sum.newLast7Days.total, icon: Users, tone: 'bg-green-50 text-green-600' },
    { label: 'Khách hàng doanh nghiệp', value: sum.enterprise, delta: sum.newLast7Days.enterprise, icon: Building2, tone: 'bg-sky-50 text-sky-600' },
    { label: 'Đang hoạt động', value: sum.active, delta: sum.newLast7Days.active, icon: Zap, tone: 'bg-green-50 text-green-600' },
  ] : [];

  async function remove(c: CustomerDto) {
    if (!window.confirm(`Xóa khách hàng "${c.name}"?`)) return;
    await del.mutateAsync(c.id);
    setSelectedId(null);
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Khách hàng</h1>
      <div className="grid grid-cols-3 gap-4">
        {cards.map(({ label, value, delta, icon: Icon, tone }) => (
          <Card key={label}>
            <div className="flex items-center gap-4">
              <span className={`rounded-xl p-3 ${tone}`}><Icon size={24} /></span>
              <div>
                <p className="text-sm font-medium">{label}</p>
                <p className="text-3xl font-bold">{fmt(value)}</p>
                <p className="text-xs text-slate-500">{delta > 0 ? <span className="text-green-600">▲ +{fmt(delta)}</span> : '—'} trong 7 ngày qua</p>
              </div>
            </div>
          </Card>
        ))}
      </div>

      <div className="flex items-center gap-3">
        <div className="flex flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-slate-400">
          <Search size={16} />
          <input className="w-full bg-transparent text-sm text-slate-900 outline-none" placeholder="Tìm theo tên, mã hoặc số điện thoại..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select aria-label="Trạng thái" className={select} value={status} onChange={(e) => { setStatus(e.target.value as CustomerStatus | ''); setPage(1); }}>
          <option value="">Trạng thái: Tất cả</option>
          {CUSTOMER_STATUSES.map((s) => <option key={s} value={s}>{CUSTOMER_STATUS_LABELS[s]}</option>)}
        </select>
        <select aria-label="Loại khách hàng" className={select} value={type} onChange={(e) => { setType(e.target.value as CustomerType | ''); setPage(1); }}>
          <option value="">Loại khách hàng: Tất cả</option>
          {CUSTOMER_TYPES.map((t) => <option key={t} value={t}>{CUSTOMER_TYPE_LABELS[t]}</option>)}
        </select>
        {canWrite && (
          <button onClick={() => setForm({})} className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white"><Plus size={16} /> Thêm khách hàng</button>
        )}
      </div>

      {isLoading ? <p>Đang tải...</p> : error || !data ? <p className="text-red-600">Không tải được danh sách khách hàng.</p> : (
        <div className="grid grid-cols-[1fr_320px] gap-4">
          <Card className="!p-0">
            {total === 0 ? (
              <div className="p-10 text-center text-sm text-slate-600">
                {filtered ? 'Không có khách hàng nào khớp bộ lọc.' : <>Chưa có khách hàng nào.{canWrite && ' Bấm “Thêm khách hàng” để bắt đầu.'}</>}
              </div>
            ) : (
              <>
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-600">
                    <tr>{['Tên khách hàng', 'Loại', 'Khu vực', 'Số công trình', 'Công suất', 'Trạng thái', 'Hành động'].map((h) => <th key={h} className="whitespace-nowrap px-3 py-3 font-semibold">{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {items.map((c) => (
                      <tr key={c.id} onClick={() => setSelectedId(c.id)} className={`cursor-pointer border-b border-slate-100 hover:bg-slate-50 ${selected?.id === c.id ? 'bg-green-50/60' : ''}`}>
                        <td className="px-3 py-3 font-medium">{c.name}<span className="block text-xs font-normal text-slate-400">{c.code}</span></td>
                        <td className="px-3 py-3"><span className={`whitespace-nowrap rounded-md px-2 py-0.5 text-xs ${c.type === 'doanh_nghiep' ? 'bg-sky-50 text-sky-700' : 'bg-green-50 text-green-700'}`}>{CUSTOMER_TYPE_LABELS[c.type]}</span></td>
                        <td className="px-3 py-3">{c.province ?? '—'}</td>
                        <td className="px-3 py-3">{c.siteCount ? fmt(c.siteCount) : '0'}</td>
                        <td className="px-3 py-3">{mwp(c.capacityMwp)}</td>
                        <td className="px-3 py-3"><StatusChip s={c.status} /></td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2 text-slate-500">
                            <button aria-label="Xem" onClick={(e) => { e.stopPropagation(); setSelectedId(c.id); }}><Eye size={16} /></button>
                            {canWrite && <button aria-label="Sửa" onClick={(e) => { e.stopPropagation(); setForm({ customer: c }); }}><Pencil size={16} /></button>}
                            {canWrite && <button aria-label="Xóa" onClick={(e) => { e.stopPropagation(); void remove(c); }}><Trash2 size={16} /></button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex items-center justify-between px-4 py-3 text-sm text-slate-600">
                  <span>Hiển thị {fmt((page - 1) * PAGE_SIZE + 1)}–{fmt(Math.min(page * PAGE_SIZE, total))} trong {fmt(total)} khách hàng</span>
                  <div className="flex items-center gap-1">
                    <button aria-label="Trang trước" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded border border-slate-200 p-1.5 disabled:opacity-40"><ChevronLeft size={16} /></button>
                    <span className="px-2">Trang {page} / {pages}</span>
                    <button aria-label="Trang sau" disabled={page >= pages} onClick={() => setPage(page + 1)} className="rounded border border-slate-200 p-1.5 disabled:opacity-40"><ChevronRight size={16} /></button>
                  </div>
                </div>
              </>
            )}
          </Card>

          {selected && (
            <Card className="h-fit" title={undefined}>
              <div className="flex items-start gap-3">
                <span className="rounded-xl bg-green-50 p-3 text-green-600"><Building2 size={24} /></span>
                <div><h2 className="font-semibold">{selected.name}</h2><div className="mt-1"><StatusChip s={selected.status} /></div></div>
              </div>
              <dl className="mt-4 divide-y divide-slate-100 text-sm">
                {([
                  [User, 'Người liên hệ', selected.contactName ? <>{selected.contactName}{selected.contactTitle && <span className="block text-xs text-slate-500">{selected.contactTitle}</span>}</> : '—'],
                  [Phone, 'Điện thoại', selected.phone ?? '—'],
                  [Mail, 'Email', selected.email ?? '—'],
                  [MapPin, 'Khu vực', selected.province ?? '—'],
                  [Building2, 'Tổng số công trình', fmt(selected.siteCount)],
                  [Zap, 'Tổng công suất', mwp(selected.capacityMwp)],
                ] as const).map(([Icon, label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-3 py-2.5">
                    <dt className="flex items-center gap-2 text-slate-500"><Icon size={14} /> {label}</dt>
                    <dd className="text-right font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
              {canWrite && <button onClick={() => setForm({ customer: selected })} className="mt-4 w-full rounded-lg border border-brand-600 px-4 py-2 text-sm font-medium text-brand-600">Xem chi tiết khách hàng →</button>}
            </Card>
          )}
        </div>
      )}

      {form && <CustomerForm customer={form.customer} onClose={() => setForm(null)} onSaved={(c) => { setSaved(c); setSelectedId(c.id); setForm(null); }} />}
    </div>
  );
}
