import fs from 'node:fs';
import path from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BTN_EMERGENCY } from '../../apps/web-client/src/lib/ui';
import { ErrorBoundary } from '../../apps/web-client/src/components/ErrorBoundary';
import { SosCountdown } from '../../apps/web-client/src/components/SosCountdown';
import { Sheet } from '../../apps/web-client/src/components/ui/Sheet';
import { ActionSheet } from '../../apps/web-client/src/components/ui/ActionSheet';
import { PeakEndCard } from '../../apps/web-client/src/features/journey/HomeView';
import {
  SOS_SEND_TIMEOUT_MS,
  runSosWithGuardTimeout,
} from '../../apps/web-client/src/lib/sosGuard';
import {
  flushOfflineQueue,
  queueSos,
} from '../../apps/web-client/src/lib/pingQueue';
import {
  __resetHistoryStackForTests,
  isBackGuarded,
  subscribeViewPop,
} from '../../apps/web-client/src/lib/historyStack';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function read(rel: string) {
  return fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
}

function firePopState(state: Record<string, unknown> | null) {
  window.history.replaceState(state, '', window.location.href);
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
}

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe('SOS 8-second Back-guard timeout (fake timers)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    __resetHistoryStackForTests();
    window.history.replaceState({ srView: 'home' }, '', window.location.href);
  });

  afterEach(() => {
    vi.useRealTimers();
    __resetHistoryStackForTests();
  });

  it('holds Back guard before 8s, then releases, shows "Not sent yet. Call 112", queues SOS, and allows Back', async () => {
    expect(SOS_SEND_TIMEOUT_MS).toBe(8_000);
    const viewChanges: string[] = [];
    const unsub = subscribeViewPop((s) => viewChanges.push(String(s?.srView ?? 'home')));

    const onTimeoutQueue = vi.fn().mockResolvedValue(undefined);
    const onTimeoutUi = vi.fn();
    const onLateSuccess = vi.fn();
    let resolveSend!: (v: { ok: boolean }) => void;

    const promise = runSosWithGuardTimeout({
      send: () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveSend = resolve;
        }),
      onTimeoutQueue,
      onTimeoutUi,
      onLateSuccess,
    });

    // At 7.99s: still guarded
    await act(async () => {
      await vi.advanceTimersByTimeAsync(7_999);
    });
    expect(isBackGuarded()).toBe(true);
    expect(onTimeoutUi).not.toHaveBeenCalled();
    expect(onTimeoutQueue).not.toHaveBeenCalled();
    act(() => {
      firePopState({ srView: 'home' });
    });
    expect(viewChanges).toHaveLength(0);

    // At 8.00s: guard releases, timeout UI triggers, SOS is queued
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    const res = await promise;
    expect(res.outcome).toBe('timed_out');
    expect(isBackGuarded()).toBe(false);
    expect(onTimeoutUi).toHaveBeenCalledTimes(1);
    expect(onTimeoutQueue).toHaveBeenCalledTimes(1);

    // User is NOT trapped — Back now navigates freely
    act(() => {
      firePopState({ srView: 'home' });
    });
    expect(viewChanges).toEqual(['home']);

    // Late server success notifies callback without re-queuing
    resolveSend({ ok: true });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onLateSuccess).toHaveBeenCalledWith({ ok: true });
    expect(onTimeoutQueue).toHaveBeenCalledTimes(1);
    unsub();
  });

  it('cancels the timeout and never queues when SOS send completes within 8s', async () => {
    const onTimeoutQueue = vi.fn().mockResolvedValue(undefined);
    const onTimeoutUi = vi.fn();

    const promise = runSosWithGuardTimeout({
      send: async () => ({ alertId: 'a1' }),
      onTimeoutQueue,
      onTimeoutUi,
    });

    const res = await promise;
    expect(res).toEqual({ outcome: 'sent', value: { alertId: 'a1' } });
    expect(isBackGuarded()).toBe(false);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(onTimeoutUi).not.toHaveBeenCalled();
    expect(onTimeoutQueue).not.toHaveBeenCalled();
  });

  it('reuses the exact same x-idempotency-key on queued retry after 8s timeout so late success + retry creates exactly one alert', async () => {
    // Minimal in-memory IndexedDB double supporting pingQueue's put/getAll/delete/get operations
    const stores = new Map<string, Map<string, unknown>>();
    const makeRequest = <T,>(run: () => T) => {
      const req: { result?: T; error?: Error; onsuccess?: (() => void) | null; onerror?: (() => void) | null } = {};
      queueMicrotask(() => {
        try {
          req.result = run();
          req.onsuccess?.();
        } catch (err) {
          req.error = err as Error;
          req.onerror?.();
        }
      });
      return req;
    };
    const fakeIdb = {
      open: () => {
        const req: {
          result?: unknown;
          onupgradeneeded?: (() => void) | null;
          onsuccess?: (() => void) | null;
          onerror?: (() => void) | null;
        } = {};
        const db = {
          objectStoreNames: { contains: (name: string) => stores.has(name) },
          createObjectStore: (name: string) => {
            if (!stores.has(name)) stores.set(name, new Map());
          },
          close: () => undefined,
          transaction: (names: string | string[]) => {
            const txNames = Array.isArray(names) ? names : [names];
            const tx: {
              oncomplete?: (() => void) | null;
              onerror?: (() => void) | null;
              objectStore: (name: string) => unknown;
            } = {
              objectStore: (name: string) => {
                if (!stores.has(name)) stores.set(name, new Map());
                const map = stores.get(name)!;
                return {
                  put: (record: { id: string }) => {
                    map.set(record.id, record);
                    queueMicrotask(() => tx.oncomplete?.());
                    return makeRequest(() => record.id);
                  },
                  delete: (id: string) => {
                    map.delete(id);
                    queueMicrotask(() => tx.oncomplete?.());
                    return makeRequest(() => undefined);
                  },
                  get: (id: string) => makeRequest(() => map.get(id)),
                  getAll: () => makeRequest(() => Array.from(map.values())),
                  clear: () => {
                    map.clear();
                    queueMicrotask(() => tx.oncomplete?.());
                    return makeRequest(() => undefined);
                  },
                };
              },
            };
            void txNames;
            return tx;
          },
        };
        queueMicrotask(() => {
          req.result = db;
          req.onupgradeneeded?.();
          req.onsuccess?.();
        });
        return req;
      },
    } as unknown as IDBFactory;

    const idempotencyKey = 'sos-key-12345';
    const seenKeys: string[] = [];
    const alertsByKey = new Map<string, { alertId: string }>();
    let resolveOriginalFetch!: (res: Response) => void;

    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const key = headers.get('x-idempotency-key') ?? '';
      seenKeys.push(key);

      if (seenKeys.length === 1) {
        // First request hangs past 8s timeout before eventually succeeding
        return new Promise<Response>((resolve) => {
          resolveOriginalFetch = resolve;
        });
      }

      // Retry arrives carrying the same key — backend deduplicates
      const deduplicated = alertsByKey.has(key);
      if (!deduplicated) alertsByKey.set(key, { alertId: 'alert-1' });
      return new Response(JSON.stringify({ data: { alertId: 'alert-1', deduplicated } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const onTimeoutUi = vi.fn();
    const runPromise = runSosWithGuardTimeout({
      send: async () => {
        const res = await mockFetch('/api/v1/sessions/sess-1/sos', {
          method: 'POST',
          headers: { 'x-idempotency-key': idempotencyKey },
          body: JSON.stringify({ message: 'Manual SOS' }),
        });
        return res.json();
      },
      onTimeoutUi,
      onTimeoutQueue: async () => {
        await queueSos(
          {
            id: idempotencyKey,
            sessionId: 'sess-1',
            message: 'Manual SOS',
            source: 'manual',
            capturedAt: Date.now(),
            lastLat: null,
            lastLng: null,
          },
          { indexedDB: fakeIdb, emitChange: () => undefined }
        );
      },
    });

    // Hit 8s timeout so original is still pending and SOS is queued
    await act(async () => {
      await vi.advanceTimersByTimeAsync(8_000);
    });
    expect(onTimeoutUi).toHaveBeenCalledTimes(1);
    expect(await runPromise).toEqual({ outcome: 'timed_out' });

    // Late original request succeeds on server and records alert-1
    alertsByKey.set(idempotencyKey, { alertId: 'alert-1' });
    resolveOriginalFetch(
      new Response(JSON.stringify({ data: { alertId: 'alert-1', deduplicated: false } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    // Offline queue flushes retry
    const flushResult = await flushOfflineQueue({
      indexedDB: fakeIdb,
      fetch: mockFetch as unknown as typeof fetch,
      onLine: () => true,
      csrfToken: 'test-csrf',
      locks: null,
      emitChange: () => undefined,
    });

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(seenKeys).toEqual([idempotencyKey, idempotencyKey]);
    expect(flushResult.sosSent).toBe(1);
    expect(flushResult.sosDeduplicated).toBe(1);
    expect(flushResult.sosRemaining).toBe(0);
    expect(alertsByKey.size).toBe(1);

    // Also verify AuthenticatedApp wires the exact same key to both header and queueSos
    const appSrc = read('apps/web-client/src/app/AuthenticatedApp.tsx');
    expect(appSrc).toContain("'x-idempotency-key': idempotencyKey");
    expect(appSrc).toContain('id: idempotencyKey');
  });
});

describe('Motion pass — zero delay on SOS & Call 112 (fake timers)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    mockMatchMedia(false);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    __resetHistoryStackForTests();
  });

  it('keeps BTN_EMERGENCY free of transitions, animations, and press-scale transforms', () => {
    expect(BTN_EMERGENCY).not.toMatch(/transition|animate-|sr-press|active:scale/);
  });

  it('uses BTN_EMERGENCY with zero transition on ErrorBoundary Call Emergency 112', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const Boom = () => {
      throw new Error('boom');
    };
    act(() => {
      root.render(
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>
      );
    });
    const callLink = container.querySelector('a[href="tel:112"]');
    expect(callLink).not.toBeNull();
    expect(callLink?.className).not.toMatch(/transition|animate-|sr-press|active:scale/);
    errSpy.mockRestore();
  });

  it('dispatches Send SOS now and Cancel SOS synchronously on click with zero timer delay', () => {
    const onSend = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} emergencyNumber="112" />);
    });

    const sosBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('SOS')
    );
    expect(sosBtn).toBeTruthy();
    expect(sosBtn?.className).not.toMatch(/transition|animate-|sr-press|active:scale/);

    act(() => {
      sosBtn!.click();
    });
    expect(onSend).not.toHaveBeenCalled();

    const sendNow = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Send SOS now')
    );
    expect(sendNow).toBeTruthy();
    expect(sendNow?.className).not.toMatch(/transition|animate-|sr-press|active:scale/);

    // Must fire immediately with zero timer advancement
    act(() => {
      sendNow!.click();
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('removes tab-switch animation from AuthenticatedApp and leaves Fake Call Decline unchanged', () => {
    const src = read('apps/web-client/src/app/AuthenticatedApp.tsx');
    expect(src).not.toContain('<div key={view} className="animate-fade-up">');
    expect(src).toContain('Not sent yet. Call ${config.market.emergencyNumber}');
    expect(src).toContain('aria-label="Decline call"');
  });
});

describe('Motion pass — reduced motion & shared tokens', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.useRealTimers();
    __resetHistoryStackForTests();
  });

  it('unmounts Sheet immediately on close under prefers-reduced-motion: reduce', () => {
    mockMatchMedia(true);
    act(() => {
      root.render(
        <Sheet open onClose={vi.fn()} title="Menu">
          <p>Inside sheet</p>
        </Sheet>
      );
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    act(() => {
      root.render(
        <Sheet open={false} onClose={vi.fn()} title="Menu">
          <p>Inside sheet</p>
        </Sheet>
      );
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it('animates ActionSheet exit when motion is allowed and cancels cleanly if reopened mid-exit', () => {
    mockMatchMedia(false);
    act(() => {
      root.render(
        <ActionSheet
          open
          title="Confirm"
          message="Proceed?"
          confirmLabel="Yes"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      );
    });
    expect(container.querySelector('[role="alertdialog"]')).not.toBeNull();

    act(() => {
      root.render(
        <ActionSheet
          open={false}
          title="Confirm"
          message="Proceed?"
          confirmLabel="Yes"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      );
    });
    // Immediately hidden from assistive tech during 200ms exit transition
    expect(container.querySelector('[role="alertdialog"]')).toBeNull();
    expect(container.querySelector('[data-state="exiting"]')?.className).toContain('sr-dialog-exit');

    // Interrupt exit by reopening at 80ms
    act(() => {
      vi.advanceTimersByTime(80);
      root.render(
        <ActionSheet
          open
          title="Confirm"
          message="Proceed?"
          confirmLabel="Yes"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      );
    });
    expect(container.querySelector('[role="alertdialog"]')?.className).toContain('sr-dialog-enter');

    // Advancing past original 200ms must NOT unmount it
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(container.querySelector('[role="alertdialog"]')).not.toBeNull();
  });

  it('defines shared motion tokens, 250ms stagger cap, shake keyframe, and reduced-motion overrides in tailwind.css', () => {
    const css = read('apps/web-client/src/tailwind.css');
    expect(css).toContain('--motion-press: 130ms;');
    expect(css).toContain('--motion-quick: 160ms;');
    expect(css).toContain('--motion-banner: 240ms;');
    expect(css).toContain('--motion-sheet: 280ms;');
    expect(css).toContain('--motion-sheet-exit: 200ms;');
    expect(css).toContain('--motion-theme: 400ms;');
    expect(css).toContain('--ease-exit: cubic-bezier(0.4, 0, 1, 1);');
    expect(css).toContain('animation-delay: min(calc(var(--sr-stagger-index, 0) * 30ms), 250ms);');
    expect(css).toContain('@keyframes sr-shake');
    expect(css).toContain('.sr-shake,');
    expect(css).toContain('.sr-stagger-item,');
    expect(css).toContain('.sr-peak-check,');
  });
});

describe('Motion pass — Peak-End card truthfulness', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('says "You confirmed you arrived safely" only for arrived-confirmed and never claims contacts were updated', () => {
    act(() => {
      root.render(
        <PeakEndCard
          mode="arrived-confirmed"
          endedAtIso="2026-12-26T15:30:00.000Z"
          locationShared={false}
          onDone={vi.fn()}
          onViewHistory={vi.fn()}
        />
      );
    });
    expect(container.textContent).toContain('You confirmed you arrived safely');
    expect(container.textContent).toContain('Live sharing has stopped.');
    expect(container.textContent).toContain('Location was not shared during this journey.');
    expect(container.textContent?.toLowerCase()).not.toContain('trusted contacts');
    expect(container.textContent?.toLowerCase()).not.toContain('have been updated');
  });

  it('uses neutral "Journey ended" wording when ended any other way', () => {
    act(() => {
      root.render(
        <PeakEndCard
          mode="ended"
          endedAtIso="2026-12-26T15:30:00.000Z"
          locationShared
          onDone={vi.fn()}
          onViewHistory={vi.fn()}
        />
      );
    });
    expect(container.textContent).toContain('Journey ended');
    expect(container.textContent).not.toContain('You confirmed you arrived safely');
    expect(container.textContent).not.toContain('Location was not shared during this journey.');
  });
});
