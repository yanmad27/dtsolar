'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import {
  CONNECTOR_VENDOR_LABELS, CONNECTOR_VENDORS, SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES, SitePermission,
  type ConnectorConfig, type ConnectorTestResult, type ConnectorVendor, type DeviceInput, type SiteInput, type SiteLifecycleStage,
} from '@dt/shared';
import { Badge, Button, Card, Checkbox, DatePicker, Input, LinkButton, PageHeader, Select, Text, usePermission, useToast } from '@/core';
import { HttpError } from '@/lib/api/client';
import { commissioningDateError, createTokenGate, parseDecimal } from './siteFormLogic';
import { useConnectors, useCreateSite, useCustomers, useTestConnector } from '@/lib/api/hooks';

interface Row { key: number; vendor: ConnectorVendor; model: string; serial: string; ratedKw: string }
type Errors = Partial<Record<'customerId' | 'name' | 'code' | 'capacity' | 'latitude' | 'longitude' | 'commissioningDate' | 'connector' | 'devices' | 'form', string>>;

let rowKey = 0;
const newRow = (): Row => ({ key: ++rowKey, vendor: 'huawei_fusionsolar', model: '', serial: '', ratedKw: '' });

export function SiteForm() {
  const router = useRouter();
  const { toast } = useToast();
  const canWrite = usePermission(SitePermission.WRITE);
  const [custSearch, setCustSearch] = useState('');
  const [custQ, setCustQ] = useState('');
  const [pickedCustomer, setPickedCustomer] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => { const t = setTimeout(() => setCustQ(custSearch.trim()), 300); return () => clearTimeout(t); }, [custSearch]);
  const customers = useCustomers({ q: custQ, page: 1, pageSize: 100 });
  const testGate = useRef(createTokenGate()).current;
  const connectors = useConnectors();
  const test = useTestConnector();
  const create = useCreateSite();

  const [name, setName] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [code, setCode] = useState('');
  const [address, setAddress] = useState('');
  const [province, setProvince] = useState('');
  const [capacity, setCapacity] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [date, setDate] = useState('');
  const [stage, setStage] = useState<SiteLifecycleStage>('tu_van');
  const [vendor, setVendor] = useState<ConnectorVendor | ''>('');
  const [config, setConfig] = useState<Record<string, string>>({});
  const [testResult, setTestResult] = useState<ConnectorTestResult | null>(null);
  const [rows, setRows] = useState<Row[]>([newRow()]);
  const [errors, setErrors] = useState<Errors>({});

  const customerOptions = (customers.data?.items ?? []).map((c) => ({ value: c.id, label: c.name }));
  if (pickedCustomer && !customerOptions.some((o) => o.value === pickedCustomer.id)) customerOptions.unshift({ value: pickedCustomer.id, label: pickedCustomer.name });
  const fields = connectors.data?.find((c) => c.vendor === vendor)?.configFields ?? [];
  const missingRequired = fields.filter((f) => f.required && !config[f.key]?.trim());
  const cleanConfig = (): ConnectorConfig => Object.fromEntries(fields.filter((f) => config[f.key]?.trim()).map((f) => [f.key, config[f.key].trim()]));
  const updateRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const checklist = [
    { label: 'Thông tin khách hàng (tên, mã, liên hệ)', done: !!customerId },
    { label: 'Địa chỉ và vị trí công trình (tọa độ nếu có)', done: !!address.trim() && !!province.trim() },
    { label: 'Công suất lắp đặt (kWp)', done: parseDecimal(capacity) > 0 },
    { label: 'Thông tin inverter (hãng, model, số serial)', done: rows.length > 0 && rows.every((r) => r.serial.trim() && r.model.trim()) },
    { label: 'Tài khoản kết nối (nền tảng của hãng) đã kiểm tra', done: !!testResult?.ok },
  ];

  async function runTest() {
    if (!vendor) return;
    setErrors((e) => ({ ...e, connector: undefined }));
    if (missingRequired.length) { setErrors((e) => ({ ...e, connector: `Thiếu thông tin bắt buộc: ${missingRequired.map((f) => f.label).join(', ')}` })); return; }
    const token = testGate.begin();
    try {
      const result = await test.mutateAsync({ vendor, config: cleanConfig() });
      if (testGate.isCurrent(token)) setTestResult(result);
    } catch (e) {
      if (!testGate.isCurrent(token)) return;
      setTestResult(null);
      setErrors((p) => ({ ...p, connector: e instanceof HttpError ? e.message : 'Không kiểm tra được kết nối.' }));
    }
  }

  function validate(dateText: string): Errors {
    const e: Errors = {};
    const dateErr = commissioningDateError(dateText);
    if (dateErr) e.commissioningDate = dateErr;
    if (!customerId) e.customerId = 'Vui lòng chọn khách hàng';
    if (!name.trim()) e.name = 'Tên công trình là bắt buộc';
    const cap = parseDecimal(capacity);
    if (!(cap > 0)) e.capacity = 'Công suất phải là số lớn hơn 0';
    if (lat.trim() && !(Math.abs(parseDecimal(lat)) <= 90)) e.latitude = 'Vĩ độ từ -90 đến 90';
    if (lng.trim() && !(Math.abs(parseDecimal(lng)) <= 180)) e.longitude = 'Kinh độ từ -180 đến 180';
    if (vendor && missingRequired.length) e.connector = `Thiếu thông tin kết nối bắt buộc: ${missingRequired.map((f) => f.label).join(', ')}`;
    const serials = rows.map((r) => r.serial.trim());
    if (rows.some((r) => !r.serial.trim() || (r.ratedKw.trim() && !(parseDecimal(r.ratedKw) > 0)))) e.devices = 'Mỗi inverter cần số serial; công suất định mức (kW) phải là số lớn hơn 0';
    else if (new Set(serials).size !== serials.length) e.devices = 'Số serial inverter bị trùng trong danh sách';
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    const errs = validate((ev.currentTarget.querySelector('#sf-date') as HTMLInputElement | null)?.value ?? '');
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const devices: DeviceInput[] = rows.map((r) => ({
      type: 'inverter', vendor: r.vendor, serial: r.serial.trim(), model: r.model.trim() || null, ratedKw: r.ratedKw.trim() ? parseDecimal(r.ratedKw) : null,
    }));
    const body: SiteInput = {
      customerId, name: name.trim(), capacityKwp: parseDecimal(capacity), lifecycleStage: stage, devices,
      code: code.trim() || null, address: address.trim() || null, province: province.trim() || null,
      latitude: lat.trim() ? parseDecimal(lat) : null, longitude: lng.trim() ? parseDecimal(lng) : null, commissioningDate: date || null,
      connectorVendor: vendor || null, connectorConfig: vendor ? cleanConfig() : null,
    };
    try {
      await create.mutateAsync(body);
      toast({ title: 'Đã thêm công trình', description: body.name, tone: 'success' });
      router.push('/projects');
    } catch (e) {
      if (!(e instanceof HttpError)) { setErrors({ form: 'Không lưu được công trình. Vui lòng thử lại.' }); return; }
      const msg = e.details?.join('; ') ?? e.message;
      if (e.status === 404) setErrors({ customerId: 'Khách hàng không tồn tại hoặc không thuộc tổ chức của bạn' });
      else if (e.status === 409 && /serial/i.test(msg)) setErrors({ devices: msg });
      else if (e.status === 409 && /Mã công trình/i.test(msg)) setErrors({ code: msg });
      else if (e.status === 409) setErrors({ name: msg });
      else if (e.status === 400 && /connector|kết nối/i.test(msg)) setErrors({ connector: msg });
      else setErrors({ form: msg });
    }
  }

  const serialDup = errors.devices && /serial/i.test(errors.devices);

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <PageHeader title="Thêm công trình" actions={<LinkButton href="/projects" variant="ghost"><ArrowLeft size={16} /> Quay lại</LinkButton>} />
      <div className="grid grid-cols-[1fr_380px] items-start gap-4">
        <div className="space-y-4">
          <Card title="Thông tin cơ bản">
            <div className="grid grid-cols-2 gap-3">
              <Input id="sf-name" label="Tên công trình" required value={name} onChange={(e) => setName(e.target.value)} error={errors.name} placeholder="VD: NM ĐMT Long An 2" />
              <div className="space-y-2">
                <Input id="sf-customer-search" label="Tìm khách hàng" value={custSearch} onChange={(e) => setCustSearch(e.target.value)} placeholder="Tên, mã hoặc số điện thoại" />
                <Select id="sf-customer" label="Khách hàng" required value={customerId} error={errors.customerId}
                  onChange={(e) => { setCustomerId(e.target.value); const o = customerOptions.find((x) => x.value === e.target.value); setPickedCustomer(o ? { id: o.value, name: o.label } : null); }}
                  placeholder={customers.isPending ? 'Đang tải...' : 'Chọn khách hàng'} options={customerOptions} />
              </div>
              <Input id="sf-address" label="Địa chỉ" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Xã, huyện" />
              <Input id="sf-province" label="Tỉnh/Thành phố" value={province} onChange={(e) => setProvince(e.target.value)} placeholder="VD: Long An" />
              <Input id="sf-capacity" label="Công suất (kWp)" required inputMode="decimal" value={capacity} onChange={(e) => setCapacity(e.target.value)} error={errors.capacity} placeholder="1.000,00" />
              <Input id="sf-code" label="Mã công trình" value={code} onChange={(e) => setCode(e.target.value)} error={errors.code} hint="Để trống nếu chưa có" />
              <DatePicker id="sf-date" label="Ngày vận hành" value={date} onChange={setDate} error={errors.commissioningDate} />
              <Select id="sf-stage" label="Giai đoạn vòng đời" placeholder={false} value={stage} onChange={(e) => setStage(e.target.value as SiteLifecycleStage)}
                options={SITE_LIFECYCLE_STAGES.map((s) => ({ value: s, label: SITE_LIFECYCLE_LABELS[s] }))} />
            </div>
          </Card>

          <Card title="Kết nối dữ liệu">
            <div className="space-y-3">
              <Select id="sf-vendor" label="Bộ chuyển đổi (Adapter)" placeholder="Không kết nối" value={vendor}
                onChange={(e) => { testGate.invalidate(); setVendor(e.target.value as ConnectorVendor | ''); setConfig({}); setTestResult(null); setErrors((p) => ({ ...p, connector: undefined })); }}
                options={(connectors.data ?? CONNECTOR_VENDORS.map((v) => ({ vendor: v, label: CONNECTOR_VENDOR_LABELS[v] }))).map((c) => ({ value: c.vendor, label: c.label }))} />
              {vendor && (
                <div className="grid grid-cols-2 gap-3">
                  {fields.map((f) => (
                    <Input key={f.key} id={`sf-cfg-${f.key}`} label={f.label} required={f.required} value={config[f.key] ?? ''}
                      onChange={(e) => { testGate.invalidate(); setConfig((c) => ({ ...c, [f.key]: e.target.value })); setTestResult(null); }} />
                  ))}
                </div>
              )}
              {vendor && (
                <div className="flex items-center gap-3">
                  <Button type="button" variant="secondary" onClick={() => void runTest()} loading={test.isPending}>Kiểm tra kết nối</Button>
                  {testResult && (
                    <span role="status" className="flex items-center gap-2">
                      <Badge tone={testResult.ok ? 'success' : 'danger'}>{testResult.ok ? 'Kết nối thành công' : 'Kết nối thất bại'}</Badge>
                      <Text variant="muted">{testResult.message} · {testResult.latencyMs} ms</Text>
                      <Badge tone="warning">mô phỏng</Badge>
                    </span>
                  )}
                </div>
              )}
              {errors.connector && <p role="alert" className="text-sm text-sev-high">{errors.connector}</p>}
            </div>
          </Card>

          <Card title="Inverter" actions={<Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => [...r, newRow()])}><Plus size={16} /> Thêm inverter</Button>}>
            <div className="space-y-3">
              {rows.map((r, i) => (
                <div key={r.key} className="grid grid-cols-[1.2fr_1fr_1.2fr_0.8fr_auto] items-end gap-3">
                  <Select id={`sf-dv-${r.key}`} label={`Hãng inverter ${i + 1}`} placeholder={false} value={r.vendor} onChange={(e) => updateRow(r.key, { vendor: e.target.value as ConnectorVendor })}
                    options={CONNECTOR_VENDORS.map((v) => ({ value: v, label: CONNECTOR_VENDOR_LABELS[v] }))} />
                  <Input id={`sf-dm-${r.key}`} label="Model" value={r.model} onChange={(e) => updateRow(r.key, { model: e.target.value })} placeholder="SUN2000-100KTL" />
                  <Input id={`sf-ds-${r.key}`} label="Số serial" required value={r.serial} onChange={(e) => updateRow(r.key, { serial: e.target.value })}
                    error={serialDup ? 'Số serial đã tồn tại' : undefined} />
                  <Input id={`sf-dk-${r.key}`} label="Công suất (kW)" inputMode="decimal" value={r.ratedKw} onChange={(e) => updateRow(r.key, { ratedKw: e.target.value })} />
                  <Button type="button" variant="ghost" aria-label={`Xóa inverter ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 size={16} /></Button>
                </div>
              ))}
              {errors.devices && <p role="alert" className="text-sm text-sev-high">{errors.devices}</p>}
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card title="Vị trí công trình">
            <div className="space-y-3">
              <Card tone="highlight"><Text variant="muted">Bản đồ (chỗ giữ chỗ) — {address.trim() || 'chưa nhập địa chỉ'}{lat && lng ? ` · ${lat}, ${lng}` : ''}</Text></Card>
              <div className="grid grid-cols-2 gap-3">
                <Input id="sf-lat" label="Vĩ độ" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} error={errors.latitude} placeholder="10,5" />
                <Input id="sf-lng" label="Kinh độ" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} error={errors.longitude} placeholder="106,4" />
              </div>
            </div>
          </Card>
          <Card title="Thông tin cần chuẩn bị">
            <div className="space-y-2">
              {checklist.map((c, i) => <Checkbox key={i} id={`sf-chk-${i}`} label={c.label} checked={c.done} readOnly disabled />)}
            </div>
          </Card>
        </div>
      </div>
      {errors.form && <p role="alert" className="text-sm text-sev-high">{errors.form}</p>}
      <div className="flex gap-3">
        <Button type="submit" loading={create.isPending} disabled={!canWrite}>{create.isPending ? 'Đang lưu...' : 'Lưu công trình'}</Button>
        <LinkButton href="/projects" variant="secondary">Hủy</LinkButton>
      </div>
    </form>
  );
}
