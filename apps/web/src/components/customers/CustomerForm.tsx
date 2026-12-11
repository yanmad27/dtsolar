'use client';
import { useState, type FormEvent } from 'react';
import { CUSTOMER_STATUS_LABELS, CUSTOMER_STATUSES, CUSTOMER_TYPE_LABELS, CUSTOMER_TYPES, type CustomerDto, type CustomerInput } from '@dt/shared';
import { Badge, Button, Drawer, Input, Select, Textarea, useToast } from '@/core';
import { HttpError } from '@/lib/api/client';
import { useCreateCustomer, useUpdateCustomer } from '@/lib/api/hooks';
import { traceIdOf } from '@/lib/api/errors';
import { TraceIdLine } from '@/core/feedback/TraceId';

type Form = Record<'code' | 'name' | 'type' | 'status' | 'contactName' | 'contactSalutation' | 'contactTitle' | 'phone' | 'email' | 'taxCode' | 'province' | 'address' | 'notes', string>;

const blank: Form = { code: '', name: '', type: 'doanh_nghiep', status: 'active', contactName: '', contactSalutation: '', contactTitle: '', phone: '', email: '', taxCode: '', province: '', address: '', notes: '' };
const fromDto = (c: CustomerDto): Form => ({
  code: c.code, name: c.name, type: c.type, status: c.status, contactName: c.contactName ?? '', contactSalutation: c.contactSalutation ?? '', contactTitle: c.contactTitle ?? '',
  phone: c.phone ?? '', email: c.email ?? '', taxCode: c.taxCode ?? '', province: c.province ?? '', address: c.address ?? '', notes: c.notes ?? '',
});

/** Client-side checks mirror the API rules so most mistakes are caught before the request. */
function validate(f: Form): Partial<Record<keyof Form, string>> {
  const e: Partial<Record<keyof Form, string>> = {};
  if (!f.type) e.type = 'Vui lòng chọn loại khách hàng';
  if (!f.status) e.status = 'Vui lòng chọn trạng thái';
  if (!f.name.trim()) e.name = 'Tên khách hàng là bắt buộc';
  if (f.code.trim() && !/^[A-Za-z0-9._-]{1,30}$/.test(f.code.trim())) e.code = 'Mã chỉ gồm chữ, số, . _ - (tối đa 30 ký tự)';
  if (f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) e.email = 'Email không hợp lệ';
  if (f.phone.trim() && !/^[0-9 +().-]{6,30}$/.test(f.phone.trim())) e.phone = 'Số điện thoại không hợp lệ';
  for (const [k, [n, label]] of Object.entries(MAX) as [keyof Form, [number, string]][]) if (!e[k] && f[k].trim().length > n) e[k] = `${label} tối đa ${n} ký tự`;
  return e;
}

const MAX: Partial<Record<keyof Form, [number, string]>> = {
  code: [30, 'Mã'], name: [200, 'Tên khách hàng'], taxCode: [20, 'Mã số thuế'], contactName: [120, 'Tên người liên hệ'], contactSalutation: [30, 'Xưng hô'],
  contactTitle: [120, 'Chức danh'], phone: [30, 'Số điện thoại'], email: [200, 'Email'], address: [300, 'Địa chỉ'], province: [100, 'Khu vực'], notes: [2000, 'Ghi chú'],
};
const FORM_ID = 'customer-form';

export function CustomerForm({ customer, onClose, onSaved }: { customer?: CustomerDto; onClose: () => void; onSaved: (c: CustomerDto) => void }) {
  const [f, setF] = useState<Form>(customer ? fromDto(customer) : blank);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [serverTrace, setServerTrace] = useState<string | undefined>();
  const create = useCreateCustomer();
  const update = useUpdateCustomer();
  const { toast } = useToast();
  const busy = create.isPending || update.isPending;
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const errs = validate(f);
    setErrors(errs);
    setServerErr(null); setServerTrace(undefined);
    if (Object.keys(errs).length) return;
    const body: CustomerInput = {
      name: f.name.trim(), type: f.type as CustomerInput['type'], status: f.status as CustomerInput['status'],
      contactName: f.contactName, contactSalutation: f.contactSalutation, contactTitle: f.contactTitle, phone: f.phone, email: f.email, taxCode: f.taxCode,
      province: f.province, address: f.address, notes: f.notes,
    };
    if (f.code.trim()) body.code = f.code.trim();
    try {
      const saved = customer ? await update.mutateAsync({ id: customer.id, input: body }) : await create.mutateAsync(body);
      toast({ title: customer ? 'Đã cập nhật khách hàng' : 'Đã thêm khách hàng', tone: 'success' });
      onSaved(saved as CustomerDto);
    } catch (e) {
      setServerErr(e instanceof HttpError ? (e.details?.join('; ') ?? e.message) : 'Không lưu được khách hàng. Vui lòng thử lại.');
      setServerTrace(traceIdOf(e));
    }
  }

  const field = (k: keyof Form, label: string, props: { required?: boolean; placeholder?: string; area?: boolean } = {}) => props.area
    ? <Textarea id={`cf-${k}`} label={label} rows={3} value={f[k]} onChange={set(k)} placeholder={props.placeholder} error={errors[k]} maxLength={MAX[k]?.[0]} />
    : <Input id={`cf-${k}`} label={label} required={props.required} value={f[k]} onChange={set(k)} placeholder={props.placeholder} error={errors[k]} maxLength={MAX[k]?.[0]} />;

  return (
    <Drawer
      open
      onClose={onClose}
      title={customer ? 'Chi tiết khách hàng' : 'Thêm khách hàng'}
      footer={<><Button variant="secondary" onClick={onClose}>Hủy</Button><Button type="submit" form={FORM_ID} loading={busy}>{busy ? 'Đang lưu...' : 'Lưu khách hàng'}</Button></>}
    >
      <form id={FORM_ID} onSubmit={submit} noValidate className="space-y-3">
        {field('name', 'Tên khách hàng', { required: true, placeholder: 'VD: Công ty CP ABC Solar' })}
        <div className="grid grid-cols-2 gap-3">
          {field('code', 'Mã khách hàng', { placeholder: 'Tự động nếu để trống' })}
          <Select id="cf-type" label="Loại khách hàng" placeholder={false} value={f.type} onChange={set('type')} error={errors.type} options={CUSTOMER_TYPES.map((t) => ({ value: t, label: CUSTOMER_TYPE_LABELS[t] }))} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Select id="cf-status" label="Trạng thái" placeholder={false} value={f.status} onChange={set('status')} error={errors.status} options={CUSTOMER_STATUSES.map((s) => ({ value: s, label: CUSTOMER_STATUS_LABELS[s] }))} />
          {field('taxCode', 'Mã số thuế')}
        </div>
        <div className="grid grid-cols-3 gap-3">{field('contactSalutation', 'Xưng hô', { placeholder: 'Anh / Chị' })}{field('contactName', 'Người liên hệ')}{field('contactTitle', 'Chức danh')}</div>
        <div className="grid grid-cols-2 gap-3">{field('phone', 'Điện thoại')}{field('email', 'Email')}</div>
        {field('province', 'Khu vực (tỉnh/thành)', { placeholder: 'VD: Long An' })}
        {field('address', 'Địa chỉ')}
        {field('notes', 'Ghi chú', { area: true })}
        {serverErr && <div role="alert" className="space-y-1"><Badge tone="danger" className="whitespace-normal">{serverErr}</Badge>{serverTrace && <TraceIdLine traceId={serverTrace} className="flex-wrap justify-start [&_code]:break-all" />}</div>}
      </form>
    </Drawer>
  );
}
