'use client';
import { IntegrationSettings } from '@/components/integrations/IntegrationSettings';
import { useState } from 'react';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { MonitoringPermission } from '@dt/shared';
import { Button, Can, Card, Input, Modal, PageHeader, Select, Text, useToast } from '@/core';
import { toastError } from '@/lib/api/errors';
import { useAllSites, useResetDemoScenario, useSimulateTelemetry } from '@/lib/api/hooks';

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
    onSuccess: () => toast({ title: 'Đã chạy mô phỏng sụt giảm', description: 'Nếu cảnh báo mẫu đã xử lý xong, hãy bấm "Đặt lại kịch bản demo" để chạy lại luồng.', tone: 'success' }),
    onError: (e) => toastError(toast, e, 'Không thể chạy mô phỏng'),
  });
  const reset = useResetDemoScenario();
  const [confirming, setConfirming] = useState(false);
  const doReset = () => reset.mutate(undefined, {
    onSuccess: (r) => {
      setConfirming(false);
      toast(r.reset
        ? { title: 'Đã đặt lại kịch bản demo', description: 'Cảnh báo mẫu đã mở lại, có thể chạy lại phân tích AI và tạo phiếu bảo trì.', tone: 'success' }
        : { title: 'Kịch bản demo đã sẵn sàng', description: 'Cảnh báo mẫu đang mở, không có gì cần đặt lại.', tone: 'info' });
    },
    onError: (e) => { setConfirming(false); toastError(toast, e, 'Không thể đặt lại kịch bản demo'); },
  });
  return (
    <Card title="Công cụ demo">
      <div className="max-w-md space-y-3">
        <Text variant="muted">Tạo lại đợt sụt giảm sản lượng (mô phỏng) cho một công trình, chỉ có tác dụng khi cảnh báo mẫu còn mở. Sau khi đã xử lý xong phiếu bảo trì, bấm "Đặt lại kịch bản demo" để mở lại cảnh báo mẫu và chạy lại luồng cảnh báo → phân tích AI → phiếu bảo trì.</Text>
        <Input id="demo-site-search" label="Tìm công trình" placeholder="Nhập tên công trình để tìm..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select id="demo-site" label="Công trình" placeholder={false} value={target} onChange={(e) => setPicked(items.find((s) => s.id === e.target.value) ?? null)} options={items.map((s) => ({ value: s.id, label: s.name }))} />
        {all.length > 0 && found.length === 0 && <Text variant="muted">Không có công trình phù hợp.</Text>}
        <Button variant="secondary" loading={simulate.isPending} disabled={!target} onClick={run}><RefreshCw size={14} /> Chạy mô phỏng sụt giảm</Button>
        <Button variant="secondary" onClick={() => setConfirming(true)}><RotateCcw size={14} /> Đặt lại kịch bản demo</Button>
      </div>
      <Modal open={confirming} onClose={() => { if (!reset.isPending) setConfirming(false); }} title="Đặt lại kịch bản demo?"
        footer={<>
          <Button variant="secondary" disabled={reset.isPending} onClick={() => setConfirming(false)}>Hủy</Button>
          <Button loading={reset.isPending} onClick={doReset}>Đặt lại</Button>
        </>}>
        <Text>Cảnh báo mẫu đã xử lý sẽ được mở lại để chạy lại luồng demo. Phiếu bảo trì đã hoàn thành được giữ nguyên làm lịch sử; các cảnh báo và phiếu khác không bị ảnh hưởng.</Text>
      </Modal>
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
