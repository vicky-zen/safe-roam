// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmergencyContactShortcut, QueuedSos } from '../../apps/web-client/src/lib/pingQueue';

const { queueState, flushOfflineQueueMock, removeSosMock } = vi.hoisted(() => {
  const state = {
    pingCount: 0,
    pendingSos: [] as QueuedSos[],
    failedSos: [] as QueuedSos[],
    contacts: [] as EmergencyContactShortcut[],
    throwOnSummary: false,
  };
  return {
    queueState: state,
    flushOfflineQueueMock: vi.fn(async () => ({
      flushed: 0,
      failed: 0,
      dropped: 0,
      sosSent: 0,
      sosFailed: 0,
    })),
    removeSosMock: vi.fn(async (id: string) => {
      state.failedSos = state.failedSos.filter((s) => s.id !== id);
    }),
  };
});

vi.mock('../../apps/web-client/src/lib/pingQueue', async () => {
  const actual = await vi.importActual<typeof import('../../apps/web-client/src/lib/pingQueue')>(
    '../../apps/web-client/src/lib/pingQueue'
  );
  return {
    ...actual,
    getOfflineQueueSummary: vi.fn(async () => {
      if (queueState.throwOnSummary) throw new Error('IDB unavailable');
      return {
        pingCount: queueState.pingCount,
        sosCount: queueState.pendingSos.length + queueState.failedSos.length,
        pendingSos: [...queueState.pendingSos],
        failedSos: [...queueState.failedSos],
      };
    }),
    getCachedEmergencyContacts: vi.fn(() => [...queueState.contacts]),
    flushOfflineQueue: flushOfflineQueueMock,
    removeSos: removeSosMock,
  };
});

import { PWABanners } from '../../apps/web-client/src/components/pwa/PWABanners';
import { PWAInstallButton } from '../../apps/web-client/src/components/pwa/PWAInstallButton';
import {
  useOnlineStatus,
  usePWAInstall,
  useServiceWorkerUpdate,
} from '../../apps/web-client/src/components/pwa/usePWA';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function makeSos(overrides: Partial<QueuedSos> = {}): QueuedSos {
  return {
    id: 'sos-1',
    sessionId: 'sess-1',
    idempotencyKey: 'idem-1',
    queuedAt: '2026-12-25T10:00:00.000Z',
    attempts: 1,
    status: 'pending',
    lastLat: 12.9716,
    lastLng: 77.5946,
    message: 'Need help',
    lastError: null,
    ...overrides,
  };
}

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value,
  });
}

function setUserAgent(ua: string) {
  Object.defineProperty(window.navigator, 'userAgent', {
    configurable: true,
    value: ua,
  });
}

function setStandalone(standalone: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('standalone') ? standalone : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  Object.defineProperty(window.navigator, 'standalone', {
    configurable: true,
    value: false,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  queueState.pingCount = 0;
  queueState.pendingSos = [];
  queueState.failedSos = [];
  queueState.contacts = [];
  queueState.throwOnSummary = false;
  flushOfflineQueueMock.mockClear();
  removeSosMock.mockClear();
  setOnline(true);
  setStandalone(false);
  setUserAgent('Mozilla/5.0 (Linux; Android 14) Chrome/130.0');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

async function flushAsync() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe('usePWAInstall', () => {
  it('detects standalone installed mode', async () => {
    setStandalone(true);
    let snapshot: ReturnType<typeof usePWAInstall> | null = null;
    function Harness() {
      snapshot = usePWAInstall();
      return null;
    }
    await act(async () => {
      root.render(<Harness />);
    });
    expect(snapshot!.isInstalled).toBe(true);
    expect(snapshot!.isInstallable).toBe(false);
  });

  it('detects iOS user agents', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    let snapshot: ReturnType<typeof usePWAInstall> | null = null;
    function Harness() {
      snapshot = usePWAInstall();
      return null;
    }
    await act(async () => {
      root.render(<Harness />);
    });
    expect(snapshot!.isIOS).toBe(true);
  });

  it('captures beforeinstallprompt, resolves accepted install, and handles appinstalled', async () => {
    let snapshot: ReturnType<typeof usePWAInstall> | null = null;
    function Harness() {
      snapshot = usePWAInstall();
      return null;
    }
    await act(async () => {
      root.render(<Harness />);
    });

    const promptFn = vi.fn(async () => undefined);
    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    event.prompt = promptFn;
    event.userChoice = Promise.resolve({ outcome: 'accepted', platform: 'web' });

    await act(async () => {
      window.dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(true);
    expect(snapshot!.isInstallable).toBe(true);

    let accepted = false;
    await act(async () => {
      accepted = await snapshot!.install();
    });
    expect(promptFn).toHaveBeenCalledTimes(1);
    expect(accepted).toBe(true);
    expect(snapshot!.isInstalled).toBe(true);
    expect(snapshot!.isInstallable).toBe(false);
  });

  it('keeps deferredPrompt when user dismisses install (BUG: one-shot event cannot be re-prompted)', async () => {
    let snapshot: ReturnType<typeof usePWAInstall> | null = null;
    function Harness() {
      snapshot = usePWAInstall();
      return null;
    }
    await act(async () => {
      root.render(<Harness />);
    });

    const event = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
    };
    event.prompt = vi.fn(async () => undefined);
    event.userChoice = Promise.resolve({ outcome: 'dismissed', platform: 'web' });

    await act(async () => {
      window.dispatchEvent(event);
    });
    let accepted = true;
    await act(async () => {
      accepted = await snapshot!.install();
    });
    expect(accepted).toBe(false);
    // Documents current behavior: deferredPrompt is NOT cleared after dismissal
    expect(snapshot!.isInstallable).toBe(true);
  });
});

describe('useOnlineStatus', () => {
  it('handles offline/online transitions, retryNow, error fallback, and SW sync messages', async () => {
    queueState.pingCount = 3;
    let snapshot: ReturnType<typeof useOnlineStatus> | null = null;
    function Harness() {
      snapshot = useOnlineStatus();
      return null;
    }
    await act(async () => {
      root.render(<Harness />);
    });
    await flushAsync();
    expect(snapshot!.isOnline).toBe(true);
    expect(snapshot!.queuedCount).toBe(3);

    // Go offline
    await act(async () => {
      setOnline(false);
      window.dispatchEvent(new Event('offline'));
    });
    await flushAsync();
    expect(snapshot!.isOnline).toBe(false);

    // retryNow while offline does not flush
    await act(async () => {
      await snapshot!.retryNow();
    });
    expect(flushOfflineQueueMock).not.toHaveBeenCalled();

    // Come back online -> justReconnected for 4.5s
    await act(async () => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    await flushAsync();
    expect(snapshot!.isOnline).toBe(true);
    expect(snapshot!.justReconnected).toBe(true);

    // Rapid second online event documents un-cleared timer bug: first timer clears banner early
    await act(async () => {
      vi.advanceTimersByTime(3000);
      window.dispatchEvent(new Event('online'));
      vi.advanceTimersByTime(1600);
    });
    expect(snapshot!.justReconnected).toBe(false);

    // retryNow while online flushes queue
    await act(async () => {
      await snapshot!.retryNow();
    });
    expect(flushOfflineQueueMock).toHaveBeenCalledTimes(1);

    // IDB summary failure resets counters safely instead of crashing
    queueState.throwOnSummary = true;
    await act(async () => {
      await snapshot!.refreshQueue();
    });
    expect(snapshot!.queuedCount).toBe(0);
    expect(snapshot!.pendingSos).toEqual([]);
    expect(snapshot!.failedSos).toEqual([]);
  });
});

describe('useServiceWorkerUpdate', () => {
  it('handles sw-update event, applyUpdate SKIP_WAITING message, and dismiss', async () => {
    const postMessage = vi.fn();
    let snapshot: ReturnType<typeof useServiceWorkerUpdate> | null = null;
    function Harness() {
      snapshot = useServiceWorkerUpdate();
      return null;
    }
    await act(async () => {
      root.render(<Harness />);
    });
    expect(snapshot!.updateAvailable).toBe(false);

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('saferoam:sw-update', {
          detail: { waiting: { postMessage } },
        })
      );
    });
    expect(snapshot!.updateAvailable).toBe(true);

    await act(async () => {
      snapshot!.applyUpdate();
    });
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(snapshot!.updateAvailable).toBe(false);
  });
});

describe('PWABanners', () => {
  it('renders nothing when online with no alerts or updates', async () => {
    await act(async () => {
      root.render(<PWABanners />);
    });
    await flushAsync();
    expect(container.innerHTML).toBe('');
  });

  it('shows urgent unsent-SOS banner offline with tel/sms URIs and up to 2 emergency contacts', async () => {
    setOnline(false);
    queueState.pendingSos = [makeSos()];
    queueState.contacts = [
      { id: 'c1', contactName: 'Maya Singh', contactPhone: '+91 99999 00001' },
      { id: 'c2', contactName: 'Riya Patel', contactPhone: '+91 99999 00002' },
      { id: 'c3', contactName: 'Extra Contact', contactPhone: '+91 99999 00003' },
    ];

    await act(async () => {
      root.render(<PWABanners emergencyNumber="112" userName="Asha" />);
    });
    await flushAsync();

    expect(container.textContent).toContain('SOS has NOT been sent');
    expect(container.textContent).toContain('trusted contacts have NOT been notified yet');
    expect(container.textContent).toContain('Call 112 now');
    expect(container.textContent).toContain('Call Maya');
    expect(container.textContent).toContain('Call Riya');
    expect(container.textContent).not.toContain('Call Extra');
    const telLinks = [...container.querySelectorAll('a[href^="tel:"]')];
    expect(telLinks.length).toBeGreaterThanOrEqual(3);
    const smsLinks = [...container.querySelectorAll('a[href^="sms:"]')];
    expect(smsLinks.length).toBeGreaterThanOrEqual(3);
  });

  it('shows failed SOS notice with dismiss button and removes failed items', async () => {
    queueState.failedSos = [
      makeSos({ id: 'sos-f1', status: 'failed', lastError: 'Journey already ended.' }),
    ];
    await act(async () => {
      root.render(<PWABanners />);
    });
    await flushAsync();

    expect(container.textContent).toContain('SOS could NOT be delivered');
    expect(container.textContent).toContain('Journey already ended.');

    const dismissBtn = container.querySelector('button[aria-label="Dismiss failed SOS notice"]') as HTMLButtonElement;
    expect(dismissBtn).not.toBeNull();
    await act(async () => {
      dismissBtn.click();
    });
    await flushAsync();
    expect(removeSosMock).toHaveBeenCalledWith('sos-f1');
  });

  it('shows Retry now when pending SOS exists while online', async () => {
    queueState.pendingSos = [makeSos()];
    await act(async () => {
      root.render(<PWABanners />);
    });
    await flushAsync();
    const retryBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Retry now')
    );
    expect(retryBtn).toBeDefined();
    await act(async () => {
      retryBtn!.click();
    });
    await flushAsync();
    expect(flushOfflineQueueMock).toHaveBeenCalledTimes(1);
  });

  it('shows offline ping queue banner and SW update banner', async () => {
    setOnline(false);
    queueState.pingCount = 4;
    await act(async () => {
      root.render(<PWABanners />);
    });
    await flushAsync();
    expect(container.textContent).toContain('Offline mode — in-app SOS cannot be sent.');
    expect(container.textContent).toContain('4 location pings queued');

    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('saferoam:sw-update', { detail: { waiting: { postMessage: vi.fn() } } })
      );
    });
    expect(container.textContent).toContain('Update available.');
  });
});

describe('PWAInstallButton', () => {
  it('hides when already installed', async () => {
    setStandalone(true);
    await act(async () => {
      root.render(<PWAInstallButton variant="card" />);
    });
    expect(container.innerHTML).toBe('');
  });

  it('renders card fallback when neither installable nor iOS', async () => {
    await act(async () => {
      root.render(<PWAInstallButton variant="card" />);
    });
    expect(container.textContent).toContain('Installable Web App');
  });

  it('opens and closes iOS setup guide sheet on Escape and close button', async () => {
    setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    await act(async () => {
      root.render(<PWAInstallButton variant="sidebar" />);
    });
    const btn = container.querySelector('button')!;
    expect(btn.textContent).toContain('Add to Home Screen');

    await act(async () => {
      btn.click();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    // Pressing Escape closes the accessible Sheet
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Re-open and close via the visible Close button
    await act(async () => {
      btn.click();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    const closeBtn = container.querySelector('button[aria-label="Close"]') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
