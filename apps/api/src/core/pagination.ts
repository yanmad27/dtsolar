import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import type { SelectQueryBuilder, ObjectLiteral } from 'typeorm';
import { PAGE_MAX, PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX, type ListResponse, type SortOrder } from '@dt/shared';
import { trim } from './validators';

/** Escape `\`, `%`, `_` so user input is matched literally by LIKE. */
export const escapeLike = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);
/** `%term%` pattern, escaped. */
export const likeContains = (s: string): string => `%${escapeLike(s)}%`;

/** Extend per feature with its own filters; sort keys are whitelisted by the service. */
export class PageQuery {
  @IsOptional() @trim() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @Type(() => Number) @IsInt({ message: 'Trang không hợp lệ' }) @Min(1, { message: 'Trang không hợp lệ' }) @Max(PAGE_MAX, { message: 'Trang không hợp lệ' }) page?: number;
  @IsOptional() @Type(() => Number) @IsInt({ message: 'Kích thước trang không hợp lệ' }) @Min(1, { message: 'Kích thước trang không hợp lệ' }) @Max(PAGE_SIZE_MAX, { message: `Tối đa ${PAGE_SIZE_MAX} dòng mỗi trang` }) pageSize?: number;
  @IsOptional() @IsString({ message: 'Trường sắp xếp không hợp lệ' }) @MaxLength(50) sort?: string;
  @IsOptional() @IsIn(['asc', 'desc'], { message: 'Thứ tự sắp xếp không hợp lệ' }) order?: SortOrder;
}

export interface PageOptions {
  /** Whitelist: public sort key → SQL column expression (`alias.column`). Unknown keys fall back to `defaultSort`. */
  sortable: Record<string, string>;
  defaultSort: string;
  defaultOrder?: SortOrder;
  defaultPageSize?: number;
}

/** Clamp page/pageSize into the allowed bounds even if the DTO validation was bypassed. */
export function resolvePage(q: Pick<PageQuery, 'page' | 'pageSize'>, defaultPageSize = PAGE_SIZE_DEFAULT): { page: number; pageSize: number } {
  const page = Math.min(Math.max(Math.trunc(q.page ?? 1) || 1, 1), PAGE_MAX);
  const pageSize = Math.min(Math.max(Math.trunc(q.pageSize ?? defaultPageSize) || defaultPageSize, 1), PAGE_SIZE_MAX);
  return { page, pageSize };
}

/** Apply whitelisted sort (+ stable `id` tiebreak), paging, and return the standard envelope. */
export async function paginate<E extends ObjectLiteral>(
  qb: SelectQueryBuilder<E>, q: PageQuery, opts: PageOptions, idColumn = `${qb.alias}.id`,
): Promise<{ rows: E[]; total: number; page: number; pageSize: number }> {
  const { page, pageSize } = resolvePage(q, opts.defaultPageSize);
  const col = (q.sort !== undefined && Object.prototype.hasOwnProperty.call(opts.sortable, q.sort) ? opts.sortable[q.sort] : opts.sortable[opts.defaultSort]);
  const order = (q.sort !== undefined && col === opts.sortable[q.sort] ? q.order : undefined) ?? opts.defaultOrder ?? 'asc';
  const [rows, total] = await qb.orderBy(col, order.toUpperCase() as 'ASC' | 'DESC').addOrderBy(idColumn, 'ASC')
    .skip((page - 1) * pageSize).take(pageSize).getManyAndCount();
  return { rows, total, page, pageSize };
}

export const envelope = <T, S = undefined>(items: T[], total: number, page: number, pageSize: number, summary?: S): ListResponse<T, S> =>
  ({ items, total, page, pageSize, ...(summary !== undefined ? { summary } : {}) });
