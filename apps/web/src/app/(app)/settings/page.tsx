'use client';
import Link from 'next/link';
import { SolaxOAuthBanner } from '@/components/integrations/SolaxOAuthBanner';
import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { MonitoringPermission } from '@dt/shared';
import { Button, Can, Card, Modal, PageHeader, Text, useToast } from '@/core';
import { toastError } from '@/lib/api/errors';
import { useResetDemoScenario } from '@/lib/api/hooks';

/** Org-wide demo tool: re-arms the sample output-drop scenario for the whole demo org. Permission-gated. */
function DemoTools() {
  const { toast } = useToast();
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
        <Text variant="muted">Sau khi đã xử lý xong phiếu bảo trì, bấm "Đặt lại kịch bản demo" để mở lại cảnh báo mẫu và chạy lại luồng cảnh báo → phân tích AI → phiếu bảo trì. Chạy mô phỏng sụt giảm cho từng công trình nằm trên trang công trình.</Text>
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
      <SolaxOAuthBanner />
      <Card title="Kết nối inverter"><Text>Kết nối inverter được cấu hình trên trang từng công trình. <Link href="/projects" className="font-medium text-brand-700 hover:underline">Mở danh sách công trình</Link></Text></Card>
      <Can permission={MonitoringPermission.SIMULATE}><DemoTools /></Can>
    </div>
  );
}
