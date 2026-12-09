'use client';
import { useEffect, useState } from 'react';
import { Button, Input, Modal } from '@/core';
import type { TechnicianDto } from '@dt/shared';
import { useCreateTechnician } from '@/lib/api/hooks';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Thêm kỹ thuật viên": creates a TECHNICIAN user and shows the one-time temporary password. */
export function TechnicianModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (t: TechnicianDto) => void }) {
  const create = useCreateTechnician();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<{ fullName?: string; email?: string }>({});
  const [done, setDone] = useState<{ technician: TechnicianDto; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The one-time temporary password must not outlive the modal in the mutation cache.
  useEffect(() => () => create.reset(), []); // eslint-disable-line react-hooks/exhaustive-deps
  const pending = create.isPending;
  const close = () => { const t = done?.technician; setFullName(''); setEmail(''); setErrors({}); setDone(null); setError(null); create.reset(); onClose(); if (t) onCreated(t); };
  const submit = () => {
    const e: typeof errors = {};
    if (!fullName.trim()) e.fullName = 'Vui lòng nhập họ tên';
    if (!EMAIL_RE.test(email.trim())) e.email = 'Email không hợp lệ';
    setErrors(e);
    if (e.fullName || e.email) return;
    setError(null);
    create.mutate({ fullName: fullName.trim(), email: email.trim() }, {
      onSuccess: (r) => setDone({ technician: r.technician, password: r.temporaryPassword }),
      onError: (err) => setError(err instanceof Error && err.message ? err.message : 'Không thể tạo kỹ thuật viên'),
    });
  };

  return (
    <Modal open={open} onClose={() => { if (!pending) close(); }} title={done ? 'Đã tạo kỹ thuật viên' : 'Thêm kỹ thuật viên'}
      footer={done ? <Button onClick={close}>Xong</Button> : <><Button variant="secondary" disabled={pending} onClick={close}>Hủy</Button><Button disabled={pending} onClick={submit}>Tạo kỹ thuật viên</Button></>}>
      {done ? (
        <div className="space-y-2 text-sm">
          <p><b>{done.technician.fullName}</b> ({done.technician.email}) có thể đăng nhập bằng mã doanh nghiệp, email và mật khẩu tạm thời bên dưới.</p>
          <p className="rounded-md bg-surface-muted px-3 py-2 font-mono text-base font-semibold" data-testid="temp-password">{done.password}</p>
          <p className="text-xs text-muted">Mật khẩu chỉ hiển thị một lần. Hãy gửi cho kỹ thuật viên ngay.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <Input id="tech-name" label="Họ tên" required value={fullName} error={errors.fullName} onChange={(e) => setFullName(e.target.value)} />
          <Input id="tech-email" label="Email" type="email" required value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} />
          {error && <p role="alert" className="text-xs text-sev-high">{error}</p>}
        </div>
      )}
    </Modal>
  );
}
