import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sun } from 'lucide-react';
import { login } from '../../api/hooks';
import { setToken } from '../../api/client';

export function LoginPage() {
  const [tenant, setTenant] = useState('DTSOLAR');
  const [email, setEmail] = useState('admin@dtsolar.vn');
  const [password, setPassword] = useState('demo123');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      setToken((await login({ tenant, email, password })).token);
      navigate('/dashboard');
    } catch (err) {
      setError((err as Error).message);
    }
  }
  const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-brand-800 to-brand-900">
      <form onSubmit={submit} className="w-96 space-y-4 rounded-2xl bg-white p-8 shadow-xl">
        <div className="flex items-center gap-2 text-xl font-bold text-brand-800"><Sun className="text-brand-600" /> DT ENERGY AI</div>
        <h1 className="text-lg font-semibold">Đăng nhập</h1>
        <label className="block text-sm">Doanh nghiệp<input className={input} value={tenant} onChange={(e) => setTenant(e.target.value)} /></label>
        <label className="block text-sm">Email<input className={input} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block text-sm">Mật khẩu<input className={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button className="w-full rounded-lg bg-brand-600 py-2 font-semibold text-white">Đăng nhập</button>
      </form>
    </div>
  );
}
