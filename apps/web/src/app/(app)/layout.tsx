'use client';
import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/api/auth';
import { Shell } from '@/components/Shell';

export default function AppLayout({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  useEffect(() => { if (status === 'anon') router.replace('/login'); }, [status, router]);
  if (status !== 'authed') return <p className="p-6 text-slate-500">Đang tải...</p>;
  return <Shell>{children}</Shell>;
}
