// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMERGENCY_SESSION_DURATION_S,
  resolveIdleSosSession,
} from '../../apps/web-client/src/lib/idleSos';
import { Home } from '../../apps/web-client/src/features/journey/HomeView';
import type { ClientConfig } from '../../apps/web-client/src/types/app';

const TEST_CONFIG: ClientConfig = {
  market: { countryName: 'India', emergencyNumber: '112', defaultPhonePrefix: '+91' },
  fakeCallCallerName: 'Mom',
  transportModes: [{ value: 'walk', label: 'Walk' }],
  journeyDurations: [
    { value: 15, label: '15m' },
    { value: 30, label: '30m' },
  ],
  snoozeDurations: [{ value: 15, label: '15m' }],
  fakeCallDelays: [{ value: 5, label: '5s' }],
  zoneCategories: [{ value: 'poor_lighting', label: 'Poor lighting' }],
};

describe('resolveIdleSosSession', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('creates an emergency session with 1800s duration and coordinates on success', async () => {
    const startEmergencySession = vi.fn().mockResolvedValue({
      sessionId: 'sess-emerg-1',
      shareToken: 'share-1',
      offlineSosToken: 'tok-1',
    });

    const result = await resolveIdleSosSession({
      getBestEffortLocation: async () => ({ lat: 12.9716, lng: 77.5946 }),
      startEmergencySession,
      fetchActiveSession: vi.fn(),
      clientPlatform: 'web',
      isConflictError: () => false,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.sessionId).toBe('sess-emerg-1');
      expect(result.session.lastLat).toBe('12.9716');
      expect(result.session.lastLng).toBe('77.5946');
      expect(result.reusedExisting).toBe(false);
    }
    expect(startEmergencySession).toHaveBeenCalledWith(
      {
        originLat: 12.9716,
        originLng: 77.5946,
        destAddress: 'Emergency SOS',
        expectedDurationS: EMERGENCY_SESSION_DURATION_S,
        metadata: { clientPlatform: 'web' },
      },
      expect.any(AbortSignal)
    );
    expect(EMERGENCY_SESSION_DURATION_S).toBe(1800);
  });

  it('does not block SOS when location times out or is missing', async () => {
    vi.useFakeTimers();
    const startEmergencySession = vi.fn().mockResolvedValue({
      sessionId: 'sess-no-loc',
    });

    const promise = resolveIdleSosSession({
      getBestEffortLocation: () => new Promise(() => undefined), // hangs forever
      startEmergencySession,
      fetchActiveSession: vi.fn(),
      clientPlatform: 'ios_pwa',
      isConflictError: () => false,
      locationTimeoutMs: 100,
    });

    await vi.advanceTimersByTimeAsync(150);
    const result = await promise;

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.session.sessionId).toBe('sess-no-loc');
      expect(result.session.lastLat).toBeNull();
      expect(result.session.lastLng).toBeNull();
    }
    expect(startEmergencySession).toHaveBeenCalledWith(
      {
        destAddress: 'Emergency SOS',
        expectedDurationS: 1800,
        metadata: { clientPlatform: 'ios_pwa' },
      },
      expect.any(AbortSignal)
    );
  });

  it('fetches and reuses active session when start returns a 409 conflict', async () => {
    const conflictErr = Object.assign(new Error('Already active'), { status: 409 });
    const fetchActiveSession = vi.fn().mockResolvedValue({
      sessionId: 'sess-existing',
      userId: 'u1',
      status: 'active',
      startedAt: new Date().toISOString(),
      expectedEndAt: null,
      destAddress: 'Home',
      lastLat: '13.0',
      lastLng: '77.6',
      lastPingAt: null,
      pingCount: 1,
    });

    const result = await resolveIdleSosSession({
      getBestEffortLocation: async () => null,
      startEmergencySession: vi.fn().mockRejectedValue(conflictErr),
      fetchActiveSession,
      clientPlatform: 'web',
      isConflictError: (r) => (r as { status?: number })?.status === 409,
    });

    expect(result.ok).toBe(true);
    expect(fetchActiveSession).toHaveBeenCalledTimes(1);
    if (result.ok) {
      expect(result.session.sessionId).toBe('sess-existing');
      expect(result.reusedExisting).toBe(true);
    }
  });

  it('returns ok=false when emergency session creation fails', async () => {
    const result = await resolveIdleSosSession({
      getBestEffortLocation: async () => null,
      startEmergencySession: vi.fn().mockRejectedValue(new Error('Server unavailable')),
      fetchActiveSession: vi.fn(),
      clientPlatform: 'web',
      isConflictError: () => false,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.timedOut).toBe(false);
    }
  });

  it('aborts and returns timedOut=true when emergency session creation times out', async () => {
    vi.useFakeTimers();
    let aborted = false;
    const promise = resolveIdleSosSession({
      getBestEffortLocation: async () => null,
      startEmergencySession: (_payload, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
      fetchActiveSession: vi.fn(),
      clientPlatform: 'web',
      isConflictError: () => false,
      sessionStartTimeoutMs: 200,
    });

    await vi.advanceTimersByTimeAsync(250);
    const result = await promise;

    expect(aborted).toBe(true);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.timedOut).toBe(true);
    }
  });
});

describe('HomeView idle SOS button', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: [] }),
        text: async () => JSON.stringify({ success: true, data: [] }),
      })
    );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it('renders Send SOS button on the idle Home screen and triggers onSos immediately via Send SOS now', () => {
    const onSos = vi.fn();
    act(() => {
      root.render(
        <Home
          config={TEST_CONFIG}
          active={null}
          isOffline={false}
          onChanged={async () => undefined}
          onShareToken={() => undefined}
          onSos={onSos}
          onNavigate={() => undefined}
          setNotice={() => undefined}
        />
      );
    });

    const sosBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label*="Send SOS alert"]'
    );
    expect(sosBtn).not.toBeNull();

    act(() => {
      sosBtn!.click();
    });

    const sendNowBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Send SOS now')
    );
    expect(sendNowBtn).toBeDefined();

    act(() => {
      sendNowBtn!.click();
    });
    expect(onSos).toHaveBeenCalledTimes(1);
  });

  it('shows honest offline wording on idle Home SOS button without claiming queued before session exists', () => {
    act(() => {
      root.render(
        <Home
          config={TEST_CONFIG}
          active={null}
          isOffline={true}
          onChanged={async () => undefined}
          onShareToken={() => undefined}
          onSos={vi.fn()}
          onNavigate={() => undefined}
          setNotice={() => undefined}
        />
      );
    });

    const sosBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label*="Send SOS alert"]'
    );
    expect(sosBtn).not.toBeNull();
    expect(sosBtn!.textContent).toContain('Offline');
    expect(sosBtn!.textContent).toContain('cannot be sent');
    expect(sosBtn!.textContent).not.toContain('saves SOS locally');
    expect(sosBtn!.textContent).toContain('Call 112');
  });
});
