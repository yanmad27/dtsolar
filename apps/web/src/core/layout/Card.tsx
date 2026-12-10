import type { ReactNode } from 'react';
import { cn } from '../cn';

export type CardTone = 'default' | 'highlight' | 'green' | 'blue';

const toneBox: Record<CardTone, string> = {
  default: 'border-line-card bg-surface',
  highlight: 'border-brand-100 bg-brand-50',
  green: 'border-brand-100 bg-brand-50',
  blue: 'border-sev-low-bg bg-blue-50',
};
const toneIcon: Record<CardTone, string> = { default: 'text-brand-600', highlight: 'text-brand-600', green: 'text-brand-600', blue: 'text-sev-low' };

export interface CardProps {
  title?: ReactNode;
  /** Icon shown before the title. */
  icon?: ReactNode;
  /** Badge shown right after the title (e.g. an "AI" chip). */
  badge?: ReactNode;
  actions?: ReactNode;
  /** `green`/`highlight` = green tint (AI suggestions); `blue` = info tint. */
  tone?: CardTone;
  children: ReactNode;
  className?: string;
  /** Thin divider under the header row (design 01/06 cards). */
  headerDivider?: boolean;
  /** Shorter header row (smaller gap under the title/divider and tighter divider padding). */
  compactHeader?: boolean;
}

export function Card({ title, icon, badge, actions, tone = 'default', children, className, headerDivider, compactHeader }: CardProps) {
  return (
    <section className={cn('rounded-[14px] border p-5 shadow-card', toneBox[tone], className)}>
      {(title || actions) && (
        <div className={cn('flex items-center justify-between gap-2', headerDivider ? (compactHeader ? '-mx-5 mb-3 border-b border-line px-5 pb-2' : '-mx-5 mb-4 border-b border-line px-5 pb-3') : (compactHeader ? 'mb-2' : 'mb-3'))}>
          {title && (
            <h2 className="flex items-center gap-2 text-[length:var(--text-card-title)] font-bold">
              {icon && <span className={toneIcon[tone]} aria-hidden="true">{icon}</span>}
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
  body: 'text-[length:var(--text-body)] text-ink',
  label: 'text-[length:var(--text-label)] text-ink',
  muted: 'text-sm text-muted',
};

/** Paragraph with core typography; `label` renders `lead` in bold before the text. */
export function Text({ variant = 'body', lead, className, children }: { variant?: TextVariant; lead?: string; className?: string; children: ReactNode }) {
  return <p className={cn(textClass[variant], className)}>{lead && <b>{lead} </b>}{children}</p>;
}
