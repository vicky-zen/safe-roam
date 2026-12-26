// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearSessionSosTokens,
  flushOfflineQueue,
  getSessionSosToken,
  OFFLINE_SOS_HEADER,
  saveSessionSosToken,
  type OfflineQueueDeps,
  type QueuedSos,
} from '../../apps/web-client/src/lib/pingQueue';

function createMemoryIdb(initialSos: QueuedSos[] = []) {
  const stores: Record<string, Map<string, any>> = {
    pings: new Map(),
    sos: new Map(initialSos.map((s) => [s.id, { ...s }])),
  };
  const makeRequest = (fn: () => any) => {
    const req: any = { onsuccess: null, onerror: null, result: undefined, error: null };
    queueMicrotask(() => {
      try {
        req.result = fn();
        req.onsuccess?.();
      } catch (err) {
        req.error = err;
        req.onerror?.();
      }
    });
    return req;
  };
  const db: any = {
    objectStoreNames: { contains: (name: string) => name in stores },
    createObjectStore: (name: string) => {
      stores[name] = new Map();
    },
    close: () => undefined,
    transaction: (names: string | string[]) => {
      const list = Array.isArray(names) ? names : [names];
      const tx: any = {
        oncomplete: null,
        onerror: null,
        objectStore: (name: string) => ({
          getAll: () => makeRequest(() => Array.from(stores[name]!.values())),
          get: (id: string) => makeRequest(() => stores[name]!.get(id)),
          put: (val: any) => makeRequest(() => { stores[name]!.set(val.id, val); return val.id; }),
          delete: (id: string) => makeRequest(() => { stores[name]!.delete(id); }),
          clear: () => makeRequest(() => { stores[name]!.clear(); }),
        }),
      };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
  };
  return {
    stores,
    idb: {
      open: () => {
        const req: any = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req;
      },
    } as unknown as IDBFactory,
  };
}

describe('offline SOS capability token & safe logout', () => {
  let container: HTMLDivElement;
  let root: Root;

  const createMemoryStorage = () => {
    const map = new Map<string, string>();
    return {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => { map.set(k, String(v)); },
      removeItem: (k: string) => { map.delete(k); },
      clear: () => { map.clear(); },
      get length() { return map.size; },
      key: (i: number) => Array.from(map.keys())[i] ?? null,
    };
  };

  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    clearSessionSosTokens();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('tries normal session first and falls back to X-SafeRoam-SOS-Token on 401 keeping same idempotency key', async () => {
    const idempotencyKey = 'sos-idem-123';
    const capabilityToken = 'cap-token-abc';
    saveSessionSosToken('sess-1', capabilityToken, new Date(Date.now() + 3600_000).toISOString());
    expect(getSessionSosToken('sess-1')).toBe(capabilityToken);

    const { idb, stores } = createMemoryIdb([
      {
        id: idempotencyKey,
        sessionId: 'sess-1',
        message: 'Help',
        source: 'manual',
        capturedAt: Date.now(),
        status: 'pending',
        attempts: 0,
      },
    ]);

    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const fakeFetch: typeof fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      calls.push({ url, headers });
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ data: { csrfToken: 'csrf-1' } }), { status: 200 });
      }
      if (!headers[OFFLINE_SOS_HEADER]) {
        return new Response(JSON.stringify({ message: 'Expired' }), { status: 401 });
      }
      return new Response(JSON.stringify({ data: { deduplicated: false } }), { status: 201 });
    });

    const deps: OfflineQueueDeps = {
      indexedDB: idb,
      fetch: fakeFetch,
      onLine: () => true,
      locks: null,
      emitChange: () => undefined,
    };

    const result = await flushOfflineQueue(deps);
    expect(result.sosSent).toBe(1);
    expect(result.authRequired).toBe(false);
    expect(stores.sos.size).toBe(0);

    const sosCalls = calls.filter((c) => c.url.endsWith('/sessions/sess-1/sos'));
    expect(sosCalls.length).toBe(2);
    expect(sosCalls[0]!.headers[OFFLINE_SOS_HEADER]).toBeUndefined();
    expect(sosCalls[1]!.headers[OFFLINE_SOS_HEADER]).toBe(capabilityToken);
    expect(sosCalls[0]!.headers['x-idempotency-key']).toBe(idempotencyKey);
    expect(sosCalls[1]!.headers['x-idempotency-key']).toBe(idempotencyKey);
  });

  it('keeps queue and sets authRequired=true when SOS token is expired or revoked', async () => {
    const { idb, stores } = createMemoryIdb([
      {
        id: 'sos-stuck',
        sessionId: 'sess-expired',
        message: 'Help',
        source: 'manual',
        capturedAt: Date.now(),
        offlineSosToken: 'expired-token',
        status: 'pending',
        attempts: 0,
      },
    ]);

    const fakeFetch: typeof fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ data: { csrfToken: 'csrf-1' } }), { status: 200 });
      }
      return new Response(JSON.stringify({ message: 'Revoked' }), { status: 401 });
    });

    const result = await flushOfflineQueue({
      indexedDB: idb,
      fetch: fakeFetch,
      onLine: () => true,
      locks: null,
      emitChange: () => undefined,
    });

    expect(result.authRequired).toBe(true);
    expect(result.sosSent).toBe(0);
    expect(stores.sos.size).toBe(1);
  });

  it('logout preserves offline queue unless discardQueue=true', async () => {
    vi.resetModules();
    const clearSpy = vi.fn(async () => undefined);
    vi.doMock('../../apps/web-client/src/lib/pingQueue', async () => {
      const actual = await vi.importActual<typeof import('../../apps/web-client/src/lib/pingQueue')>(
        '../../apps/web-client/src/lib/pingQueue'
      );
      return { ...actual, clearOfflineQueue: clearSpy };
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/csrf')) {
          return new Response(JSON.stringify({ data: { csrfToken: 'csrf-test-token-1234' } }), { status: 200 });
        }
        return new Response(JSON.stringify({ data: { ok: true } }), { status: 200 });
      })
    );
    const { logout } = await import('../../apps/web-client/src/lib/api');

    await logout();
    expect(clearSpy).not.toHaveBeenCalled();

    await logout({ discardQueue: true });
    expect(clearSpy).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
