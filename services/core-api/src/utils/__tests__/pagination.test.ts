/**
 * src/utils/__tests__/pagination.test.ts
 *
 * Unit tests for cursor-based pagination utilities.
 */

import { describe, it, expect } from 'vitest';
import {
  parsePaginationCursor,
  buildCursor,
  applyCursorPagination,
  buildCursorMeta,
  buildOffsetMeta,
} from '../pagination.js';
import type { SelectQueryBuilder } from 'typeorm';

// Mock QueryBuilder
function createMockQueryBuilder() {
  const queries: string[] = [];
  const clauses: any[] = [];

  return {
    andWhere: jest.fn(function(this: any, condition: string, params?: any) {
      clauses.push({ type: 'andWhere', condition, params });
      return this;
    }),
    orderBy: jest.fn(function(this: any, column: string, direction: string) {
      clauses.push({ type: 'orderBy', column, direction });
      return this;
    }),
    addOrderBy: jest.fn(function(this: any, column: string, direction: string) {
      clauses.push({ type: 'addOrderBy', column, direction });
      return this;
    }),
    limit: jest.fn(function(this: any, n: number) {
      clauses.push({ type: 'limit', n });
      return this;
    }),
    getMany: jest.fn(async function(this: any) {
      return [];
    }),
    queries,
    clauses,
  };
}

describe('Pagination Utils', () => {
  describe('parsePaginationCursor', () => {
    it('should use default values when cursor not provided', () => {
      const result = parsePaginationCursor({});

      expect(result.cursor).toBeNull();
      expect(result.limit).toBe(20);
      expect(result.direction).toBe('DESC');
      expect(result.orderBy).toBe('createdAt');
    });

    it('should cap limit at 100', () => {
      const result = parsePaginationCursor({ limit: '500' });
      expect(result.limit).toBe(100);
    });

    it('should parse valid base64 cursor', () => {
      const cursorData = { id: 'item-123', createdAt: '2024-01-15T10:30:00Z' };
      const cursorString = Buffer.from(JSON.stringify(cursorData)).toString('base64');

      const result = parsePaginationCursor({ cursor: cursorString });

      expect(result.cursor).toEqual(cursorData);
    });

    it('should handle invalid cursor gracefully (return null cursor)', () => {
      const result = parsePaginationCursor({ cursor: 'invalid-base64!!' });
      expect(result.cursor).toBeNull();
    });

    it('should respect direction parameter', () => {
      const ascResult = parsePaginationCursor({ direction: 'ASC' });
      expect(ascResult.direction).toBe('ASC');

      const descResult = parsePaginationCursor({ direction: 'DESC' });
      expect(descResult.direction).toBe('DESC');

      const invalidResult = parsePaginationCursor({ direction: 'UP' });
      expect(invalidResult.direction).toBe('DESC'); // defaults to DESC
    });

    it('should enforce minimum limit of 1', () => {
      const result = parsePaginationCursor({ limit: '0' });
      expect(result.limit).toBe(1);
    });
  });

  describe('buildCursor', () => {
    it('should encode item id and createdAt into base64', () => {
      const item = {
        id: 'test-uuid',
        createdAt: new Date('2024-01-15T10:30:00Z'),
      };

      const cursor = buildCursor(item);
      expect(typeof cursor).toBe('string');

      const decoded = JSON.parse(Buffer.from(cursor, 'base64').toString('utf8'));
      expect(decoded.id).toBe('test-uuid');
      expect(decoded.createdAt).toBe('2024-01-15T10:30:00.000Z');
    });

    it('should produce different cursors for different items', () => {
      const item1 = { id: 'a', createdAt: new Date('2024-01-01') };
      const item2 = { id: 'b', createdAt: new Date('2024-01-02') };

      const cursor1 = buildCursor(item1);
      const cursor2 = buildCursor(item2);

      expect(cursor1).not.toBe(cursor2);
    });
  });

  describe('buildCursorMeta', () => {
    it('should indicate hasMore when results exceed limit', () => {
      const items = Array.from({ length: 21 }, (_, i) => ({
        id: `item-${i}`,
        createdAt: new Date(),
      }));

      const meta = buildCursorMeta(items as any, 20, 'DESC');

      expect(meta.hasMore).toBe(true);
      expect(meta.nextCursor).not.toBeNull();
    });

    it('should indicate no more results when within limit', () => {
      const items = Array.from({ length: 10 }, (_, i) => ({
        id: `item-${i}`,
        createdAt: new Date(),
      }));

      const meta = buildCursorMeta(items as any, 20, 'DESC');

      expect(meta.hasMore).toBe(false);
      expect(meta.nextCursor).toBeNull();
    });

    it('should set nextCursor from last item', () => {
      const items = [
        { id: 'a', createdAt: new Date('2024-01-01') },
        { id: 'b', createdAt: new Date('2024-01-02') },
      ];

      const meta = buildCursorMeta(items as any, 1, 'DESC');

      expect(meta.hasMore).toBe(true);
      expect(meta.nextCursor).not.toBeNull();

      // Verify nextCursor decodes correctly
      const decoded = JSON.parse(Buffer.from(meta.nextCursor!, 'base64').toString('utf8'));
      expect(decoded.id).toBe('a');
    });
  });

  describe('buildOffsetMeta', () => {
    it('should calculate correct pagination metadata', () => {
      const meta = buildOffsetMeta(150, 2, 20);

      expect(meta.total).toBe(150);
      expect(meta.page).toBe(2);
      expect(meta.limit).toBe(20);
      expect(meta.pages).toBe(8);
      expect(meta.hasNext).toBe(true);
      expect(meta.hasPrev).toBe(true);
    });

    it('should indicate first page correctly', () => {
      const meta = buildOffsetMeta(100, 1, 20);

      expect(meta.page).toBe(1);
      expect(meta.hasPrev).toBe(false);
      expect(meta.hasNext).toBe(true);
    });

    it('should indicate last page correctly', () => {
      const meta = buildOffsetMeta(100, 5, 20);

      expect(meta.hasPrev).toBe(true);
      expect(meta.hasNext).toBe(false);
    });

    it('should handle empty results', () => {
      const meta = buildOffsetMeta(0, 1, 20);

      expect(meta.total).toBe(0);
      expect(meta.pages).toBe(0);
      expect(meta.hasNext).toBe(false);
      expect(meta.hasPrev).toBe(false);
    });

    it('should enforce minimum page number', () => {
      const meta = buildOffsetMeta(100, -5, 20);
      expect(meta.page).toBe(1);
    });
  });
});

describe('Pagination Performance', () => {
  it('should describe O(1) cursor vs O(n) offset', () => {
    // This is a documentation test that explains the performance characteristics

    // Offset pagination: SELECT * FROM items ORDER BY created_at LIMIT 20 OFFSET 10000
    // - Database must count through 10000 rows to find the 10020th row
    // - Time complexity: O(offset + limit)
    // - Problem: Page 1000 requires scanning ~20000 rows

    // Cursor pagination: ... WHERE created_at < :cursor_date AND id < :cursor_id
    // - Database uses index to jump directly to the cursor position
    // - Time complexity: O(log n) for index lookup + O(limit)
    // - Constant time regardless of which page you're on

    // These are design-time characteristics, not runtime tests
    expect(true).toBe(true);
  });
});