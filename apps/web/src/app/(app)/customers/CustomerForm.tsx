'use client';
import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { CUSTOMER_STATUS_LABELS, CUSTOMER_STATUSES, CUSTOMER_TYPE_LABELS, CUSTOMER_TYPES, type CustomerDto, type CustomerInput } from '@dt/shared';
import { HttpError } from '@/lib/api/client';
import { useCreateCustomer, useUpdateCustomer } from '@/lib/api/hooks';

type Form = Record<'code' | 'name' | 'type' | 'status' | 'contactName' | 'contactTitle' | 'phone' | 'email' | 'taxCode' | 'province' | 'address' | 'notes', string>;

const blank: Form = { code: '', name: '', type: 'doanh_nghiep', status: 'active', contactName: '', contactTitle: '', phone: '', email: '', taxCode: '', province: '', address: '', notes: '' };
const fromDto = (c: CustomerDto): Form => ({
  code: c.code, name: c.name, type: c.type, status: c.status, contactName: c.contactName ?? '', contactTitle: c.contactTitle ?? '',
  phone: c.phone ?? '', email: c.email ?? '', taxCode: c.taxCode ?? '', province: c.province ?? '', address: c.address ?? '', notes: c.notes ?? '',
});

/** Client-side checks mirror the API rules so most mistakes are caught before the request. */
function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (!f.name.trim()) e.name = 'Tên khách hàng là bắt buộc';
  if (f.code.trim() && !/^[A-Za-z0-9._-]{1,30}$/.test(f.code.trim())) e.code = 'Mã chỉ gồm chữ, số, . _ - (tối đa 30 ký tự)';
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Email không hợp lệ';
  if (f.phone.trim() && !/^[0-9 +().-]{6,30}$/.test(f.phone.trim())) e.phone = 'Số điện thoại không hợp lệ';
  return e;
}

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-brand-600';

export function CustomerForm({ customer, onClose, onSaved }: { customer?: CustomerDto; onClose: () => void; onSaved: (c: CustomerDto) => void }) {
  const [f, setF] = useState<Form>(customer ? fromDto(customer) : blank);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [serverErr, setServerErr] = useState<string | null>(null);
  const create = useCreateCustomer();
  const update = useUpdateCustomer();
  const busy = create.isPending || update.isPending;
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const errs = validate(f);
    setErrors(errs);
    setServerErr(null);
    if (Object.keys(errs).length) return;
    const body: CustomerInput = {
      name: f.name.trim(), type: f.type as CustomerInput['type'], status: f.status as CustomerInput['status'],
      contactName: f.contactName, contactTitle: f.contactTitle, phone: f.phone, email: f.email, taxCode: f.taxCode,
      province: f.province, address: f.address, notes: f.notes,
    };
    if (f.code.trim()) body.code = f.code.trim();
    try {
      const saved = customer ? await update.mutateAsync({ id: customer.id, input: body }) : await create.mutateAsync(body);
      onSaved(saved as CustomerDto);
    } catch (e) {
      setServerErr(e instanceof HttpError ? (e.details?.join('; ') ?? e.message) : 'Không lưu được khách hàng. Vui lòng thử lại.');
    }
  }

  const field = (k: keyof Form, label: string, props: { required?: boolean; placeholder?: string; area?: boolean } = {}) => (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}{props.required && <span className="text-red-600"> *</span>}</span>
      {props.area
        ? <textarea className={input} rows={3} value={f[k]} onChange={set(k)} placeholder={props.placeholder} />
        : <input className={input} value={f[k]} onChange={set(k)} placeholder={props.placeholder} aria-invalid={!!errors[k]} />}
      {errors[k] && <span className="mt-1 block text-xs text-red-600">{errors[k]}</span>}
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" role="dialog" aria-modal="true" aria-label={customer ? 'Chi tiết khách hàng' : 'Thêm khách hàng'}>
      <form onSubmit={submit} noValidate className="flex h-full w-full max-w-md flex-col bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-lg font-semibold">{customer ? 'Chi tiết khách hàng' : 'Thêm khách hàng'}</h2>
          <button type="button" aria-label="Đóng" onClick={onClose} className="p-1 text-slate-500"><X size={18} /></button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {field('name', 'Tên khách hàng', { required: true, placeholder: 'VD: Công ty CP ABC Solar' })}
          <div className="grid grid-cols-2 gap-3">
            {field('code', 'Mã khách hàng', { placeholder: 'Tự động nếu để trống' })}
            <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Loại khách hàng</span>
              <select className={input} value={f.type} onChange={set('type')}>{CUSTOMER_TYPES.map((t) => <option key={t} value={t}>{CUSTOMER_TYPE_LABELS[t]}</option>)}</select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-sm"><span className="mb-1 block font-medium text-slate-700">Trạng thái</span>
              <select className={input} value={f.status} onChange={set('status')}>{CUSTOMER_STATUSES.map((s) => <option key={s} value={s}>{CUSTOMER_STATUS_LABELS[s]}</option>)}</select>
            </label>
            {field('taxCode', 'Mã số thuế')}
          </div>
          <div className="grid grid-cols-2 gap-3">{field('contactName', 'Người liên hệ')}{field('contactTitle', 'Chức danh')}</div>
          <div className="grid grid-cols-2 gap-3">{field('phone', 'Điện thoại')}{field('email', 'Email')}</div>
          {field('province', 'Khu vực (tỉnh/thành)', { placeholder: 'VD: Long An' })}
          {field('address', 'Địa chỉ')}
          {field('notes', 'Ghi chú', { area: true })}
          {serverErr && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{serverErr}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-300 px-4 py-2 text-sm">Hủy</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Đang lưu...' : 'Lưu khách hàng'}</button>
        </div>
      </form>
    </div>
  );
}
