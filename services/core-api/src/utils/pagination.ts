/**
 * src/utils/pagination.ts
 *
 * Cursor-based pagination for high-performance queries on large datasets.
 *
 * Why cursor-based vs offset:
 *   - OFFSET degrades linearly with size (slow on page 1000 of 10000)
 *   - Cursor pagination is O(1) - constant time regardless of page
 *   - Immune to drift when items are inserted/deleted mid-pagination
 *   - Better for infinite scroll, real-time feeds, export streams
 *
 * Usage:
 *   const { cursor, limit, direction } = parseCursorQuery(req.query);
 *   const results = await paginateWithCursor(repo, { cursor, limit, direction, orderBy, where });
 */

import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';

export type SortDirection = 'ASC' | 'DESC';

export interface CursorParams {
  cursor: { id: string; createdAt?: string } | null;
  limit: number;
  direction: SortDirection;
  orderBy: string;
}

export interface PaginationMeta {
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  total?: number;
}

/**
 * Parse cursor from query params
 * Cursor format: base64(JSON({ id: string, createdAt: ISO string }))
 */
export function parsePaginationCursor(query: Record<string, unknown>): CursorParams {
  const cursorStr = query.cursor as string | undefined;
  const limit = Math.min(
    Math.max(1, parseInt(query.limit as string ?? '20', 10)),
    100 // Max 100 items per page
  );
  const direction = (query.direction as string)?.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  let cursor: { id: string; createdAt?: string } | null = null;

  if (cursorStr) {
    try {
      const decoded = Buffer.from(cursorStr, 'base64').toString('utf8');
      cursor = JSON.parse(decoded);
    } catch {
      // Invalid cursor - start from beginning
      cursor = null;
    }
  }

  return {
    cursor,
    limit,
    direction,
    orderBy: 'createdAt',
  };
}

/**
 * Build cursor string from last item
 */
export function buildCursor<T extends { id: string; createdAt: Date }>(item: T): string {
  const cursor = {
    id: item.id,
    createdAt: item.createdAt.toISOString(),
  };
  return Buffer.from(JSON.stringify(cursor)).toString('base64');
}

/**
 * Apply cursor pagination to a query builder
 * Requires: id, createdAt, and orderBy column in result
 */
export function applyCursorPagination<T extends ObjectLiteral>(
  queryBuilder: SelectQueryBuilder<T>,
  params: CursorParams,
  idColumn = 'id',
  dateColumn = 'createdAt'
): SelectQueryBuilder<T> {
  const { cursor, limit, direction, orderBy } = params;

  // Apply cursor condition if present
  if (cursor) {
    const dateValue = cursor.createdAt ? new Date(cursor.createdAt) : null;

    if (direction === 'DESC') {
      // For DESC: get items older than cursor
      if (dateValue) {
        queryBuilder.andWhere(
          `(${dateColumn} < :cursorDate OR (${dateColumn} = :cursorDate AND ${idColumn} < :cursorId))`,
          { cursorDate: dateValue, cursorId: cursor.id }
        );
      } else {
        queryBuilder.andWhere(`${idColumn} < :cursorId`, { cursorId: cursor.id });
      }
    } else {
      // For ASC: get items newer than cursor
      if (dateValue) {
        queryBuilder.andWhere(
          `(${dateColumn} > :cursorDate OR (${dateColumn} = :cursorDate AND ${idColumn} > :cursorId))`,
          { cursorDate: dateValue, cursorId: cursor.id }
        );
      } else {
        queryBuilder.andWhere(`${idColumn} > :cursorId`, { cursorId: cursor.id });
      }
    }
  }

  return queryBuilder
    .orderBy(orderBy, direction)
    .addOrderBy(idColumn, direction) // Tie-breaker for same timestamps
    .limit(limit + 1); // Fetch one extra to determine hasMore
}

/**
 * Build pagination meta from results
 */
export function buildCursorMeta<T extends { id: string; createdAt: Date }>(
  results: T[],
  limit: number,
  direction: SortDirection
): PaginationMeta {
  const hasMore = results.length > limit;
  const items = hasMore ? results.slice(0, limit) : results;

  let nextCursor: string | null = null;
  if (hasMore && items.length > 0) {
    const lastItem = items[items.length - 1];
    nextCursor = buildCursor(lastItem);
  }

  return {
    cursor: null, // Input cursor (already consumed)
    nextCursor,
    hasMore,
  };
}

/**
 * Parse simple offset pagination (for smaller datasets < 10k rows)
 */
export interface OffsetPaginationMeta {
  page: number;
  limit: number;
  pages: number;
  total: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export function applyOffsetPagination<T extends ObjectLiteral>(
  queryBuilder: SelectQueryBuilder<T>,
  page: string | number = 1,
  limit: string | number = 20
): { queryBuilder: SelectQueryBuilder<T>; skip: number; take: number } {
  const pageNum = Math.max(1, parseInt(String(page), 10));
  const limitNum = Math.min(Math.max(1, parseInt(String(limit), 10)), 100);

  return {
    queryBuilder,
    skip: (pageNum - 1) * limitNum,
    take: limitNum,
  };
}

export function buildOffsetMeta(
  total: number,
  page: number,
  limit: number
): OffsetPaginationMeta {
  const pageNum = Math.max(1, parseInt(String(page), 10));

  return {
    page: pageNum,
    limit,
    pages: Math.ceil(total / limit),
    total,
    hasNext: pageNum * limit < total,
    hasPrev: pageNum > 1,
  };
}
