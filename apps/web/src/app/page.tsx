import Link from 'next/link';
import { BrainCircuit, Database, Plug, Sun } from 'lucide-react';

const pillars = [
  { icon: Database, title: 'Dữ liệu xuyên suốt vòng đời', text: 'Từ tư vấn, khảo sát, báo giá, lắp đặt đến vận hành và bảo trì — một nguồn dữ liệu duy nhất cho mỗi công trình.' },
  { icon: Plug, title: 'Tích hợp đa hãng inverter', text: 'Kết nối nhiều hãng inverter trên cùng một nền tảng, không phụ thuộc một nhà cung cấp.' },
  { icon: BrainCircuit, title: 'AI vận hành chủ động', text: 'Phát hiện sớm bất thường, giải thích nguyên nhân kèm bằng chứng và độ tin cậy, chuyển bảo trì từ bị động sang chủ động.' },
];

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-800 to-brand-900 text-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2 text-lg font-bold"><Sun className="text-green-400" /> DT ENERGY AI</div>
        <Link href="/login" className="rounded-lg border border-white/30 px-4 py-2 text-sm font-semibold hover:bg-white/10">Đăng nhập</Link>
      </header>
      <main className="mx-auto max-w-6xl px-6 pb-16 pt-16">
        <h1 className="max-w-3xl text-4xl font-bold leading-tight md:text-5xl">Một nền tảng – Quản lý toàn bộ vòng đời công trình điện mặt trời.</h1>
        <p className="mt-2 text-xs text-green-100/60">Dữ liệu trong bản dùng thử là dữ liệu mô phỏng.</p>
        <p className="mt-4 max-w-2xl text-green-100/80">Khởi nguồn từ thực tiễn – Đổi mới bằng công nghệ – Phát triển vì tương lai xanh.</p>
        <div className="mt-8 flex gap-3">
          <Link href="/signup" className="rounded-lg bg-brand-600 px-6 py-3 font-semibold text-white hover:bg-green-500">Đăng ký dùng thử</Link>
          <Link href="/login" className="rounded-lg border border-white/30 px-6 py-3 font-semibold hover:bg-white/10">Đăng nhập</Link>
        </div>
        <div className="mt-16 grid gap-4 md:grid-cols-3">
          {pillars.map(({ icon: Icon, title, text }) => (
            <section key={title} className="rounded-xl bg-white/10 p-5">
              <Icon className="text-green-400" />
              <h2 className="mt-3 text-lg font-semibold">{title}</h2>
              <p className="mt-2 text-sm text-green-50/80">{text}</p>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
