import type { ReactNode } from 'react';
import { cn } from '../cn';

export type CardTone = 'default' | 'highlight';

export interface CardProps {
  title?: ReactNode;
  /** Icon shown before the title. */
  icon?: ReactNode;
  /** Badge shown right after the title (e.g. an "AI" chip). */
  badge?: ReactNode;
  actions?: ReactNode;
  /** `highlight` = green tint, for AI suggestions. */
  tone?: CardTone;
  children: ReactNode;
  className?: string;
}

export function Card({ title, icon, badge, actions, tone = 'default', children, className }: CardProps) {
  return (
    <section className={cn('rounded-card border p-4 shadow-card', tone === 'highlight' ? 'border-brand-100 bg-brand-50' : 'border-line bg-surface', className)}>
      {(title || actions) && (
        <div className="mb-3 flex items-center justify-between gap-2">
          {title && (
            <h2 className="flex items-center gap-2 text-base font-semibold">
              {icon && <span className="text-brand-600" aria-hidden="true">{icon}</span>}
              {title}
              {badge}
            </h2>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export type TextVariant = 'headline' | 'body' | 'label' | 'muted';
const textClass: Record<TextVariant, string> = {
  headline: 'font-semibold text-ink',
  body: 'text-sm text-ink',
  label: 'text-sm text-ink',
  muted: 'text-sm text-muted',
};

/** Paragraph with core typography; `label` renders `lead` in bold before the text. */
export function Text({ variant = 'body', lead, className, children }: { variant?: TextVariant; lead?: string; className?: string; children: ReactNode }) {
  return <p className={cn(textClass[variant], className)}>{lead && <b>{lead} </b>}{children}</p>;
}
