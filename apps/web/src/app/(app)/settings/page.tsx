'use client';
import { IntegrationSettings } from '@/components/integrations/IntegrationSettings';
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MonitoringPermission } from '@dt/shared';
import { Button, Can, Card, Input, PageHeader, Select, Text, useToast } from '@/core';
import { toastError } from '@/lib/api/errors';
import { useAllSites, useSimulateTelemetry } from '@/lib/api/hooks';

/** Demo tool (moved off the site header): re-arms the output-drop scenario on a chosen site. Permission-gated. */
function DemoTools() {
  const { toast } = useToast();
  // All pages are loaded, so every site is selectable; the box narrows the list client-side.
  const [search, setSearch] = useState('');
  const all = (useAllSites().data ?? []).filter((s) => s.telemetrySource !== 'vendor');
  const term = search.trim().toLowerCase();
  const found = term ? all.filter((s) => s.name.toLowerCase().includes(term)) : all;
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const items = picked && !found.some((s) => s.id === picked.id) ? [picked, ...found] : found; // keep the chosen site selectable while searching
  const target = picked?.id ?? found[0]?.id ?? '';
  const simulate = useSimulateTelemetry(target);
  const run = () => simulate.mutate(undefined, {
    onSuccess: () => toast({ title: 'Đã chạy mô phỏng sụt giảm', description: 'Nếu cảnh báo mẫu đã xử lý xong, cần đặt lại dữ liệu demo để chạy lại luồng.', tone: 'success' }),
    onError: (e) => toastError(toast, e, 'Không thể chạy mô phỏng'),
  });
  return (
    <Card title="Công cụ demo">
      <div className="max-w-md space-y-3">
        <Text variant="muted">Tạo lại đợt sụt giảm sản lượng (mô phỏng) cho một công trình, chỉ có tác dụng khi cảnh báo mẫu còn mở. Sau khi đã xử lý xong, cần đặt lại dữ liệu demo (do người vận hành thực hiện) mới chạy lại được luồng cảnh báo → phân tích AI.</Text>
        <Input id="demo-site-search" label="Tìm công trình" placeholder="Nhập tên công trình để tìm..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select id="demo-site" label="Công trình" placeholder={false} value={target} onChange={(e) => setPicked(items.find((s) => s.id === e.target.value) ?? null)} options={items.map((s) => ({ value: s.id, label: s.name }))} />
        {all.length > 0 && found.length === 0 && <Text variant="muted">Không có công trình phù hợp.</Text>}
        <Button variant="secondary" loading={simulate.isPending} disabled={!target} onClick={run}><RefreshCw size={14} /> Chạy mô phỏng sụt giảm</Button>
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Cài đặt" />
      <IntegrationSettings />
      <Can permission={MonitoringPermission.SIMULATE}><DemoTools /></Can>
    </div>
  );
}
