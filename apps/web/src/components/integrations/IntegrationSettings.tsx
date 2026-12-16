'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SitePermission, type ConnectorVendor, type IntegrationDto, type IntegrationMode } from '@dt/shared';
import { Badge, Button, Can, Card, ErrorState, Input, LoadingSkeleton, Select, Text, useToast } from '@/core';
import { useAllSites, useAllowRealConnections, useIsDemoOrg } from '@/lib/api/hooks';
import { useIntegrationActions, useIntegrationBrands, useIntegrations } from '@/lib/api/integrations-hooks';
import { toastError } from '@/lib/api/errors';
import { solaxReasonCopy } from './solax-reasons';

const when = (v: string | null) => v ? new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa có';
const statusLabel = { pending: 'Chờ dữ liệu', connected: 'Đã nhận dữ liệu', error: 'Lỗi kết nối', paused: 'Tạm dừng' };

export function IntegrationSettings() {
  const demoOrg = useIsDemoOrg(); const allowReal = useAllowRealConnections();
  const demo = demoOrg && !allowReal; // demo orgs without the allowance cannot save real connections
  const brands = useIntegrationBrands(); const list = useIntegrations(); const sites = useAllSites(); const action = useIntegrationActions(); const { toast } = useToast();
  const [siteId, setSiteId] = useState(''); const [vendor, setVendor] = useState<ConnectorVendor>('deye'); const [mode, setMode] = useState<IntegrationMode>('native');
  const [plantId, setPlantId] = useState(''); const [config, setConfig] = useState<Record<string, string>>({}); const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [solaxMsg, setSolaxMsg] = useState<string | null>(null);
  useEffect(() => { const p = new URLSearchParams(window.location.search); if (p.get('solax') === 'error') setSolaxMsg(solaxReasonCopy(p.get('reason') ?? 'unavailable')); }, []);
  const [editing, setEditing] = useState<IntegrationDto | null>(null);
  const brand = brands.data?.find((b) => b.vendor === vendor);
  const run = (v: Parameters<typeof action.mutate>[0], title: string, clear = false) => action.mutate(v, {
    onSuccess: () => { toast({ title, tone: 'success' }); if (clear) { setCredentials({}); if (v.action === 'create') { setSiteId(''); setPlantId(''); setConfig({}); } } },
    onError: (e) => toastError(toast, e, 'Không thể cập nhật kết nối'),
  });
  const edit = (c: IntegrationDto) => { setEditing(c); setVendor(c.vendor); setMode(c.mode); setSiteId(c.siteId); setPlantId(c.externalPlantId); setConfig(c.config); setCredentials({}); };
  if (brands.isPending || list.isPending || sites.isPending) return <LoadingSkeleton lines={5} />;
  if (brands.error || list.error || sites.error) return <ErrorState message="Không tải được thông tin kết nối inverter." onRetry={() => { void brands.refetch(); void list.refetch(); void sites.refetch(); }} />;
  return (
    <div className="space-y-4">
      <Card title="Kết nối inverter">
        <Text variant="muted">Kết nối dữ liệu thật theo công trình. Deye, Solis và SolaX có adapter API trực tiếp (đang chờ kiểm chứng với tài khoản thật); các hãng còn lại nhận dữ liệu từ bridge qua API có xác thực.</Text>
        {solaxMsg && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{solaxMsg}</p>}
        {demoOrg && allowReal && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">Tổ chức demo được phép có đúng một kết nối dữ liệu thật (SolaX). Kết nối này bị khóa, không thể sửa hoặc đổi xác thực từ giao diện; vẫn có thể đồng bộ.</p>}
        {demo && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">Bạn đang xem giao diện kết nối trong môi trường demo. Để lưu kết nối và thông tin xác thực thật, hãy dùng tổ chức riêng.</p>}
        <Can permission={SitePermission.WRITE}>
          <form className="mt-4 grid max-w-3xl gap-4 sm:grid-cols-2" autoComplete="off" onSubmit={(e) => {
            e.preventDefault();
            if (editing) return;
            run({ action: 'create', input: { siteId, vendor, mode, externalPlantId: plantId, config: mode === 'native' ? config : {}, credentials: mode === 'native' ? credentials : {} } }, 'Đã lưu kết nối. Chọn đồng bộ hoặc gửi dữ liệu từ bridge.', true);
          }}>
            <Select id="integration-site" label="Công trình" required value={siteId} disabled={!!editing} onChange={(e) => setSiteId(e.target.value)} options={(sites.data ?? []).filter((s) => !s.isDraft && (editing?.siteId === s.id || !list.data?.some((c) => c.siteId === s.id))).map((s) => ({ value: s.id, label: s.name }))} />
            <Select id="integration-brand" label="Hãng inverter" required value={vendor} disabled={!!editing} placeholder={false} onChange={(e) => {
              const v = e.target.value as ConnectorVendor; setVendor(v); setConfig({}); setCredentials({}); setMode(brands.data?.find((b) => b.vendor === v)?.native ? 'native' : 'bridge');
            }} options={(brands.data ?? []).map((b) => ({ value: b.vendor, label: b.label }))} />
            <Select id="integration-mode" label="Cách kết nối" value={mode} disabled={!!editing} placeholder={false} onChange={(e) => { setMode(e.target.value as IntegrationMode); setCredentials({}); setConfig({}); }} options={[...(brand?.native ? [{ value: 'native', label: 'API trực tiếp' }] : []), { value: 'bridge', label: 'Bridge gửi dữ liệu chuẩn hóa' }]} />
            <Input id="integration-plant" label="Mã trạm trên hệ thống hãng" required maxLength={120} value={plantId} onChange={(e) => setPlantId(e.target.value)} />
            <p className="text-sm text-muted sm:col-span-2">{brand?.note} Công trình chuyển sang dữ liệu thật sẽ không chạy mô phỏng; dữ liệu mô phỏng cũ được giữ riêng.</p>
            {mode === 'native' && brand?.configFields.map((f) => <Input key={f.key} id={`integration-config-${f.key}`} label={f.label} required={f.required} value={config[f.key] ?? ''} onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })} />)}
            {mode === 'native' && brand?.credentialFields.map((f) => <Input key={f.key} id={`integration-secret-${f.key}`} label={f.label} required={!editing && f.required} type={f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'new-password' : 'off'} value={credentials[f.key] ?? ''} onChange={(e) => setCredentials({ ...credentials, [f.key]: e.target.value })} />)}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              {editing ? <>
                <Button type="button" loading={action.isPending} onClick={() => run({ action: 'config', id: editing.id, body: { externalPlantId: plantId, config } }, 'Đã cập nhật cấu hình')}>Lưu cấu hình</Button>
                {mode === 'native' && <Button type="button" variant="secondary" disabled={!brand?.credentialFields.filter((f) => f.required).every((f) => credentials[f.key]?.trim())} loading={action.isPending} onClick={() => run({ action: 'credentials', id: editing.id, body: { credentials } }, 'Đã cập nhật xác thực', true)}>Thay thông tin xác thực</Button>}
                <Button type="button" variant="secondary" onClick={() => { setEditing(null); setSiteId(''); setPlantId(''); setCredentials({}); setConfig({}); }}>Đóng chỉnh sửa</Button>
              </> : <Button type="submit" loading={action.isPending} disabled={!siteId || demo}>Lưu kết nối</Button>}
            </div>
          </form>
        </Can>
      </Card>
      {(list.data ?? []).length === 0 && <Card><Text>Chưa có kết nối dữ liệu thật.</Text></Card>}
      {(list.data ?? []).map((c) => <Card key={c.id} title={c.siteName}>
        <div className="flex flex-wrap items-center gap-2"><Badge tone={c.status === 'error' ? 'danger' : c.stale ? 'warning' : 'success'}>{statusLabel[c.status]}</Badge><Text>{brands.data?.find((b) => b.vendor === c.vendor)?.label} · {c.mode === 'native' ? 'API trực tiếp' : 'Bridge'} · Mã trạm: {c.externalPlantId}</Text></div>
        {c.statusMessage && <p role="status" className="mt-2 text-sm text-red-700">{c.statusMessage}</p>}
        <p className="mt-2 text-sm text-muted">Lần đồng bộ thành công: {when(c.lastSuccessAt)} · Dữ liệu mới nhất: {when(c.lastSampleAt)}{c.stale ? ' · Dữ liệu chưa có hoặc đã cũ' : ''}</p>
        {c.mode === 'bridge' && <p className="mt-2 break-all text-sm">Bridge gửi POST /api/v1/integrations/{c.id}/readings bằng Bearer token tài khoản có quyền ghi công trình. Chưa có bridge thì kết nối vẫn chờ dữ liệu.</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link href={`/sites/${c.siteId}/monitoring`} className="text-sm text-green-700 underline">Xem giám sát</Link>
          <Can permission={SitePermission.WRITE}>
            {c.mode === 'native' && <Button variant="secondary" loading={action.isPending} disabled={!c.enabled} onClick={() => run({ action: 'sync', id: c.id }, 'Đã đưa yêu cầu đồng bộ vào hàng đợi')}>Đồng bộ ngay</Button>}
            {!c.locked && <Button variant="secondary" loading={action.isPending} onClick={() => run({ action: 'enabled', id: c.id, body: { enabled: !c.enabled } }, c.enabled ? 'Đã tạm dừng kết nối' : 'Đã bật kết nối')}>{c.enabled ? 'Tạm dừng' : 'Bật kết nối'}</Button>}
            {!c.locked && <Button variant="secondary" onClick={() => edit(c)}>Sửa cấu hình / xác thực</Button>}
            {c.locked && <Badge tone="neutral">Đã khóa · dữ liệu thật</Badge>}
          </Can>
        </div>
      </Card>)}
    </div>
  );
}
