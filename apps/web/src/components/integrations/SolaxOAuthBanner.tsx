'use client';
import { useEffect, useState } from 'react';
import { solaxReasonCopy } from './solax-reasons';

/** Landing banner for the backend SolaX OAuth callback redirect (`/settings?solax=error&reason=…`). */
export function SolaxOAuthBanner() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { const p = new URLSearchParams(window.location.search); if (p.get('solax') === 'error') setMsg(solaxReasonCopy(p.get('reason') ?? 'unavailable')); }, []);
  return msg ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{msg}</p> : null;
}
