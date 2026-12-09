import {
  BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Res, StreamableFile, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { InjectRepository } from '@nestjs/typeorm';
import type { Response } from 'express';
import { Repository } from 'typeorm';
import { PermissionCode } from '@dt/shared';
import { CurrentUser, RequirePermissions, type AuthUser } from '../../common/decorators';
import { FileLinkService } from '../../core/file-links';
import { File } from '../../database/entities/file.entity';
import { FileStorageService } from './file-storage.service';
import { UploadFileDto } from './files.dto';

interface UploadedBlob { originalname: string; mimetype: string; size: number; buffer: Buffer }

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export interface FileDto {
  id: string; module: string; entityType: string; entityId: string | null;
  originalName: string; mimeType: string; fileSize: string; createdAt: string;
}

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
    private readonly links: FileLinkService,
  ) {}

  @Post()
  @RequirePermissions(PermissionCode.FILES_WRITE)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES, files: 1 } }))
  async upload(@CurrentUser() user: AuthUser, @Body() body: UploadFileDto, @UploadedFile() file?: UploadedBlob): Promise<FileDto> {
    if (!file) throw new BadRequestException('Thiếu tệp (trường "file")');
    // entityType must be registered (400); with an entityId the entity must belong to the caller's org (foreign/missing → 404).
    this.links.assertType(body.entityType);
    if (body.entityId) await this.links.assertLinkable(user, body.entityType, body.entityId);
    // busboy decodes multipart filenames as latin1; browsers send UTF-8 bytes.
    const originalName = Buffer.from(file.originalname || 'file', 'latin1').toString('utf8').replace(CONTROL_CHARS, '').slice(0, 255) || 'file';
    const { storedName, relativePath } = this.storage.buildRelativePath(user.organizationId, body.module, originalName);
    await this.storage.write(relativePath, file.buffer);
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

  @Get(':id/download')
  @RequirePermissions(PermissionCode.FILES_READ)
  async download(@CurrentUser() user: AuthUser, @Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    if (!/^\d{1,20}$/.test(id)) throw new NotFoundException('Không tìm thấy tệp');
    const f = await this.repo.findOne({ where: { id, organizationId: user.organizationId } });
    if (!f) throw new NotFoundException('Không tìm thấy tệp');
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
