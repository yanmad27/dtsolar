'use client';
import { useId, type ReactNode } from 'react';
import { Field } from './Field';

export interface ControlProps { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string; 'aria-required'?: true }

/** Field wrapper that generates the id and hands a11y props to any control: `<FormField label="Tên" error={e}>{(p) => <input {...p} />}</FormField>`. */
export function FormField({ label, required, error, hint, className, children, id: given }: { label: string; required?: boolean; error?: string; hint?: string; className?: string; id?: string; children: (p: ControlProps) => ReactNode }) {
  const gen = useId();
  const id = given ?? gen;
  const props: ControlProps = {
    id,
    ...(error ? { 'aria-invalid': true as const } : {}),
    ...(error || hint ? { 'aria-describedby': `${id}-msg` } : {}),
    ...(required ? { 'aria-required': true as const } : {}),
  };
  return <Field id={id} label={label} required={required} error={error} hint={hint} className={className}>{children(props)}</Field>;
}
