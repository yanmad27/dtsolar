import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { IsDecimalId } from '../../core/validators';
import { FILE_MODULES, type FileModule } from './file-storage.service';

export class UploadFileDto {
  @IsIn(FILE_MODULES as unknown as string[]) module: FileModule;
  @IsString() @Matches(/^[a-z0-9_-]{1,50}$/) entityType: string;
  @IsOptional() @IsDecimalId() entityId?: string;
}

export class ListFilesQueryDto {
  @IsString() @Matches(/^[a-z0-9_-]{1,50}$/) entityType: string;
  @IsDecimalId() entityId: string;
}
