'use client';
import { useState } from 'react';
import { ChevronDown, Download, FileText, Paperclip, Trash2 } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FileDto } from '@dt/shared';
import { cn } from '../cn';
import { formatDate } from '../format';
import { ErrorState, LoadingSkeleton } from '../feedback/states';
import { traceIdFrom } from './filesApi';
import { FileUpload, type FileUploadProps } from './FileUpload';
import { deleteFile, downloadFile, formatBytes, listFiles, type FileTarget } from './filesApi';

export interface AttachmentListProps extends FileTarget {
  /** Show the upload control (needs `module`). */
  upload?: Pick<FileUploadProps, 'module' | 'accept' | 'maxBytes' | 'disabled'>;
  /** Show a delete button per file (files:write). */
  canDelete?: boolean;
  defaultOpen?: boolean;
  /** Trace id shown when the list fails to load; defaults to the `traceId` carried by the query error. */
  errorTraceId?: string;
  className?: string;
}

export const attachmentsKey = (t: FileTarget) => ['files', t.entityType, t.entityId] as const;

/** Collapsible "Tệp đính kèm (n)" section: name, size, date, authenticated download; optional upload and delete. */
export function AttachmentList({ entityType, entityId, upload, canDelete, defaultOpen = false, errorTraceId, className }: AttachmentListProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [actionError, setActionError] = useState<string | null>(null);
  const qc = useQueryClient();
  const key = attachmentsKey({ entityType, entityId });
  const q = useQuery({ queryKey: key, queryFn: () => listFiles({ entityType, entityId }) });
  const remove = useMutation({
    mutationFn: deleteFile,
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
    onError: (e) => setActionError(e instanceof Error ? e.message : 'Không thể xóa tệp'),
  });
  const files = q.data?.items ?? [];
  const total = q.data?.total ?? 0;
  const body = `attachments-${entityType}-${entityId}`;

  async function download(f: FileDto) {
    setActionError(null);
    try { await downloadFile(f); } catch (e) { setActionError(e instanceof Error ? e.message : 'Không thể tải tệp xuống'); }
  }

  return (
    <section className={cn('rounded-card border border-line bg-surface', className)}>
      <button type="button" aria-expanded={open} aria-controls={body} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-3 text-left text-sm font-medium text-ink">
        <Paperclip className="h-4 w-4 text-muted" aria-hidden="true" />
        <span className="flex-1">Tệp đính kèm{q.isSuccess ? ` (${total})` : ''}</span>
        <ChevronDown className={cn('h-4 w-4 text-muted transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <div id={body} className="flex flex-col gap-3 border-t border-line px-3 py-3">
          {q.isPending ? <LoadingSkeleton lines={2} /> : q.isError ? (
            <ErrorState title="Không thể tải danh sách tệp" message={q.error instanceof Error ? q.error.message : undefined} traceId={errorTraceId ?? traceIdFrom(q.error)} onRetry={() => void q.refetch()} className="py-4" />
          ) : files.length === 0 ? (
            <p className="text-xs text-muted">Chưa có tệp đính kèm</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {files.map((f) => (
                <li key={f.id} className="flex items-center gap-2 text-sm">
                  <FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-ink" title={f.originalName}>{f.originalName}</p>
                    <p className="text-xs text-muted">{formatBytes(f.fileSize)} · {formatDate(f.createdAt)}</p>
                  </div>
                  <button type="button" aria-label={`Tải xuống ${f.originalName}`} onClick={() => void download(f)} className="rounded p-1 text-muted hover:bg-slate-100 hover:text-ink">
                    <Download className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {canDelete && (
                    <button type="button" aria-label={`Xóa ${f.originalName}`} disabled={remove.isPending} onClick={() => { setActionError(null); remove.mutate(f.id); }} className="rounded p-1 text-muted hover:bg-slate-100 hover:text-sev-high disabled:opacity-50">
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {actionError && <p role="alert" className="text-xs text-sev-high">{actionError}</p>}
          {upload && <FileUpload entityType={entityType} entityId={entityId} {...upload} onUploaded={() => void qc.invalidateQueries({ queryKey: key })} />}
        </div>
      )}
    </section>
  );
}
