'use client';
import { useState } from 'react';
import Link from 'next/link';
import { SitePermission, type ConnectorVendor, type IntegrationDto, type IntegrationMode } from '@dt/shared';
import { Badge, Button, Can, Card, ErrorState, Input, LoadingSkeleton, Select, Text, VN_OFFSET_MS, formatVnInstant, useToast } from '@/core';
import { useAllowRealConnections, useIsDemoOrg } from '@/lib/api/hooks';
import { useIntegrationActions, useIntegrationBrands, useSiteIntegration } from '@/lib/api/integrations-hooks';
import { toastError } from '@/lib/api/errors';
import { fieldHelp } from './field-help';

/** dd/MM/yyyy HH:mm in Vietnam time. */
export function formatSyncTime(v: string | null): string {
  const d = v ? new Date(v) : null;
  if (!d || Number.isNaN(d.getTime())) return 'Chưa có';
  return `${formatVnInstant(d)} ${new Date(d.getTime() + VN_OFFSET_MS).toISOString().slice(11, 16)}`;
}
const statusLabel = { pending: 'Chờ dữ liệu', connected: 'Đã nhận dữ liệu', error: 'Lỗi kết nối', paused: 'Tạm dừng' };

/** "Kết nối inverter" card of one site: configure, see status, edit config/credentials, pause/resume, sync. Secrets are write-only. */
export function SiteConnectionCard({ siteId, connectorVendor = null }: { siteId: string; connectorVendor?: ConnectorVendor | null }) {
  const demoOrg = useIsDemoOrg(); const allowReal = useAllowRealConnections();
  const demo = demoOrg && !allowReal; // demo orgs without the allowance cannot save real connections
  const brands = useIntegrationBrands(); const site = useSiteIntegration(siteId); const action = useIntegrationActions(); const { toast } = useToast();
  const [vendor, setVendor] = useState<ConnectorVendor>(connectorVendor ?? 'deye');
  const [modeChoice, setModeChoice] = useState<IntegrationMode | null>(null); // null = follow the brand default (native when the brand has an adapter)
  const [plantId, setPlantId] = useState(''); const [config, setConfig] = useState<Record<string, string>>({}); const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const c = site.connection;
  const mode: IntegrationMode = modeChoice ?? (brands.data?.find((b) => b.vendor === vendor)?.native ? 'native' : 'bridge');
  const brand = brands.data?.find((b) => b.vendor === (editing && c ? c.vendor : vendor));
  const run = (v: Parameters<typeof action.mutate>[0], title: string, clear = false, after?: () => void) => action.mutate(v, {
    onSuccess: () => { toast({ title, tone: 'success' }); if (clear) setCredentials({}); after?.(); },
    onError: (e) => toastError(toast, e, 'Không thể cập nhật kết nối'),
    onSettled: () => action.reset(), // drop the submitted variables (plaintext credentials) from the mutation state, success or error
  });
  const startEdit = (x: IntegrationDto) => { setEditing(true); setPlantId(x.externalPlantId); setConfig(x.config); setCredentials({}); };
  const stopEdit = () => { setEditing(false); setPlantId(''); setConfig({}); setCredentials({}); };
  if (brands.isPending || site.isPending) return <Card title="Kết nối inverter"><LoadingSkeleton lines={4} /></Card>;
  if (brands.error || site.error) return <Card title="Kết nối inverter"><ErrorState message="Không tải được thông tin kết nối inverter." onRetry={() => { void brands.refetch(); void site.refetch(); }} /></Card>;
  const fields = (m: IntegrationMode, secretRequired: boolean) => m === 'native' && brand && <>
    {brand.configFields.map((f) => <Input key={f.key} id={`integration-config-${f.key}`} label={f.label} required={f.required} value={config[f.key] ?? ''} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} />)}
    {brand.credentialFields.map((f) => <Input key={f.key} id={`integration-secret-${f.key}`} label={f.label} hint={fieldHelp(brand.vendor, f.key)} required={secretRequired && f.required} type={f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : 'off'} value={credentials[f.key] ?? ''} onChange={(e) => setCredentials({ ...credentials, [f.key]: e.target.value })} />)}
  </>;
  const notices = <>
    {demoOrg && allowReal && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">Tổ chức demo được phép có đúng một kết nối dữ liệu thật (SolaX). Kết nối này bị khóa, không thể sửa hoặc đổi xác thực từ giao diện; vẫn có thể đồng bộ.</p>}
    {demo && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">Bạn đang xem giao diện kết nối trong môi trường demo. Để lưu kết nối và thông tin xác thực thật, hãy dùng tổ chức riêng.</p>}
  </>;

  if (!c) {
    return (
      <Card title="Kết nối inverter">
        <Text variant="muted">Kết nối dữ liệu thật cho công trình này. Deye, Solis và SolaX có adapter API trực tiếp (đang chờ kiểm chứng với tài khoản thật); các hãng còn lại chưa hỗ trợ kết nối trực tiếp và nhận dữ liệu từ bridge qua API có xác thực.</Text>
        {notices}
        <Can permission={SitePermission.WRITE} fallback={<Text className="mt-3">Công trình chưa có kết nối dữ liệu thật.</Text>}>
          <form className="mt-4 grid max-w-3xl gap-4 sm:grid-cols-2" autoComplete="off" onSubmit={(e) => {
            e.preventDefault();
            run({ action: 'create', input: { siteId, vendor, mode, externalPlantId: plantId, config: mode === 'native' ? config : {}, credentials: mode === 'native' ? credentials : {} } },
              'Đã lưu kết nối. Chọn đồng bộ hoặc gửi dữ liệu từ bridge.', true, () => { setPlantId(''); setConfig({}); });
          }}>
            <Select id="integration-brand" label="Hãng inverter" required value={vendor} placeholder={false} onChange={(e) => {
              const v = e.target.value as ConnectorVendor; setVendor(v); setConfig({}); setCredentials({}); setModeChoice(null);
            }} options={(brands.data ?? []).map((b) => ({ value: b.vendor, label: b.native ? b.label : `${b.label} — chưa hỗ trợ kết nối trực tiếp` }))} />
            <Select id="integration-mode" label="Cách kết nối" value={mode} placeholder={false} onChange={(e) => { setModeChoice(e.target.value as IntegrationMode); setCredentials({}); setConfig({}); }} options={[...(brand?.native ? [{ value: 'native', label: 'API trực tiếp' }] : []), { value: 'bridge', label: 'Bridge gửi dữ liệu chuẩn hóa' }]} />
            <Input id="integration-plant" label="Mã trạm trên hệ thống hãng" required maxLength={120} value={plantId} onChange={(e) => setPlantId(e.target.value)} />
            <p className="text-sm text-muted sm:col-span-2">{brand?.note} Công trình chuyển sang dữ liệu thật sẽ không chạy mô phỏng; dữ liệu mô phỏng cũ được giữ riêng.</p>
            {fields(mode, true)}
            <div className="sm:col-span-2"><Button type="submit" loading={action.isPending} disabled={demo || !plantId.trim()}>Lưu kết nối</Button></div>
          </form>
        </Can>
      </Card>
    );
  }

  return (
    <Card title="Kết nối inverter">
      {notices}
      <div className="mt-3 flex flex-wrap items-center gap-2"><Badge tone={c.status === 'error' ? 'danger' : c.stale ? 'warning' : 'success'}>{statusLabel[c.status]}</Badge><Text>{brands.data?.find((b) => b.vendor === c.vendor)?.label ?? c.vendor} · {c.mode === 'native' ? 'API trực tiếp' : 'Bridge'} · Mã trạm: {c.externalPlantId}</Text></div>
      {c.statusMessage && <p role="status" className="mt-2 text-sm text-red-700">{c.statusMessage}</p>}
      <p className="mt-2 text-sm text-muted">Lần đồng bộ thành công: {formatSyncTime(c.lastSuccessAt)} · Dữ liệu mới nhất: {formatSyncTime(c.lastSampleAt)}{c.stale ? ' · Dữ liệu chưa có hoặc đã cũ' : ''}</p>
      {c.mode === 'native' && <p className="mt-2 text-sm">Thông tin xác thực: {c.hasCredentials ? 'Đã lưu' : 'Chưa có'}</p>}
      {c.mode === 'bridge' && <p className="mt-2 break-all text-sm">Bridge gửi POST /api/v1/integrations/{c.id}/readings bằng Bearer token tài khoản có quyền ghi công trình. Chưa có bridge thì kết nối vẫn chờ dữ liệu.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Link href={`/sites/${c.siteId}/monitoring`} className="text-sm text-green-700 underline">Xem giám sát</Link>
        <Can permission={SitePermission.WRITE}>
          {c.mode === 'native' && <Button variant="secondary" loading={action.isPending} disabled={!c.enabled} onClick={() => run({ action: 'sync', id: c.id }, 'Đã đưa yêu cầu đồng bộ vào hàng đợi')}>Đồng bộ ngay</Button>}
          {!c.locked && <Button variant="secondary" loading={action.isPending} onClick={() => run({ action: 'enabled', id: c.id, body: { enabled: !c.enabled } }, c.enabled ? 'Đã tạm dừng kết nối' : 'Đã bật kết nối')}>{c.enabled ? 'Tạm dừng' : 'Bật kết nối'}</Button>}
          {!c.locked && !editing && <Button variant="secondary" onClick={() => startEdit(c)}>Sửa cấu hình / xác thực</Button>}
          {c.locked && <Badge tone="neutral">Đã khóa · dữ liệu thật</Badge>}
        </Can>
      </div>
      {editing && !c.locked && <Can permission={SitePermission.WRITE}>
        <form className="mt-4 grid max-w-3xl gap-4 sm:grid-cols-2" autoComplete="off" onSubmit={(e) => e.preventDefault()}>
          <Input id="integration-plant" label="Mã trạm trên hệ thống hãng" required maxLength={120} value={plantId} onChange={(e) => setPlantId(e.target.value)} />
          {fields(c.mode, false)}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="button" loading={action.isPending} onClick={() => run({ action: 'config', id: c.id, body: { externalPlantId: plantId, config } }, 'Đã cập nhật cấu hình')}>Lưu cấu hình</Button>
            {c.mode === 'native' && <Button type="button" variant="secondary" disabled={!brand?.credentialFields.filter((f) => f.required).every((f) => credentials[f.key]?.trim())} loading={action.isPending} onClick={() => run({ action: 'credentials', id: c.id, body: { credentials } }, 'Đã cập nhật xác thực', true)}>Thay thông tin xác thực</Button>}
            <Button type="button" variant="secondary" onClick={stopEdit}>Đóng chỉnh sửa</Button>
          </div>
        </form>
      </Can>}
    </Card>
  );
}
