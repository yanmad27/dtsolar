import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { Providers } from '@/components/Providers';
import './globals.css';

export const metadata: Metadata = {
  title: 'DT ENERGY AI - Nền tảng quản lý thông minh cho doanh nghiệp điện mặt trời',
  description: 'Một nền tảng – Quản lý toàn bộ vòng đời công trình điện mặt trời.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
