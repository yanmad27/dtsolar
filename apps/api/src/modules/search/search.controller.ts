import { Controller, Get, Query } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { AuthOnly, CurrentUser, type AuthUser } from '../../common/decorators';
import { SEARCH_MAX_LENGTH, SEARCH_MIN_LENGTH, type SearchResponse } from '@dt/shared';
import { SearchService } from './search.service';

export class SearchQuery {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString({ message: 'Từ khóa tìm kiếm không hợp lệ' })
  @MinLength(SEARCH_MIN_LENGTH, { message: `Nhập ít nhất ${SEARCH_MIN_LENGTH} ký tự để tìm kiếm` })
  @MaxLength(SEARCH_MAX_LENGTH, { message: `Từ khóa tối đa ${SEARCH_MAX_LENGTH} ký tự` })
  q: string;
}

@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  /** Sections are filtered by the caller's read permissions inside the service, hence no single @RequirePermissions. */
  @Get() @AuthOnly()
  get(@CurrentUser() u: AuthUser, @Query() q: SearchQuery): Promise<SearchResponse> { return this.search.search(u, q.q); }
}
