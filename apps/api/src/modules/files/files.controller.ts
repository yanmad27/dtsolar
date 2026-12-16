import {
  BadRequestException, Body, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, PayloadTooLargeException, Post, Query, Res,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { InjectRepository } from '@nestjs/typeorm';
import type { Response } from 'express';
import { Repository } from 'typeorm';
import { isDecimalId } from '../../core/validators';
import { FILE_MAX_BYTES, PermissionCode, type FileDto } from '@dt/shared';
import { APP_ENV } from '../../config/config.module';
import type { AppEnv } from '../../config/env';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { FileLinkService } from '../../core/file-links';
import { File } from '../../database/entities/file.entity';
import { FileStorageService } from './file-storage.service';
import { ListFilesQueryDto, UploadFileDto } from './files.dto';
import { StreamingUploadInterceptor } from './upload-multer';
import { UPLOAD_RATE_LIMIT, UPLOAD_RATE_TTL_MS, UploadThrottlerGuard } from './upload-throttler.guard';

/** Multer disk-storage result: the bytes are already on disk at `path` (staging dir). */
interface UploadedBlob { originalname: string; mimetype: string; size: number; path: string }

export const MAX_FILE_BYTES = FILE_MAX_BYTES;
export type { FileDto };

const toDto = (f: File): FileDto => ({
  id: f.id, module: f.module, entityType: f.entityType, entityId: f.entityId,
  originalName: f.originalName, mimeType: f.mimeType, fileSize: f.fileSize, createdAt: f.createdAt.toISOString(),
});

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x1f\x7f]/g;

/** RFC 6266/5987: ASCII fallback + UTF-8 filename*. Strips control chars, quotes and path separators. */
export function contentDisposition(name: string): string {
  const clean = name.replace(CONTROL_CHARS, '_').replace(/["\\/]/g, '_').slice(0, 200) || 'file';
  const ascii = clean.replace(/[^\x20-\x7e]/g, '_').replace(/%/g, '_');
  const utf8 = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${utf8}`;
}

@Controller('files')
export class FilesController {
  constructor(
    @InjectRepository(File) private readonly repo: Repository<File>, private readonly storage: FileStorageService,
    private readonly links: FileLinkService, @Inject(APP_ENV) private readonly env: AppEnv,
  ) {}

  /**
   * Rate limited per organization (429 + Retry-After, before the body is staged). Over quota → 413 with a quota-specific message.
   */
  @Post()
  @RequirePermissions(PermissionCode.FILES_WRITE)
  @UseGuards(UploadThrottlerGuard) @Throttle({ default: { limit: UPLOAD_RATE_LIMIT, ttl: UPLOAD_RATE_TTL_MS } })
  @UseInterceptors(StreamingUploadInterceptor)
  async upload(@CurrentUser() user: AuthUser, @Body() body: UploadFileDto, @UploadedFile() file?: UploadedBlob): Promise<FileDto> {
    if (!file) throw new BadRequestException('Thiếu tệp (trường "file")');
    try {
      return await this.store(user, body, file);
    } catch (e) {
      await this.storage.discardStaged(file.path); // rejected before the commit: no partial file stays in staging
      throw e;
    }
  }

  private async store(user: AuthUser, body: UploadFileDto, file: UploadedBlob): Promise<FileDto> {
    // entityType must be registered (400); with an entityId the entity must belong to the caller's org (foreign/missing → 404).
    this.links.assertType(body.entityType);
    if (body.entityId) await this.links.assertLinkable(user, body.entityType, body.entityId);
    await this.assertWithinQuota(user.organizationId, BigInt(file.size));
    // busboy decodes multipart filenames as latin1; browsers send UTF-8 bytes.
    const originalName = Buffer.from(file.originalname || 'file', 'latin1').toString('utf8').replace(CONTROL_CHARS, '').slice(0, 255) || 'file';
    const { storedName, relativePath } = this.storage.buildRelativePath(user.organizationId, body.module, originalName);
    await this.storage.commitUpload(file.path, relativePath);
    try {
      const saved = await this.repo.save(this.repo.create({
        organizationId: user.organizationId, module: body.module, entityType: body.entityType, entityId: body.entityId ?? null,
        originalName, storedName, mimeType: /^[\w.+-]+\/[\w.+-]+$/.test(file.mimetype) ? file.mimetype.slice(0, 127) : 'application/octet-stream',
        fileSize: String(file.size), relativePath, uploadedBy: user.userId, createdBy: user.userId, updatedBy: user.userId,
      }));
      return toDto(saved);
    } catch (e) {
      await this.storage.remove(relativePath);
      throw e;
    }
  }

  /**
   * Per-org quota (FILE_ORG_QUOTA_BYTES, 0 = unlimited) over live (non-deleted) rows. The check is not atomic with the insert:
   * concurrent uploads of one org can overshoot the quota by at most the bytes in flight (no locking, by design).
   */
  private async assertWithinQuota(organizationId: string, incoming: bigint): Promise<void> {
    const quota = this.env.fileOrgQuotaBytes;
    if (quota <= 0) return;
    const raw = await this.repo.createQueryBuilder('f').select('COALESCE(SUM(f.fileSize), 0)', 'used')
      .where('f.organizationId = :org', { org: organizationId }).getRawOne<{ used: string }>();
    if (BigInt(raw?.used ?? '0') + incoming > BigInt(quota)) throw new PayloadTooLargeException('Đã vượt dung lượng lưu trữ cho phép của tổ chức');
  }

  /** Files linked to one entity. 400 unregistered type; 404 when the entity is missing or belongs to another org. */
  @Get()
  @RequirePermissions(PermissionCode.FILES_READ)
  async list(@CurrentUser() user: AuthUser, @Query() q: ListFilesQueryDto): Promise<{ items: FileDto[]; total: number }> {
    await this.links.assertLinkable(user, q.entityType, q.entityId);
    const [rows, total] = await this.repo.findAndCount({
      where: { organizationId: user.organizationId, entityType: q.entityType, entityId: q.entityId },
      order: { createdAt: 'DESC', id: 'DESC' }, take: 200,
    });
    return { items: rows.map(toDto), total };
  }

  /** Soft-deletes the row, then removes the blob from disk (best effort: a missing blob does not fail the request). */
  @Delete(':id')
  @HttpCode(204)
  @RequirePermissions(PermissionCode.FILES_WRITE)
  async remove(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<void> {
    if (!isDecimalId(id)) throw new NotFoundException('Không tìm thấy tệp');
    const f = await this.repo.findOne({ where: { id, organizationId: user.organizationId } });
    if (!f) throw new NotFoundException('Không tìm thấy tệp');
    // Unlinked files: only the uploader. Linked files: any files:write user of the org, subject to the entity's canAccess
    // rule only (an orphan whose entity is gone stays deletable, otherwise it could never be cleaned up).
    if (f.entityId) await this.links.assertAccess(user, f.entityType, f.entityId);
    else if (f.uploadedBy !== user.userId) throw new NotFoundException('Không tìm thấy tệp');
    f.updatedBy = user.userId;
    await this.repo.save(f);
    await this.repo.softDelete({ id: f.id, organizationId: user.organizationId });
    await this.storage.remove(f.relativePath);
  }

  @Get(':id/download')
  @RequirePermissions(PermissionCode.FILES_READ)
  async download(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    if (!isDecimalId(id)) throw new NotFoundException('Không tìm thấy tệp');
    const f = await this.repo.findOne({ where: { id, organizationId: user.organizationId } });
    if (!f) throw new NotFoundException('Không tìm thấy tệp');
    if (f.entityId) await this.links.assertAccess(user, f.entityType, f.entityId);
    // Unlinked files (#99): only the uploader or an org admin (`users:write`, OWNER-only today). A null uploader (legacy rows): admin only.
    else if (f.uploadedBy !== user.userId && !user.permissions.includes(PermissionCode.USERS_WRITE)) throw new NotFoundException('Không tìm thấy tệp');
    let stream;
    try {
      stream = await this.storage.open(f.relativePath);
    } catch {
      throw new NotFoundException('Không tìm thấy tệp');
    }
    res.set({
      'Content-Type': /^[\w.+-]+\/[\w.+-]+$/.test(f.mimeType) ? f.mimeType : 'application/octet-stream',
      'Content-Length': f.fileSize,
      'Content-Disposition': contentDisposition(f.originalName),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(stream);
  }
}
