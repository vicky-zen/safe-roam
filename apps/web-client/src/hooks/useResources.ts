import { useCallback, useEffect, useState } from 'react';
import { api, apiPage } from '../lib/api';
import { message } from '../lib/ui';

export function useResource<T>(path: string, initial: T) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<T>(path));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { data, loading, error, reload };
}

export function useCursorList<T>(basePath: string, limit = 25) {
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const buildUrl = useCallback(
    (cursor?: string | null) => {
      const sep = basePath.includes('?') ? '&' : '?';
      const params = new URLSearchParams({ limit: String(limit) });
      if (cursor) params.set('cursor', cursor);
      return `${basePath}${sep}${params.toString()}`;
    },
    [basePath, limit]
  );

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const page = await apiPage<T>(buildUrl());
      setData(page.data);
      setNextCursor(page.meta.nextCursor);
      setHasMore(page.meta.hasMore && Boolean(page.meta.nextCursor));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setLoading(false);
    }
  }, [buildUrl]);

  const loadMore = useCallback(async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const page = await apiPage<T>(buildUrl(nextCursor));
      setData((prev) => [...prev, ...page.data]);
      setNextCursor(page.meta.nextCursor);
      setHasMore(page.meta.hasMore && Boolean(page.meta.nextCursor));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setLoadingMore(false);
    }
  }, [buildUrl, loadingMore, nextCursor]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, loadingMore, error, nextCursor, hasMore, reload, loadMore };
}
