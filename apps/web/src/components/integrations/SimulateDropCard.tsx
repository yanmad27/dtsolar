'use client';
import { RefreshCw } from 'lucide-react';
import { MonitoringPermission } from '@dt/shared';
import { Button, Can, Card, Text, useToast } from '@/core';
import { toastError } from '@/lib/api/errors';
import { useSimulateTelemetry } from '@/lib/api/hooks';

/** Demo tool for one SIMULATED site (the caller never mounts it on a vendor site): re-creates the output-drop episode. */
export function SimulateDropCard({ siteId }: { siteId: string }) {
  const { toast } = useToast();
  const simulate = useSimulateTelemetry(siteId);
  const run = () => simulate.mutate(undefined, {
    onSuccess: () => toast({ title: 'Đã chạy mô phỏng sụt giảm', description: 'Nếu cảnh báo mẫu đã xử lý xong, hãy bấm "Đặt lại kịch bản demo" trong Cài đặt để chạy lại luồng.', tone: 'success' }),
    onError: (e) => toastError(toast, e, 'Không thể chạy mô phỏng'),
  });
  return (
    <Can permission={MonitoringPermission.SIMULATE}>
      <Card title="Công cụ demo">
        <Text variant="muted">Tạo lại đợt sụt giảm sản lượng (mô phỏng) cho công trình này, chỉ có tác dụng khi cảnh báo mẫu còn mở.</Text>
        <div className="mt-3"><Button variant="secondary" loading={simulate.isPending} onClick={run}><RefreshCw size={14} /> Chạy mô phỏng sụt giảm</Button></div>
      </Card>
    </Can>
  );
}
