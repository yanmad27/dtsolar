'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Sun } from 'lucide-react';
import { useAuth } from '@/lib/api/auth';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

export default function LoginPage() {
  const { status, login } = useAuth();
  const router = useRouter();
  const [organizationCode, setOrg] = useState('DTSOLAR');
  const [email, setEmail] = useState('admin@dtsolar.vn');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (status === 'authed') router.replace('/dashboard'); }, [status, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login({ organizationCode, email, password });
    } catch (err) {
      setError((err as Error).message || 'Đăng nhập thất bại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-brand-800 to-brand-900">
      <form onSubmit={submit} className="w-96 space-y-4 rounded-2xl bg-white p-8 shadow-xl">
        <div className="flex items-center gap-2 text-xl font-bold text-brand-800"><Sun className="text-brand-600" /> DT ENERGY AI</div>
        <h1 className="text-lg font-semibold">Đăng nhập</h1>
        <label className="block text-sm">Mã doanh nghiệp<input className={input} value={organizationCode} onChange={(e) => setOrg(e.target.value)} /></label>
        <label className="block text-sm">Email<input className={input} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block text-sm">Mật khẩu<input className={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button disabled={busy || status === 'loading'} className="w-full rounded-lg bg-brand-600 py-2 font-semibold text-white disabled:opacity-60">{busy ? 'Đang đăng nhập...' : 'Đăng nhập'}</button>
        <p className="text-center text-xs text-slate-500">Dữ liệu trong bản dùng thử là dữ liệu mô phỏng.</p>
        <p className="text-center text-sm text-slate-600">Chưa có tài khoản? <Link href="/signup" className="font-semibold text-brand-700">Đăng ký doanh nghiệp</Link></p>
      </form>
    </div>
  );
}
