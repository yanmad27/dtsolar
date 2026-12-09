'use client';
import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MonitoringPermission } from '@dt/shared';
import { Button, Can, Card, PageHeader, Select, Text, useToast } from '@/core';
import { useSimulateTelemetry, useSites } from '@/lib/api/hooks';

/** Demo tool (moved off the site header): re-arms the output-drop scenario on a chosen site. Permission-gated. */
function DemoTools() {
  const { toast } = useToast();
  const sites = useSites({ page: 1, pageSize: 100 });
  const [siteId, setSiteId] = useState('');
  const items = sites.data?.items ?? [];
  const target = siteId || items[0]?.id || '';
  const simulate = useSimulateTelemetry(target);
  const run = () => simulate.mutate(undefined, {
    onSuccess: () => toast({ title: 'Đã tạo lại kịch bản sụt giảm', description: 'Dữ liệu mô phỏng đang được cập nhật.', tone: 'success' }),
    onError: (e) => toast({ title: 'Không thể tạo lại kịch bản', description: e.message, tone: 'error' }),
  });
  return (
    <Card title="Công cụ demo">
      <div className="max-w-md space-y-3">
        <Text variant="muted">Tạo lại kịch bản sụt giảm sản lượng (mô phỏng) cho một công trình để chạy lại luồng cảnh báo → phân tích AI.</Text>
        <Select id="demo-site" label="Công trình" placeholder={false} value={target} onChange={(e) => setSiteId(e.target.value)} options={items.map((s) => ({ value: s.id, label: s.name }))} />
        <Button variant="secondary" loading={simulate.isPending} disabled={!target} onClick={run}><RefreshCw size={14} /> Tạo lại kịch bản sụt giảm</Button>
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Cài đặt" />
      <Can permission={MonitoringPermission.SIMULATE}><DemoTools /></Can>
    </div>
  );
}
