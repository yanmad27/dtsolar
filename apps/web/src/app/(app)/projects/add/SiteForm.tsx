'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CalendarDays, ClipboardCheck, Database, FileText, Info, Layers, Link2, MapPin, Monitor, Store, Pencil, Plus, Save, Trash2, Wifi, Zap, ChevronDown } from 'lucide-react';
import {
  CONNECTOR_VENDOR_LABELS, CONNECTOR_VENDORS, SITE_CONNECTION_STATUS_LABELS, SITE_CONNECTION_STATUSES, SITE_LIFECYCLE_LABELS, SITE_LIFECYCLE_STAGES,
  SITE_NOTES_MAX, SITE_SYSTEM_TYPE_LABELS, SITE_SYSTEM_TYPES, SitePermission,
  type ConnectorConfig, type ConnectorTestResult, type ConnectorVendor, type DeviceInput, type SiteConnectionStatus, type SiteDraftInput, type SiteInput, type SiteLifecycleStage, type SiteSystemType,
} from '@dt/shared';
import { Badge, Button, Card, PageHeader, SolarPanelIcon, DatePicker, cn, Input, LocationMap, Select, Text, Textarea, usePermission, useToast, vnDateOf } from '@/core';
import { HttpError } from '@/lib/api/client';
import { CustomerCombobox, type PickedCustomer } from '@/components/projects/CustomerCombobox';
import { PrepChecklist } from '@/components/projects/PrepChecklist';
import { buildDraftBody, commissioningDateError, createTokenGate, deriveChecklist, deriveProvince, DEFAULTS, parseDecimal, validateSite, type FormErrors, type FormValues } from './siteFormLogic';
import { useConnectors, useCreateSite, useCustomers, useOrgNow, useSaveSiteDraft, useTestConnector } from '@/lib/api/hooks';
import { withTraceId } from '@/lib/api/errors';

interface Row { key: number; vendor: ConnectorVendor; model: string; serial: string; ratedKw: string }
type ServerErrors = Partial<Record<'customerId' | 'name' | 'code' | 'devices' | 'connector' | 'form' | 'commissioningDate', string>>;

let rowKey = 0;
const shortVendor = (v: ConnectorVendor) => CONNECTOR_VENDOR_LABELS[v].split(' ')[0];

export function SiteForm() {
  const router = useRouter();
  const { toast } = useToast();
  const canWrite = usePermission(SitePermission.WRITE);
  const connectors = useConnectors();
  const test = useTestConnector();
  const create = useCreateSite();
  const saveDraft = useSaveSiteDraft();
  const testGate = useRef(createTokenGate()).current;
  const { now } = useOrgNow();

  const defaultCustomer = useCustomers({ q: 'Năng Lượng Long An', page: 1, pageSize: 5 });

  const [name, setName] = useState<string>(DEFAULTS.name);
  const [customer, setCustomer] = useState<PickedCustomer | null>(null);
  const customerId = customer?.id ?? '';
  const [customerTouched, setCustomerTouched] = useState(false);
  const [code, setCode] = useState('');
  const [address, setAddress] = useState<string>(DEFAULTS.address);
  const [systemType, setSystemType] = useState<SiteSystemType>('ap_mai');
  const [capacity, setCapacity] = useState<string>(DEFAULTS.capacity);
  const [date, setDate] = useState('');
  const [dateTouched, setDateTouched] = useState(false);
  const [brand, setBrand] = useState<ConnectorVendor>('huawei_fusionsolar');
  const [adapter, setAdapter] = useState<ConnectorVendor | ''>('huawei_fusionsolar');
  const [inverterCount, setInverterCount] = useState<string>(DEFAULTS.inverterCount);
  const [connectionStatus, setConnectionStatus] = useState<SiteConnectionStatus>('da_ket_noi');
  const [notes, setNotes] = useState<string>(DEFAULTS.notes);
  const [lat, setLat] = useState<string>(DEFAULTS.lat);
  const [lng, setLng] = useState<string>(DEFAULTS.lng);
  const [editLocation, setEditLocation] = useState(false);
  const [stage, setStage] = useState<SiteLifecycleStage>('van_hanh');
  const [advanced, setAdvanced] = useState(false);
  const [config, setConfig] = useState<Record<string, string>>({});
  const [testResult, setTestResult] = useState<ConnectorTestResult | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [docsReady, setDocsReady] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverErrors, setServerErrors] = useState<ServerErrors>({});

  // Defaults that depend on loaded data: org clock date (never the browser clock) and the demo customer.
  useEffect(() => { if (now && !dateTouched) setDate(vnDateOf(now)); }, [now, dateTouched]);
  useEffect(() => {
    if (customerTouched || customerId) return;
    const hit = defaultCustomer.data?.items.find((c) => c.name === DEFAULTS.customerName);
    if (hit) setCustomer({ id: hit.id, name: hit.name });
  }, [defaultCustomer.data, customerTouched, customerId]);

  const adapterInfo = connectors.data?.find((c) => c.vendor === adapter);
  const fields = adapterInfo?.configFields ?? [];
  const missingRequired = fields.filter((f) => f.required && !config[f.key]?.trim());
  const cleanConfig = (): ConnectorConfig => Object.fromEntries(fields.filter((f) => config[f.key]?.trim()).map((f) => [f.key, config[f.key].trim()]));
  const updateRow = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const latNum = parseDecimal(lat);
  const lngNum = parseDecimal(lng);
  const hasPin = Number.isFinite(latNum) && Number.isFinite(lngNum) && Math.abs(latNum) <= 90 && Math.abs(lngNum) <= 180;

  const checklist = [
    ...deriveChecklist({ customerId, address, capacity, devices: rows, connectionTested: !!testResult?.ok, docsReady }),
  ].map((i) => ({ ...i, manual: i.id === 'docs' }));

  const values = (): FormValues => ({
    customerId, name, code, address, systemType, capacity, date, vendor: adapter, inverterCount, connectionStatus, notes, lat, lng, stage,
  });

  async function runTest() {
    if (!adapter) return;
    setServerErrors((e) => ({ ...e, connector: undefined }));
    if (missingRequired.length) { setServerErrors((e) => ({ ...e, connector: `Thiếu thông tin bắt buộc: ${missingRequired.map((f) => f.label).join(', ')}` })); return; }
    const token = testGate.begin();
    try {
      const result = await test.mutateAsync({ vendor: adapter, config: cleanConfig() });
      if (testGate.isCurrent(token)) setTestResult(result);
    } catch (e) {
      if (!testGate.isCurrent(token)) return;
      setTestResult(null);
      setServerErrors((p) => ({ ...p, connector: e instanceof HttpError ? withTraceId(e.message, e) : 'Không kiểm tra được kết nối.' }));
    }
  }

  function check(draft: boolean, form: HTMLFormElement): boolean {
    const errs = validateSite(values(), draft);
    const dateErr = commissioningDateError((form.querySelector('#sf-date') as HTMLInputElement | null)?.value ?? '');
    const devErr = rows.length && rows.some((r) => !r.serial.trim() || (r.ratedKw.trim() && !(parseDecimal(r.ratedKw) > 0)))
      ? 'Mỗi inverter cần số serial; công suất định mức (kW) phải là số lớn hơn 0'
      : new Set(rows.map((r) => r.serial.trim())).size !== rows.length ? 'Số serial inverter bị trùng trong danh sách' : undefined;
    setErrors(errs);
    setServerErrors({ commissioningDate: dateErr, devices: devErr });
    if (devErr) setAdvanced(true);
    return !Object.keys(errs).length && !dateErr && !devErr;
  }

  const devices = (): DeviceInput[] => rows.map((r) => ({
    type: 'inverter', vendor: r.vendor, serial: r.serial.trim(), model: r.model.trim() || null, ratedKw: r.ratedKw.trim() ? parseDecimal(r.ratedKw) : null,
  }));

  function reportError(e: unknown) {
    if (!(e instanceof HttpError)) { setServerErrors({ form: 'Không lưu được công trình. Vui lòng thử lại.' }); return; }
    const msg = e.details?.join('; ') ?? e.message;
    if (e.status === 404) setServerErrors({ customerId: withTraceId('Khách hàng không tồn tại hoặc không thuộc tổ chức của bạn', e) });
    else if (e.status === 409 && /serial/i.test(msg)) { setAdvanced(true); setServerErrors({ devices: withTraceId(msg, e) }); }
    else if (e.status === 409 && /Mã công trình/i.test(msg)) { setAdvanced(true); setServerErrors({ code: withTraceId(msg, e) }); }
    else if (e.status === 409) setServerErrors({ name: withTraceId(msg, e) });
    else if (e.status === 400 && /connector|kết nối/i.test(msg)) setServerErrors({ connector: withTraceId(msg, e) });
    else setServerErrors({ form: withTraceId(msg, e) });
  }

  async function submit(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (!check(false, ev.currentTarget)) return;
    const body: SiteInput = {
      customerId, name: name.trim(), capacityKwp: parseDecimal(capacity), lifecycleStage: stage, devices: devices(),
      code: code.trim() || null, address: address.trim(), province: deriveProvince(address),
      latitude: hasPin ? latNum : null, longitude: hasPin ? lngNum : null, commissioningDate: date || null,
      connectorVendor: adapter || null, connectorConfig: adapter ? cleanConfig() : null,
      systemType, inverterCount: parseDecimal(inverterCount), connectionStatus, notes: notes.trim() || null,
    };
    try {
      await create.mutateAsync(body);
      toast({ title: 'Đã thêm công trình', description: body.name, tone: 'success' });
      router.push('/projects');
    } catch (e) { reportError(e); }
  }

  async function onDraft(form: HTMLFormElement | null) {
    if (!form || !check(true, form)) return;
    const body = buildDraftBody(values()) as SiteDraftInput;
    if (adapter && Object.keys(cleanConfig()).length) body.connectorConfig = cleanConfig();
    if (rows.length) body.devices = devices();
    try {
      await saveDraft.mutateAsync(body);
      toast({ title: 'Đã lưu nháp', description: name.trim(), tone: 'success' });
      router.push('/projects');
    } catch (e) { reportError(e); }
  }

  const serialDup = serverErrors.devices && /serial/i.test(serverErrors.devices);
  const busy = create.isPending || saveDraft.isPending;
  const cardIcon = (I: typeof FileText) => <I size={22} />;

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="-mr-2.5 space-y-4 [&_label]:font-bold [&_input:not([type=checkbox])]:!h-10 [&_.h-\[42px\]]:!h-10 [&_.pointer-events-none]:!text-ink [&_.pointer-events-none>svg]:!h-5 [&_.pointer-events-none>svg]:!w-5">
      <div className="-mt-0.5 mb-1 flex items-start gap-3 [&_h1]:!text-[28.8px]">
        <Link href="/projects" aria-label="Quay lại danh sách công trình" className="mt-1 flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
          <ArrowLeft size={20} />
        </Link>
        <PageHeader title="Thêm công trình" />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_484px] items-start gap-grid">
        <div className="space-y-1.5">
          <Card headerDivider compactHeader className="!py-3.5" title="Thông tin cơ bản" icon={cardIcon(FileText)}>
            <div className="-mt-[5px] grid grid-cols-2 gap-x-5 gap-y-[5.7px]">
              <Input id="sf-name" label="Tên công trình" required value={name} onChange={(e) => setName(e.target.value)} error={errors.name ?? serverErrors.name} leadingIcon={<Pencil />} placeholder="VD: NM ĐMT Long An 2" />
              <CustomerCombobox id="sf-customer" label="Khách hàng" required value={customer} error={errors.customerId ?? serverErrors.customerId}
                onPick={(c) => { setCustomerTouched(true); setCustomer(c); }} />
              <div className="col-span-2">
                <Input id="sf-address" label="Địa chỉ" required value={address} onChange={(e) => setAddress(e.target.value)} error={errors.address} leadingIcon={<MapPin />} placeholder="Xã, huyện, tỉnh" />
              </div>
              <Select id="sf-systype" label="Loại hệ thống" required placeholder="Chọn loại hệ thống" value={systemType} leadingIcon={<SolarPanelIcon />} error={errors.systemType}
                onChange={(e) => setSystemType(e.target.value as SiteSystemType)} options={SITE_SYSTEM_TYPES.map((s) => ({ value: s, label: SITE_SYSTEM_TYPE_LABELS[s] }))} />
              <Input id="sf-capacity" label="Công suất (kWp)" required inputMode="decimal" value={capacity} onChange={(e) => setCapacity(e.target.value)} error={errors.capacity} leadingIcon={<Zap />} placeholder="1.000,00" />
              <DatePicker id="sf-date" label="Ngày vận hành" required hint="" leadingIcon={<Store />} trailingIcon={<CalendarDays />} triggerInField value={date} onChange={(v) => { setDateTouched(true); setDate(v); }} error={serverErrors.commissioningDate ?? errors.date} />
              <div />
              <Select id="sf-brand" label="Hãng inverter" required placeholder={false} value={brand} leadingIcon={<Monitor />}
                onChange={(e) => { const v = e.target.value as ConnectorVendor; setBrand(v); testGate.invalidate(); setAdapter(v); setConfig({}); setTestResult(null); }}
                options={CONNECTOR_VENDORS.map((v) => ({ value: v, label: shortVendor(v) }))} />
              <Input id="sf-count" label="Số lượng inverter" required type="number" min={1} step={1} inputMode="numeric" value={inverterCount} onChange={(e) => setInverterCount(e.target.value)} error={errors.inverterCount} leadingIcon={<Layers />} />
              <Select id="sf-conn" label="Trạng thái kết nối" required placeholder={false} value={connectionStatus} leadingIcon={<Wifi className="!text-brand-600" />}
                renderValue={(o) => o && <Badge size="chip" tone={o.value === 'da_ket_noi' ? 'success' : 'neutral'} icon={<span aria-hidden className={cn('size-2 rounded-full', o.value === 'da_ket_noi' ? 'bg-brand-600' : 'bg-slate-400')} />}>{o.label}</Badge>}
                onChange={(e) => setConnectionStatus(e.target.value as SiteConnectionStatus)} options={SITE_CONNECTION_STATUSES.map((s) => ({ value: s, label: SITE_CONNECTION_STATUS_LABELS[s] }))} />
              <div />
              <div className="col-span-2">
                <Textarea id="sf-notes" label="Ghi chú" rows={2} leadingIcon={<Pencil />} counterInField limit={SITE_NOTES_MAX} value={notes} onChange={(e) => setNotes(e.target.value)} error={errors.notes} placeholder="Ghi chú thêm về công trình" />
              </div>
            </div>
          </Card>

          <Card headerDivider compactHeader className="!py-3" title="Kết nối dữ liệu" icon={cardIcon(Link2)}>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-start gap-5">
              <Select id="sf-vendor" label="Bộ chuyển đổi (Adapter)" required placeholder="Không kết nối" value={adapter} leadingIcon={<Database />} error={errors.vendor}
                onChange={(e) => { testGate.invalidate(); setAdapter(e.target.value as ConnectorVendor | ''); setConfig({}); setTestResult(null); setServerErrors((p) => ({ ...p, connector: undefined })); }}
                options={(connectors.data ?? CONNECTOR_VENDORS.map((v) => ({ vendor: v, optionLabel: CONNECTOR_VENDOR_LABELS[v] }))).map((c) => ({ value: c.vendor, label: c.optionLabel }))} />
              {adapterInfo?.infoText && (
                <div className="flex items-start gap-3 rounded-control bg-[#e6f6e0] p-2.5 text-xs leading-snug text-ink">
                  <Info size={22} strokeWidth={2} className="mt-0.5 shrink-0 text-brand-700" aria-hidden />
                  <p>{adapterInfo.infoText}</p>
                </div>
              )}
            </div>
            {serverErrors.connector && !advanced && <p role="alert" className="mt-2 text-sm text-sev-high">{serverErrors.connector}</p>}
          </Card>
        </div>

        <div className="space-y-4">
          <Card headerDivider compactHeader className="[&_.leaflet-tile-pane]:[filter:saturate(.9)_sepia(.12)_hue-rotate(30deg)_brightness(.98)]" title="Vị trí công trình" icon={cardIcon(MapPin)}>
            <LocationMap
              height={204}
              marker={hasPin ? { lat: latNum, lng: lngNum, label: name.trim() || undefined } : undefined}
              draggable onChange={(p) => { setLat(p.lat.toFixed(5)); setLng(p.lng.toFixed(5)); }}
              address={address.trim() || 'Chưa nhập địa chỉ'}
              addressAction={(
                <button type="button" aria-expanded={editLocation} onClick={() => setEditLocation((v) => !v)} className="flex items-center gap-1 text-sm font-medium text-brand-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
                  <Pencil size={14} aria-hidden /> Chỉnh sửa
                </button>
              )}
            />
            {editLocation && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <Input id="sf-lat" label="Vĩ độ" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} error={errors.latitude} placeholder="10,5" />
                <Input id="sf-lng" label="Kinh độ" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} error={errors.longitude} placeholder="106,4" />
              </div>
            )}
          </Card>
          <Card headerDivider compactHeader title="Thông tin cần chuẩn bị" icon={cardIcon(ClipboardCheck)}>
            <PrepChecklist items={checklist} onToggle={(id) => { if (id === 'docs') setDocsReady((v) => !v); }} />
          </Card>
        </div>
      </div>
      {serverErrors.form && <p role="alert" className="text-sm text-sev-high">{serverErrors.form}</p>}
      <div className="flex gap-3 border-t border-line pt-2.5">
        <Button type="submit" loading={create.isPending} disabled={!canWrite || busy} className="h-10 w-[184px] !text-base !font-bold"><Save size={18} /> {create.isPending ? 'Đang lưu...' : 'Lưu công trình'}</Button>
        <Button type="button" variant="secondary" loading={saveDraft.isPending} disabled={!canWrite || busy} className="h-10 w-[146px] !text-base !font-bold"
          onClick={(e) => void onDraft(e.currentTarget.form)}><FileText size={18} /> Lưu nháp</Button>
        <Link href="/projects" className="inline-flex h-10 w-[88px] items-center justify-center rounded-control border border-line bg-surface text-base font-bold text-ink hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">Hủy</Link>
      </div>
          <button type="button" aria-expanded={advanced} onClick={() => setAdvanced((v) => !v)} className="mt-1 flex w-full items-center justify-between rounded-card border border-line bg-surface px-5 py-3 text-left text-sm font-semibold text-ink shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600">
            <span>Tùy chọn nâng cao <span className="font-normal text-muted">(mã công trình, giai đoạn vòng đời, tài khoản kết nối, chi tiết inverter)</span></span>
            <ChevronDown size={18} className={advanced ? 'rotate-180' : ''} aria-hidden />
          </button>
            {advanced && (
              <Card headerDivider title="Tùy chọn nâng cao" className="space-y-4">
                <div className="grid grid-cols-2 gap-x-5 gap-y-2">
                  <Input id="sf-code" label="Mã công trình" value={code} onChange={(e) => setCode(e.target.value)} error={serverErrors.code} hint="Để trống nếu chưa có" />
                  <Select id="sf-stage" label="Giai đoạn vòng đời" placeholder={false} value={stage} onChange={(e) => setStage(e.target.value as SiteLifecycleStage)}
                    options={SITE_LIFECYCLE_STAGES.map((s) => ({ value: s, label: SITE_LIFECYCLE_LABELS[s] }))} />
                </div>
                {adapter && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      {fields.map((f) => (
                        <Input key={f.key} id={`sf-cfg-${f.key}`} label={f.label} value={config[f.key] ?? ''}
                          onChange={(e) => { testGate.invalidate(); setConfig((c) => ({ ...c, [f.key]: e.target.value })); setTestResult(null); }} />
                      ))}
                    </div>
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
                    {serverErrors.connector && <p role="alert" className="text-sm text-sev-high">{serverErrors.connector}</p>}
                  </div>
                )}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-ink">Chi tiết inverter (tùy chọn)</h3>
                    <Button type="button" size="sm" variant="secondary" onClick={() => setRows((r) => [...r, { key: ++rowKey, vendor: brand, model: '', serial: '', ratedKw: '' }])}><Plus size={16} /> Thêm inverter</Button>
                  </div>
                  {rows.map((r, i) => (
                    <div key={r.key} className="grid grid-cols-[1.2fr_1fr_1.2fr_0.8fr_auto] items-end gap-3">
                      <Select id={`sf-dv-${r.key}`} label={`Hãng inverter ${i + 1}`} placeholder={false} value={r.vendor} onChange={(e) => updateRow(r.key, { vendor: e.target.value as ConnectorVendor })}
                        options={CONNECTOR_VENDORS.map((v) => ({ value: v, label: CONNECTOR_VENDOR_LABELS[v] }))} />
                      <Input id={`sf-dm-${r.key}`} label="Model" value={r.model} onChange={(e) => updateRow(r.key, { model: e.target.value })} placeholder="SUN2000-100KTL" />
                      <Input id={`sf-ds-${r.key}`} label="Số serial" required value={r.serial} onChange={(e) => updateRow(r.key, { serial: e.target.value })} error={serialDup ? 'Số serial đã tồn tại' : undefined} />
                      <Input id={`sf-dk-${r.key}`} label="Công suất (kW)" inputMode="decimal" value={r.ratedKw} onChange={(e) => updateRow(r.key, { ratedKw: e.target.value })} />
                      <Button type="button" variant="ghost" aria-label={`Xóa inverter ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}><Trash2 size={16} /></Button>
                    </div>
                  ))}
                  {serverErrors.devices && <p role="alert" className="text-sm text-sev-high">{serverErrors.devices}</p>}
                </div>
              </Card>
            )}
    </form>
  );
}
