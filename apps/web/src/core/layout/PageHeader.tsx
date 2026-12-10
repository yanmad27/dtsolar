import type { ReactNode } from 'react';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-[18px] mt-1.5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-[length:var(--text-page-title)] font-black leading-tight tracking-[0.016em] text-ink">{title}</h1>
        {description && <p className="mt-1 text-[length:var(--text-body)] text-muted">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
