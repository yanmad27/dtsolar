'use client';
import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Sun } from 'lucide-react';
import { useAuth } from '@/lib/api/auth';
import { prepareSignup } from '@/lib/signup';

const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';

export default function SignupPage() {
  const { status, signup } = useAuth();
  const router = useRouter();
  const [f, setF] = useState({ organizationName: '', organizationCode: '', fullName: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));

  useEffect(() => { if (status === 'authed') router.replace('/dashboard'); }, [status, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = prepareSignup(f);
    if ('error' in r) return setError(r.error);
    setBusy(true);
    setError('');
    try {
      await signup(r.body);
    } catch (err) {
      setError((err as Error).message || 'Đăng ký thất bại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-brand-800 to-brand-900 py-8">
      <form onSubmit={submit} className="w-96 space-y-4 rounded-2xl bg-white p-8 shadow-xl">
        <div className="flex items-center gap-2 text-xl font-bold text-brand-800"><Sun className="text-brand-600" /> DT ENERGY AI</div>
        <h1 className="text-lg font-semibold">Đăng ký doanh nghiệp</h1>
        <label className="block text-sm">Tên doanh nghiệp<input className={input} value={f.organizationName} onChange={set('organizationName')} /></label>
        <label className="block text-sm">Mã doanh nghiệp<input className={input} value={f.organizationCode} onChange={set('organizationCode')} placeholder="VD: SOLARABC" /></label>
        <label className="block text-sm">Họ tên<input className={input} value={f.fullName} onChange={set('fullName')} /></label>
        <label className="block text-sm">Email<input className={input} type="email" value={f.email} onChange={set('email')} /></label>
        <label className="block text-sm">Mật khẩu<input className={input} type="password" value={f.password} onChange={set('password')} placeholder="Tối thiểu 8 ký tự" /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button disabled={busy || status === 'loading'} className="w-full rounded-lg bg-brand-600 py-2 font-semibold text-white disabled:opacity-60">{busy ? 'Đang đăng ký...' : 'Đăng ký'}</button>
        <p className="text-center text-sm text-slate-600">Đã có tài khoản? <Link href="/login" className="font-semibold text-brand-700">Đăng nhập</Link></p>
      </form>
    </div>
  );
}
