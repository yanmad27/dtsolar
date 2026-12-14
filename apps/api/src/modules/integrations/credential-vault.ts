import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/config.module';
import { appError } from '../../core/errors';

@Injectable()
export class CredentialVault {
  constructor(private readonly cfg: AppConfig) {}
  private key(): Buffer {
    if (!this.cfg.integrationsKey) throw appError('CONFLICT', 'Chưa cấu hình khóa mã hóa kết nối trên server');
    return Buffer.from(this.cfg.integrationsKey, 'hex');
  }
  seal(value: Record<string, string>, organizationId: string, siteId: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), iv);
    cipher.setAAD(Buffer.from(`${organizationId}:${siteId}`));
    const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join('.');
  }
  open(value: string, organizationId: string, siteId: string): Record<string, string> {
    try {
      const [version, iv, tag, body] = value.split('.');
      if (version !== 'v1') throw new Error('version');
      const cipher = createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'base64'));
      cipher.setAAD(Buffer.from(`${organizationId}:${siteId}`));
      cipher.setAuthTag(Buffer.from(tag, 'base64'));
      return JSON.parse(Buffer.concat([cipher.update(Buffer.from(body, 'base64')), cipher.final()]).toString('utf8')) as Record<string, string>;
    } catch { throw appError('CONFLICT', 'Không thể giải mã kết nối; kiểm tra khóa mã hóa hoặc nhập lại thông tin xác thực'); }
  }
}
