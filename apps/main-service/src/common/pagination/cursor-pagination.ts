import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { HydratedDocument, Model, QueryFilter } from 'mongoose';
import { badRequest } from '../errors/api-errors';

export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;
const CURSOR_SEPARATOR = '|';

export class PageQueryDto {
  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit?: number;
}

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

interface DecodedCursor {
  sortValue: Date;
  id: string;
}

function encodeCursor(sortValue: Date, id: string): string {
  const raw = `${sortValue.toISOString()}${CURSOR_SEPARATOR}${id}`;
  return Buffer.from(raw, 'utf8').toString('base64url');
}

function decodeCursor(cursor: string): DecodedCursor {
  const raw = Buffer.from(cursor, 'base64url').toString('utf8');
  const [isoDate, id] = raw.split(CURSOR_SEPARATOR);
  const sortValue = new Date(isoDate);
  if (!id || Number.isNaN(sortValue.getTime())) {
    throw badRequest('invalid_cursor', 'The pagination cursor is not valid');
  }
  return { sortValue, id };
}

/**
 * Keyset pagination, newest first, over a date field with `_id` as tie-breaker.
 */
export async function paginateByDate<T>(
  model: Model<T>,
  filter: QueryFilter<T>,
  sortField: string,
  query: PageQueryDto,
): Promise<Page<HydratedDocument<T>>> {
  const limit = query.limit ?? DEFAULT_PAGE_LIMIT;
  const conditions: Record<string, unknown>[] = [filter];

  if (query.cursor) {
    const { sortValue, id } = decodeCursor(query.cursor);
    conditions.push({
      $or: [
        { [sortField]: { $lt: sortValue } },
        { [sortField]: sortValue, _id: { $lt: id } },
      ],
    });
  }

  const docs = (await model
    .find({ $and: conditions } as QueryFilter<T>)
    .sort({ [sortField]: -1, _id: -1 })
    .limit(limit + 1)
    .exec()) as HydratedDocument<T>[];

  const hasMore = docs.length > limit;
  const items = hasMore ? docs.slice(0, limit) : docs;
  const last = items[items.length - 1];
  const next_cursor =
    hasMore && last
      ? encodeCursor(last.get(sortField) as Date, String(last._id))
      : null;

  return { items, next_cursor };
}
