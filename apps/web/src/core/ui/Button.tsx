import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from 'react';
import Link from 'next/link';
import { cn } from '../cn';
import { focusRing } from './styles';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700',
  secondary: 'border border-line bg-surface text-ink hover:bg-slate-50',
  danger: 'bg-sev-high text-white hover:bg-red-700',
  ghost: 'text-ink hover:bg-slate-100',
};
const sizes: Record<ButtonSize, string> = { sm: 'whitespace-nowrap px-3 py-1.5 text-xs', md: 'px-4 py-2.5 text-[length:var(--text-body)]' };

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function Button({ variant = 'primary', size = 'md', loading = false, disabled, className, type = 'button', children, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn('inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50', focusRing, variants[variant], sizes[size], className)}
      {...rest}
    >
      {loading ? 'Đang xử lý...' : children}
    </button>
  );
}

export interface LinkButtonProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/** Button-styled Next `Link` for navigation (use `Button` for actions). */
export function LinkButton({ href, variant = 'primary', size = 'md', className, children, ...rest }: LinkButtonProps) {
  return (
    <Link href={href} className={cn('inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors', focusRing, variants[variant], sizes[size], className)} {...rest}>
      {children}
    </Link>
  );
}
