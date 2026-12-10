import Link from 'next/link';
import { BrainCircuit, Database, Plug, Sun } from 'lucide-react';

const pillars = [
  { icon: Database, title: 'Dữ liệu xuyên suốt vòng đời', text: 'Từ tư vấn, khảo sát, báo giá, lắp đặt đến vận hành và bảo trì — một nguồn dữ liệu duy nhất cho mỗi công trình.' },
  { icon: Plug, title: 'Tích hợp đa hãng inverter', text: 'Kết nối nhiều hãng inverter trên cùng một nền tảng, không phụ thuộc một nhà cung cấp.' },
  { icon: BrainCircuit, title: 'AI vận hành chủ động', text: 'Phát hiện sớm bất thường, giải thích nguyên nhân kèm bằng chứng và độ tin cậy, chuyển bảo trì từ bị động sang chủ động.' },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-page text-ink">
      <main>
      <div className="bg-gradient-to-b from-brand-800 to-brand-900 text-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 text-lg font-bold"><Sun className="text-green-400" /> DT ENERGY AI</div>
        <Link href="/login" className="rounded-lg border border-white/30 px-4 py-2 text-sm font-semibold hover:bg-white/10">Đăng nhập</Link>
      </header>
      <div className="mx-auto max-w-6xl px-6 pb-14 pt-10 md:pt-14">
        <h1 className="max-w-3xl text-4xl font-bold leading-tight md:text-5xl">Một nền tảng – Quản lý toàn bộ vòng đời công trình điện mặt trời.</h1>
        <p className="mt-2 text-sm text-green-100">Dữ liệu trong bản dùng thử là dữ liệu mô phỏng.</p>
        <p className="mt-4 max-w-2xl text-lg text-green-50">Khởi nguồn từ thực tiễn – Đổi mới bằng công nghệ – Phát triển vì tương lai xanh.</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/signup" className="rounded-lg bg-brand-700 px-6 py-3 font-semibold text-white ring-1 ring-green-300/50 hover:bg-brand-600">Đăng ký dùng thử</Link>
          <Link href="/login" className="rounded-lg border border-white/30 px-6 py-3 font-semibold hover:bg-white/10">Đăng nhập</Link>
        </div>
      </div>
      </div>
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid gap-4 md:grid-cols-3">
          {pillars.map(({ icon: Icon, title, text }) => (
            <section key={title} className="rounded-card border border-line-card bg-surface p-5 shadow-card">
              <Icon className="text-brand-600" />
              <h2 className="mt-3 text-lg font-semibold text-ink">{title}</h2>
              <p className="mt-2 text-sm text-muted">{text}</p>
            </section>
          ))}
        </div>
      </div>
      </main>
    </div>
  );
}
