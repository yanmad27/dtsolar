'use client';
import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/api/auth';
import { Shell } from '@/components/Shell';

export default function AppLayout({ children }: { children: ReactNode }) {
  const { status, retry } = useAuth();
  const router = useRouter();
  useEffect(() => { if (status === 'anon') router.replace('/login'); }, [status, router]);
  if (status === 'error') {
    return (
      <div className="p-6 text-slate-600">
        <p>Hệ thống đang bận, vui lòng thử lại.</p>
        <button onClick={retry} className="mt-3 rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white">Thử lại</button>
      </div>
    );
  }
  if (status !== 'authed') return <p className="p-6 text-slate-500">Đang tải...</p>;
  return <Shell>{children}</Shell>;
}
