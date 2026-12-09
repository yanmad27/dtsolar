'use client';
import { useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../cn';
import { Field } from './Field';
import { controlBase } from './styles';

export interface SelectOption {
  value: string;
  label: string;
}
export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id'> {
  id: string;
  label: string;
  options: SelectOption[];
  /** Empty-option text; `false` renders no empty option (for required selects that always hold a value). */
  placeholder?: string | false;
  error?: string;
  hint?: string;
  /** Icon shown inside the control, left. */
  leadingIcon?: ReactNode;
  /** Filter-bar variant: the label sits inside the control (`Trạng thái: Tất cả`) instead of above it. */
  inlineLabel?: boolean;
  /** Custom rendering of the selected value (e.g. a green pill); the native select stays on top, transparent, for a11y. */
  renderValue?: (option: SelectOption | undefined) => ReactNode;
}

export function Select({ id, label, options, placeholder = 'Chọn...', error, hint, required, className, leadingIcon, inlineLabel, renderValue, ...rest }: SelectProps) {
  // Mirrors the native initial selection: defaultValue, else '' (placeholder option) or the first option.
  const [inner, setInner] = useState(rest.defaultValue !== undefined ? String(rest.defaultValue) : placeholder === false ? (options[0]?.value ?? '') : '');
  const current = rest.value ?? inner;
  const unmatched = placeholder === false && current !== undefined && !options.some((o) => o.value === String(current));
  const described = error || hint ? `${id}-msg` : undefined;
  const opts = (
    <>
      {placeholder !== false && <option value="">{placeholder}</option>}
      {unmatched && <option value={String(current)} disabled hidden>Chọn...</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </>
  );
  if (!leadingIcon && !inlineLabel && !renderValue) {
    return (
      <Field id={id} label={label} required={required} error={error} hint={hint}>
        <div className="relative">
          <select id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={described} className={cn(controlBase, 'appearance-none pr-9', className)} {...rest}>{opts}</select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        </div>
      </Field>
    );
  }
  const icon = leadingIcon && <span className="pointer-events-none flex text-muted [&>svg]:size-4" aria-hidden="true">{leadingIcon}</span>;
  const chevron = <ChevronDown className="pointer-events-none size-4 shrink-0 text-muted" aria-hidden />;
  const select = (
    <select id={id} required={required} aria-invalid={error ? true : undefined} aria-describedby={described}
      className={cn('min-w-0 flex-1 appearance-none bg-transparent py-2 text-[length:var(--text-body)] text-ink focus-visible:outline-none disabled:cursor-not-allowed', inlineLabel ? 'pl-0' : '', renderValue ? 'relative z-10 text-transparent' : '')} {...rest} onChange={(e) => { setInner(e.target.value); rest.onChange?.(e); }}>{opts}</select>
  );
  const shell = (
    <div className={cn('flex h-[42px] items-center gap-2 rounded-control border border-line bg-surface px-3 focus-within:ring-2 focus-within:ring-brand-600 aria-[invalid=true]:border-sev-high', className)} aria-invalid={error ? true : undefined}>
      {icon}
      {inlineLabel && <label htmlFor={id} className="shrink-0 text-sm text-muted">{label}:</label>}
      {renderValue ? (
        <div className="relative flex min-w-0 flex-1 items-center">
          <span data-testid="select-value" aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center">{renderValue(options.find((o) => o.value === String(current ?? '')))}</span>
          {select}
        </div>
      ) : select}
      {chevron}
    </div>
  );
  if (inlineLabel) {
    return (
      <div className="flex flex-col gap-1">
        {shell}
        {(error || hint) && <p id={`${id}-msg`} role={error ? 'alert' : undefined} className={cn('text-xs', error ? 'text-sev-high' : 'text-muted')}>{error ?? hint}</p>}
      </div>
    );
  }
  return <Field id={id} label={label} required={required} error={error} hint={hint}>{shell}</Field>;
}
