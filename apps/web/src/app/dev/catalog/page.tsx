'use client';
import { useState } from 'react';
import { PermissionCode } from '@dt/shared';
import { Zap } from 'lucide-react';
import { useAuth } from '@/lib/api/auth';
import {
  BarChart, ComboChart, LinkButton, Text, Badge, Button, Card, Checkbox, DataTable, DatePicker, DetailRow, DonutChart, Drawer, EmptyState, ErrorState, FilterBar, FormField, Input, LineChart, LoadingSkeleton,
  Modal, PageHeader, Select, SidePanel, StatCard, StatusBadge, Tabs, Textarea, ToastProvider, useToast, formatDate, formatKWh, formatMWp, formatNumber, formatPercent, type Column,
} from '@/core';

// Static demo data only: this page never calls the API.
interface Demo { id: string; name: string; mwp: number; status: string }
const demo: Demo[] = [
  { id: '1', name: 'Nhà máy Bình Thuận', mwp: 12.5, status: 'dang_hoat_dong' },
  { id: '2', name: 'Trang trại Ninh Thuận', mwp: 86.24, status: 'giam_hieu_suat' },
  { id: '3', name: 'Mái nhà Long An', mwp: 0.45, status: 'ngung_hoat_dong' },
];
const columns: Column<Demo>[] = [
  { key: 'name', header: 'Công trình', sortable: true },
  { key: 'mwp', header: 'Công suất', sortable: true, align: 'right', cell: (r) => formatMWp(r.mwp) },
  { key: 'status', header: 'Trạng thái', cell: (r) => <StatusBadge kind="site" value={r.status} /> },
];
const days = ['2026-03-01', '2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05'];
const series = days.map((d, i) => ({ d, kwh: 1000 + i * 137.5, kwh2: 900 + i * 90 }));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <Card title={title} className="mb-4">{children}</Card>;
}

function Catalog() {
  const { toast } = useToast();
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [tab, setTab] = useState('a');
  const [sel, setSel] = useState<Demo | null>(demo[0]);
  return (
    <div className="mx-auto max-w-5xl p-6">
      <PageHeader title="Danh mục thành phần" description="Chỉ dành cho phát triển / quản trị. Dữ liệu minh họa (mô phỏng)." />
      <Section title="Định dạng">
        <p className="text-sm">{formatNumber(1000, 2)} · {formatMWp(86.24)} · {formatKWh(1250.5)} · {formatPercent(87.5)} · {formatDate('2026-03-09')}</p>
      </Section>
      <Section title="Thẻ KPI">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Tổng công suất" value={formatMWp(86.24)} delta={4.2} deltaLabel="so với tháng trước" icon={<Zap className="h-4 w-4" />} />
          <StatCard label="Cảnh báo mở" value={formatNumber(12)} delta={-8} simulated />
          <StatCard label="Khách hàng mới" value={formatNumber(24)} deltaAbs={3} deltaLabel="trong 7 ngày qua" />
          <StatCard label="Hiệu suất" value={formatPercent(87.5)} />
          <StatCard label="Đang tải" value="" loading />
        </div>
      </Section>
      <Section title="Biểu mẫu">
        <div className="grid gap-3 md:grid-cols-2">
          <Input id="c-name" label="Tên khách hàng" required hint="Nhập tên đầy đủ" />
          <Input id="c-err" label="Email" error="Email không hợp lệ" defaultValue="abc" />
          <Select id="c-brand" label="Hãng inverter" options={[{ value: 'huawei', label: 'Huawei' }, { value: 'sungrow', label: 'Sungrow' }]} />
          <DatePicker id="c-date" label="Ngày lắp đặt" value="2026-03-09" onChange={() => {}} />
          <Textarea id="c-note" label="Ghi chú" />
          <Checkbox id="c-ok" label="Đồng ý điều khoản" />
          <FormField label="Trường tùy biến" error="Bắt buộc">{(p) => <input {...p} className="rounded-control border border-line px-3 py-2 text-sm" />}</FormField>
        </div>
      </Section>
      <Section title="Nút, nhãn, tab">
        <div className="mb-3 flex flex-wrap gap-2">
          <Button>Chính</Button><Button variant="secondary">Phụ</Button><Button variant="danger">Xóa</Button><Button variant="ghost">Ẩn</Button><Button loading>Lưu</Button><LinkButton href="/dashboard" variant="secondary">Liên kết</LinkButton>
          <Badge tone="success">Hoạt động</Badge><Badge tone="warning">mô phỏng</Badge><StatusBadge kind="severity" value="cao" /><StatusBadge kind="ticket" value="cho_khach_xac_nhan" />
        </div>
        <Tabs items={[{ id: 'a', label: 'Tổng quan' }, { id: 'b', label: 'Lịch sử' }]} value={tab} onChange={setTab} />
      </Section>
      <Section title="Bảng dữ liệu">
        <DataTable caption="Danh sách công trình" columns={columns} rows={demo} rowKey={(r) => r.id} pageSize={2} defaultSort={{ key: 'mwp', dir: 'desc' }}
          filters={<FilterBar onReset={() => {}}><Input id="f-q" label="Tìm kiếm" placeholder="Tên công trình" /></FilterBar>}
          rowActions={(r) => <Button size="sm" variant="ghost" onClick={() => setSel(r)}>Xem</Button>} onRowClick={setSel} />
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <DataTable caption="Đang tải" columns={columns} rows={[]} rowKey={(r) => r.id} loading />
          <DataTable caption="Trống" columns={columns} rows={[]} rowKey={(r) => r.id} emptyTitle="Chưa có công trình" />
          <DataTable caption="Lỗi" columns={columns} rows={[]} rowKey={(r) => r.id} error="Mất kết nối máy chủ" onRetry={() => {}} />
        </div>
      </Section>
      <Section title="Panel chi tiết, Modal, Drawer, Toast">
        {sel && (
          <SidePanel title={sel.name} subtitle="Chi tiết công trình" onClose={() => setSel(null)} className="mb-3 max-w-sm">
            <dl><DetailRow label="Công suất">{formatMWp(sel.mwp)}</DetailRow><DetailRow label="Trạng thái"><StatusBadge kind="site" value={sel.status} /></DetailRow></dl>
          </SidePanel>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setModal(true)}>Mở Modal</Button>
          <Button variant="secondary" onClick={() => setDrawer(true)}>Mở Drawer</Button>
          <Button variant="secondary" onClick={() => toast({ title: 'Đã lưu', description: 'Khách hàng đã được cập nhật', tone: 'success' })}>Toast thành công</Button>
          <Button variant="secondary" onClick={() => toast({ title: 'Có lỗi xảy ra', tone: 'error' })}>Toast lỗi</Button>
        </div>
        <Modal open={modal} onClose={() => setModal(false)} title="Xác nhận xóa" footer={<><Button variant="secondary" onClick={() => setModal(false)}>Hủy</Button><Button variant="danger" onClick={() => setModal(false)}>Xóa</Button></>}>Bạn có chắc muốn xóa khách hàng này?</Modal>
        <Drawer open={drawer} onClose={() => setDrawer(false)} title="Thêm khách hàng"><Input id="d-name" label="Tên" /></Drawer>
      </Section>
      <Section title="Thẻ nhấn mạnh (AI)">
        <Card tone="highlight" title="Gợi ý phân tích" badge={<Badge tone="success">AI</Badge>}><Text variant="headline">Sản lượng giảm</Text><Text lead="Khuyến nghị:">Kiểm tra inverter.</Text></Card>
      </Section>
      <Section title="Trạng thái">
        <div className="grid gap-3 md:grid-cols-3">
          <EmptyState description="Hãy thêm bản ghi đầu tiên" action={<Button size="sm">Thêm mới</Button>} />
          <ErrorState message="Không kết nối được máy chủ" onRetry={() => {}} />
          <LoadingSkeleton lines={4} />
        </div>
      </Section>
      <Section title="Biểu đồ (mô phỏng)">
        <div className="grid gap-4 md:grid-cols-2">
          <LineChart title="Sản lượng theo ngày" unit="kWh" data={series} xKey="d" xType="date" series={[{ key: 'kwh', label: 'Thực tế' }, { key: 'kwh2', label: 'Dự báo' }]} simulated />
          <BarChart title="Sản lượng theo ngày" unit="kWh" data={series} xKey="d" xType="date" series={[{ key: 'kwh', label: 'Thực tế' }]} simulated />
          <ComboChart title="Sản lượng và PR" barUnit="kWh" lineUnit="%" data={series.map((r, i) => ({ ...r, pr: 80 + i }))} xKey="d" xType="date" shortDate bars={[{ key: 'kwh', label: 'Sản lượng' }]} lines={[{ key: 'pr', label: 'PR' }]} simulated />
          <DonutChart title="Cảnh báo theo mức độ" simulated data={[{ name: 'Cao', value: 3, color: '#dc2626' }, { name: 'Trung bình', value: 7, color: '#ea580c' }, { name: 'Thấp', value: 12, color: '#2563eb' }]} />
        </div>
      </Section>
    </div>
  );
}

export default function CatalogPage() {
  const { status, user } = useAuth();
  const dev = process.env.NODE_ENV === 'development';
  const admin = !!user?.permissions.includes(PermissionCode.USERS_WRITE);
  if (!dev && status === 'loading') return <p className="p-6 text-muted">Đang tải...</p>;
  if (!dev && !admin) return <p className="p-6 text-muted">Không tìm thấy trang.</p>;
  return <ToastProvider><Catalog /></ToastProvider>;
}
