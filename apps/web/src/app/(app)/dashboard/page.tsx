'use client';
import { Bar, CartesianGrid, ComposedChart, Line, Pie, PieChart, Cell, ResponsiveContainer, XAxis, YAxis, Tooltip } from 'recharts';
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { useAnalysis, useDashboard } from '@/lib/api/hooks';
import { Card } from '@/components/Card';

const sevLabel = { cao: 'Cao', trung_binh: 'Trung bình', thap: 'Thấp' } as const;
const sevColor = { cao: 'bg-red-100 text-red-700', trung_binh: 'bg-amber-100 text-amber-700', thap: 'bg-sky-100 text-sky-700' } as const;
const fmt = (n: number) => n.toLocaleString('vi-VN');
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export default function DashboardPage() {
  const { data, isLoading, error } = useDashboard();
  const analysis = useAnalysis();
  if (isLoading) return <p>Đang tải...</p>;
  if (error || !data) return <p className="text-red-600">Không tải được dữ liệu.</p>;
  const { kpis, plantStatus } = data;
  const ai = data.aiSuggestion;
  const empty = kpis.customers === 0 && kpis.plants === 0;
  const kpiCards = [
    ['Tổng khách hàng', fmt(kpis.customers)],
    ['Số công trình', fmt(kpis.plants)],
    ['Công suất quản lý', `${fmt(kpis.capacityMwp)} MWp`],
    ['Sự cố mở', fmt(kpis.openIncidents)],
  ];
  const pie = [
    { name: 'Đang hoạt động', value: plantStatus.hoat_dong, color: '#16a34a' },
    { name: 'Giảm hiệu suất', value: plantStatus.giam_hieu_suat, color: '#fbbf24' },
    { name: 'Sự cố', value: plantStatus.su_co, color: '#ef4444' },
  ];
  return (
    <div className="space-y-4">
      <h1 className="flex items-center gap-3 text-2xl font-bold">Tổng quan doanh nghiệp {data.simulated && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">mô phỏng</span>}</h1>
      {empty && <p className="rounded-lg border border-dashed border-slate-300 bg-white p-4 text-sm text-slate-600">Chưa có dữ liệu — hãy thêm khách hàng và công trình.</p>}
      <div className="grid grid-cols-4 gap-4">
        {kpiCards.map(([label, value]) => (
          <Card key={label}><p className="text-sm text-slate-500">{label}</p><p className="text-3xl font-bold">{value}</p></Card>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Card className="col-span-2" title={`Sản lượng điện 7 ngày — tổng ${fmt(data.totalEnergyMwh)} MWh`}>
          {data.production.length === 0 ? <p className="py-16 text-center text-sm text-slate-500">Chưa có dữ liệu sản lượng.</p> : <div className="h-64">
            <ResponsiveContainer>
              <ComposedChart data={data.production.map((p) => ({ ...p, label: dm(p.date) }))}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" />
                <YAxis yAxisId="l" />
                <YAxis yAxisId="r" orientation="right" domain={[60, 100]} unit="%" />
                <Tooltip />
                <Bar yAxisId="l" dataKey="energyMwh" name="Sản lượng (MWh)" fill="#86efac" />
                <Line yAxisId="r" dataKey="prPercent" name="Hiệu suất (PR)" stroke="#16a34a" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>}
        </Card>
        <Card title="Trạng thái công trình">
          <div className="flex items-center gap-4">
            <PieChart width={160} height={160}>
              <Pie data={pie} dataKey="value" innerRadius={50} outerRadius={75} isAnimationActive={false}>
                {pie.map((s) => <Cell key={s.name} fill={s.color} />)}
              </Pie>
            </PieChart>
            <ul className="space-y-2 text-sm">
              {pie.map((s) => <li key={s.name}><span className="mr-2 inline-block size-3 rounded" style={{ background: s.color }} />{s.name}: {s.value}</li>)}
            </ul>
          </div>
        </Card>
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Card className="col-span-2" title="Cảnh báo gần đây">
          <table className="w-full text-left text-sm">
            <thead><tr className="text-slate-500"><th>Công trình</th><th>Mức độ</th><th>Mô tả</th><th>Thời gian</th></tr></thead>
            <tbody>
              {data.recentAlerts.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-slate-500">Chưa có cảnh báo.</td></tr>}
              {data.recentAlerts.map((a) => (
                <tr key={a.id} className="border-t border-slate-100">
                  <td className="py-2 font-medium">{a.plantName}</td>
                  <td><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${sevColor[a.severity]}`}>{sevLabel[a.severity]}</span></td>
                  <td>{a.description}</td>
                  <td>{new Date(a.occurredAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        {ai ? (
        <Card className="border-green-200 bg-green-50" title={<span className="flex items-center gap-2"><Sparkles size={18} className="text-green-600" /> Gợi ý phân tích <span className="rounded bg-green-200 px-1.5 text-xs">AI</span></span>}>
          <p className="font-semibold">{ai.headline}</p>
          <p className="mt-1 text-sm">{ai.detail}</p>
          <p className="mt-2 rounded bg-green-100 p-2 text-sm"><b>Khuyến nghị:</b> {ai.recommendation}</p>
          <button className="mt-3 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white" onClick={() => analysis.mutate(ai.alertId)}>Phân tích nguyên nhân</button>
          {analysis.data && (
            <div className="mt-3 text-sm">
              <p><b>Nguyên nhân:</b> {analysis.data.cause} ({analysis.data.confidencePct}%)</p>
              <ul className="list-disc pl-5">{analysis.data.recommendedActions.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
          {ai.siteId && <Link className="mt-2 block text-sm text-sky-700" href={`/sites/${ai.siteId}/monitoring`}>Xem công trình →</Link>}
        </Card>
        ) : (
          <Card title={<span className="flex items-center gap-2"><Sparkles size={18} className="text-green-600" /> Gợi ý phân tích <span className="rounded bg-green-200 px-1.5 text-xs">AI</span></span>}>
            <p className="text-sm text-slate-500">Chưa có gợi ý — AI sẽ phân tích khi công trình có dữ liệu vận hành.</p>
          </Card>
        )}
      </div>
    </div>
  );
}
