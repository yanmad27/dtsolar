'use client';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TOUR_STEPS, type TourStep } from '@dt/shared';
import { Button, computePlacement } from '@/core';

interface Rect { top: number; left: number; width: number; height: number }

/** Visible rect of the step target, or null when missing/hidden (the card is then centred). */
export function findTarget(selector: string): Rect | null {
  let el: Element | null = null;
  try { el = document.querySelector(selector); } catch { return null; }
  if (!el || el.getClientRects().length === 0) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

const PAD = 6;
const CARD_W = 320;

export interface TourProps {
  steps?: TourStep[];
  step: number;
  onStep: (step: number) => void;
  onSkip: () => void;
  onFinish: () => void;
  /** A save is in flight: navigation is disabled until the server confirms. */
  busy?: boolean;
}

export function Tour({ steps = TOUR_STEPS, step, onStep, onSkip, onFinish, busy = false }: TourProps) {
  const titleId = useId();
  const [host, setHost] = useState<HTMLElement | null>(null);
  const last = steps.length - 1;
  const i = Math.min(Math.max(step, 0), last);
  const s = steps[i]!;
  const cardRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<Rect | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // portal host + page behind the dialog is inert; focus returns to where it was when the tour closes
  useLayoutEffect(() => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const prev = document.activeElement as HTMLElement | null;
    const changed: Element[] = [];
    for (const c of Array.from(document.body.children)) {
      if (c === el || c.hasAttribute('inert')) continue;
      c.setAttribute('inert', ''); c.setAttribute('aria-hidden', 'true'); changed.push(c);
    }
    setHost(el);
    return () => {
      for (const c of changed) { c.removeAttribute('inert'); c.removeAttribute('aria-hidden'); }
      el.remove();
      if (prev && document.contains(prev)) prev.focus();
    };
  }, []);

  // measured before paint on every step change, then kept in sync with layout changes
  useLayoutEffect(() => {
    const measure = () => setRect(findTarget(s.target));
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (ro) { ro.observe(document.body); try { const t = document.querySelector(s.target); if (t) ro.observe(t); } catch { /* invalid selector */ } }
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); ro?.disconnect(); };
  }, [s.target]);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = Math.min(CARD_W, vw - 16);
    const h = card?.offsetHeight ?? 180;
    if (!rect) { setPos({ top: Math.max(8, (vh - h) / 2), left: Math.max(8, (vw - w) / 2) }); return; }
    // sidebar targets sit at the left edge: prefer the right side of the target, otherwise let core placement decide
    if (rect.left + rect.width + 12 + w <= vw - 8) {
      setPos({ top: Math.max(8, Math.min(rect.top + rect.height / 2 - h / 2, vh - h - 8)), left: rect.left + rect.width + 12 });
    } else {
      const p = computePlacement(rect, { width: w, height: h }, { width: vw, height: vh }, 'start', 12);
      setPos({ top: p.top, left: p.left });
    }
  }, [rect, i]);

  useEffect(() => { if (host) cardRef.current?.focus(); }, [i, host]);

  const next = () => { if (busy) return; if (i >= last) onFinish(); else onStep(i + 1); };
  const back = () => { if (!busy && i > 0) onStep(i - 1); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); if (!busy) onSkip(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    else if (e.key === 'Tab') { // keep focus inside the dialog
      const f = Array.from(cardRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
      if (f.length === 0) return;
      const first = f[0]!, end = f[f.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) { e.preventDefault(); end.focus(); }
      else if (!e.shiftKey && document.activeElement === end) { e.preventDefault(); first.focus(); }
    }
  };

  if (!host) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70]" data-testid="tour-overlay">
      {rect
        ? <div data-testid="tour-spotlight" aria-hidden="true" className="pointer-events-none absolute rounded-control motion-safe:transition-all" style={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, boxShadow: '0 0 0 9999px rgb(17 34 56 / .55)' }} />
        : <div aria-hidden="true" className="absolute inset-0 bg-[#112238]/55" />}
      <div
        ref={cardRef} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}
        className="absolute rounded-card border border-line bg-surface p-4 shadow-pop outline-none"
        style={{ width: Math.min(CARD_W, (typeof window === 'undefined' ? CARD_W : window.innerWidth - 16)), top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      >
        <div className="mb-1 flex items-center justify-between text-xs text-muted">
          <span>{i + 1}/{steps.length}</span>
          <button type="button" onClick={onSkip} disabled={busy} className="rounded px-1 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600">Bỏ qua</button>
        </div>
        <h2 id={titleId} className="text-base font-semibold text-ink">{s.title}</h2>
        <p className="mt-1 text-sm text-muted">{s.body}</p>
        <div className="mt-4 flex justify-end gap-2">
          {i > 0 && <Button variant="secondary" size="sm" disabled={busy} onClick={back}>Quay lại</Button>}
          <Button size="sm" disabled={busy} onClick={next}>{i >= last ? 'Hoàn thành' : 'Tiếp'}</Button>
        </div>
      </div>
    </div>,
    host,
  );
}
