import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { FILE_MODULES, type FileModule } from './file-storage.service';

export class UploadFileDto {
  @IsIn(FILE_MODULES as unknown as string[]) module: FileModule;
  @IsString() @Matches(/^[a-z0-9_-]{1,50}$/) entityType: string;
  @IsOptional() @Matches(/^\d{1,20}$/) entityId?: string;
}

export class ListFilesQueryDto {
  @IsString() @Matches(/^[a-z0-9_-]{1,50}$/) entityType: string;
  @Matches(/^\d{1,20}$/) entityId: string;
}
