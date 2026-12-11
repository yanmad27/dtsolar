'use client';
import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import type { FileDto } from '@dt/shared';
import { cn } from '../cn';
import { TraceIdLine } from '../feedback/TraceId';
import { Button } from '../ui/Button';
import { DEFAULT_MAX_BYTES, formatBytes, traceIdFrom, uploadFile, validateFile, type FileTarget } from './filesApi';

export interface FileUploadProps extends FileTarget {
  /** Storage module (whitelisted by the API), e.g. `tickets`. */
  module: string;
  /** MIME types or `.ext`s; omitted = any type. */
  accept?: string[];
  maxBytes?: number;
  /** Trace id shown under an upload error; defaults to the `traceId` carried by the thrown error. */
  errorTraceId?: string;
  disabled?: boolean;
  label?: string;
  onUploaded?: (file: FileDto) => void;
  className?: string;
}

/** Pick-and-upload button: validates type/size client-side, shows progress, reports errors in Vietnamese. */
export function FileUpload({ entityType, entityId, module, accept, maxBytes = DEFAULT_MAX_BYTES, disabled, label = 'Tải tệp lên', errorTraceId, onUploaded, className }: FileUploadProps) {
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invalidErr, setInvalidErr] = useState(false);
  const [errTrace, setErrTrace] = useState<string | undefined>();
  const busy = progress !== null;

  async function onPick(files: FileList | null) {
    const file = files?.[0];
    if (input.current) input.current.value = '';
    if (!file) return;
    const invalid = validateFile(file, { accept, maxBytes });
    if (invalid) { setError(invalid); setErrTrace(undefined); setInvalidErr(true); return; }
    setError(null);
    setInvalidErr(false);
    setErrTrace(undefined);
    setProgress(0);
    try {
      const saved = await uploadFile(file, { entityType, entityId, module, onProgress: setProgress });
      onUploaded?.(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Tải tệp lên thất bại');
      setErrTrace(traceIdFrom(e));
    } finally {
      setProgress(null);
    }
  }

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <input ref={input} type="file" hidden data-testid="file-input" accept={accept?.join(',')} onChange={(e) => void onPick(e.target.files)} />
      <div className="flex items-center gap-3">
        <Button variant="secondary" size="sm" disabled={disabled || busy} onClick={() => input.current?.click()}>
          <Upload className="h-4 w-4" aria-hidden="true" />{label}
        </Button>
        <span className="text-xs text-muted">Tối đa {formatBytes(maxBytes)}</span>
      </div>
      {busy && (
        <div className="flex items-center gap-2" role="status">
          <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Tiến độ tải lên" className="h-1.5 flex-1 overflow-hidden rounded bg-slate-200">
            <div className="h-full bg-brand-600 transition-[width]" style={{ width: `${progress}%` }} />
          </div>
          <span className="w-10 text-right text-xs text-muted">{progress}%</span>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-sev-high">{error}</p>}
      {error && (errTrace ?? errorTraceId) && !invalidErr && <TraceIdLine traceId={(errTrace ?? errorTraceId)!} className="justify-start" />}
    </div>
  );
}
