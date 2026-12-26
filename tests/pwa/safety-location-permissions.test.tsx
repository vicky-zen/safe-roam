// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FALLBACK_GEO_OPTIONS,
  HIGH_ACCURACY_GEO_OPTIONS,
  formatCoords,
  getLocationWithRetry,
  hasFiniteCoords,
} from '../../apps/web-client/src/lib/location';
import { PermissionRecovery } from '../../apps/web-client/src/components/ui/PermissionRecovery';
import { Home } from '../../apps/web-client/src/features/journey/HomeView';
import { UnsafeZones } from '../../apps/web-client/src/features/community/UnsafeZonesView';
import { PublicTracking } from '../../apps/web-client/src/features/tracking/PublicTrackingView';
import { ContactResponse } from '../../apps/web-client/src/features/tracking/ContactResponseView';
import { Alerts } from '../../apps/web-client/src/features/alerts/AlertsView';
import { Settings } from '../../apps/web-client/src/features/settings/SettingsView';
import { Tools } from '../../apps/web-client/src/features/vault/ToolsView';
import type { ClientConfig, Session, User } from '../../apps/web-client/src/types/app';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const TEST_CONFIG: ClientConfig = {
  market: { countryCode: 'IN', emergencyNumber: '112', emergencyLabel: '112' },
  journeyDurations: [
    { value: 15, label: '15 min' },
    { value: 30, label: '30 min' },
  ],
  transportModes: [
    { value: 'walk', label: 'Walk' },
    { value: 'cab', label: 'Cab' },
  ],
  snoozeDurations: [{ value: 10, label: '10 min' }],
  fakeCallDelays: [{ value: 5, label: '5 sec' }],
  zoneCategories: [{ value: 'poor_lighting', label: 'Poor lighting' }],
};

const TEST_USER: User = {
  id: 'user-1',
  name: 'Asha',
  email: 'asha@example.com',
  role: 'user',
  mfaEnabled: false,
  hasDuressPassword: false,
  emailVerified: true,
  phoneVerified: true,
};

let container: HTMLDivElement;
let root: Root;

function mockMatchMedia(standalone = false) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('display-mode: standalone') ? standalone : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

function setGeoMock(impl: Geolocation['getCurrentPosition'] | undefined) {
  Object.defineProperty(window.navigator, 'geolocation', {
    configurable: true,
    value: impl ? { getCurrentPosition: impl } : undefined,
  });
}

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify({ success: status < 400, data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function flush() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
}

function clickButtonByText(text: string) {
  const buttons = Array.from(container.querySelectorAll('button'));
  const target = buttons.find((b) => b.textContent?.trim().includes(text));
  if (!target) throw new Error(`Button containing "${text}" not found`);
  act(() => {
    target.click();
  });
  return target;
}

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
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
  vi.restoreAllMocks();
});

describe('location helper', () => {
  it('accepts finite coordinates including 0,0 and rejects null/empty/non-finite', () => {
    expect(hasFiniteCoords(0, 0)).toBe(true);
    expect(hasFiniteCoords('0', '0')).toBe(true);
    expect(formatCoords(0, 0)).toBe('0.00000, 0.00000');
    expect(hasFiniteCoords(null, 77.5)).toBe(false);
    expect(hasFiniteCoords('', '')).toBe(false);
    expect(hasFiniteCoords('   ', '10')).toBe(false);
    expect(hasFiniteCoords(Number.NaN, 12)).toBe(false);
    expect(hasFiniteCoords(Infinity, 12)).toBe(false);
    expect(formatCoords(null, null)).toBeNull();
  });

  it('retries once with enableHighAccuracy: false and longer timeout on timeout/unavailable', async () => {
    const calls: PositionOptions[] = [];
    const mockGeo = vi.fn((success, error, opts) => {
      calls.push(opts ?? {});
      if (calls.length === 1) {
        error?.({ code: 3, message: 'timeout' } as GeolocationPositionError);
        return;
      }
      success({
        coords: { latitude: 13.0827, longitude: 80.2707, accuracy: 80 } as GeolocationCoordinates,
        timestamp: Date.now(),
      } as GeolocationPosition);
    });

    const result = await getLocationWithRetry({ getCurrentPosition: mockGeo });
    expect(result).toEqual({ ok: true, lat: 13.0827, lng: 80.2707, accuracy: 80 });
    expect(calls).toEqual([HIGH_ACCURACY_GEO_OPTIONS, FALLBACK_GEO_OPTIONS]);
    expect(FALLBACK_GEO_OPTIONS.enableHighAccuracy).toBe(false);
    expect((FALLBACK_GEO_OPTIONS.timeout ?? 0) > (HIGH_ACCURACY_GEO_OPTIONS.timeout ?? 0)).toBe(true);
  });

  it('does NOT retry when permission is denied (code 1)', async () => {
    const mockGeo = vi.fn((_success, error) => {
      error?.({ code: 1, message: 'denied' } as GeolocationPositionError);
    });

    const result = await getLocationWithRetry({ getCurrentPosition: mockGeo });
    expect(result).toEqual({ ok: false, reason: 'denied' });
    expect(mockGeo).toHaveBeenCalledTimes(1);
  });

  it('returns unsupported when geolocation is absent', async () => {
    setGeoMock(undefined);
    const result = await getLocationWithRetry();
    expect(result).toEqual({ ok: false, reason: 'unsupported' });
  });
});

describe('PermissionRecovery', () => {
  it.each(['location', 'notifications', 'microphone'] as const)(
    'shows iPhone Safari, Android Chrome, and installed PWA steps for %s and triggers Try again',
    (permission) => {
      const onRetry = vi.fn();
      act(() => {
        root.render(<PermissionRecovery permission={permission} onRetry={onRetry} />);
      });

      clickButtonByText('iPhone Safari');
      expect(container.querySelectorAll('ol li').length).toBeGreaterThanOrEqual(2);
      const iosText = container.querySelector('ol')?.textContent ?? '';
      expect(iosText.toLowerCase()).toContain('iphone');

      clickButtonByText('Android Chrome');
      const androidText = container.querySelector('ol')?.textContent ?? '';
      expect(androidText.toLowerCase()).toContain('chrome');

      clickButtonByText('Installed PWA');
      const pwaText = container.querySelector('ol')?.textContent ?? '';
      expect(pwaText.toLowerCase()).toContain('try again');
      expect(pwaText.toLowerCase()).toContain('saferoam');

      clickButtonByText('Try again');
      expect(onRetry).toHaveBeenCalledTimes(1);
    }
  );

  it('selects Installed PWA tab automatically when running standalone', () => {
    mockMatchMedia(true);
    act(() => {
      root.render(<PermissionRecovery permission="location" onRetry={vi.fn()} />);
    });
    const activeTab = container.querySelector('button[role="tab"][aria-selected="true"]');
    expect(activeTab?.textContent?.trim()).toBe('Installed PWA');
  });
});

describe('HomeView location safety', () => {
  it('blocks automatic fake coordinates when location is denied and requires explicit consent to start without live location', async () => {
    sessionStorage.setItem('sr_geo_preprompt_seen', '1');
    const mockGeo = vi.fn((_s, error) => {
      error?.({ code: 1, message: 'denied' } as GeolocationPositionError);
    });
    setGeoMock(mockGeo);

    const postedBodies: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) return jsonResponse({ csrfToken: 'test-csrf' });
      if (url.includes('/geocode/search')) return jsonResponse([]);
      if (url.includes('/sessions/start')) {
        postedBodies.push(String(init?.body ?? ''));
        return jsonResponse({ shareToken: 'tok-1' }, 201);
      }
      return jsonResponse([]);
    });

    const onShareToken = vi.fn();
    const onChanged = vi.fn(async () => undefined);
    const setNotice = vi.fn();

    act(() => {
      root.render(
        <Home
          config={TEST_CONFIG}
          active={null}
          onChanged={onChanged}
          onShareToken={onShareToken}
          onSos={vi.fn()}
          onNavigate={vi.fn()}
          setNotice={setNotice}
        />
      );
    });
    await flush();

    const input = container.querySelector('input') as HTMLInputElement;
    act(() => {
      setNativeInputValue(input, 'Central Station');
    });
    const form = container.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(postedBodies).toHaveLength(0);
    expect(container.textContent).toContain('Trusted contacts will not see where I am');
    expect(container.textContent).toContain('Keep SafeRoam open so sharing can start when location turns on.');
    expect(container.textContent).toContain('Location access is turned off');
    expect(mockGeo).toHaveBeenCalledTimes(1);

    clickButtonByText('Start without live location');
    await flush();

    expect(postedBodies).toHaveLength(1);
    const body = JSON.parse(postedBodies[0]!);
    expect(body.originLat).toBeUndefined();
    expect(body.originLng).toBeUndefined();
    expect(body.destLat).toBeUndefined();
    expect(body.destLng).toBeUndefined();
    expect(postedBodies[0]).not.toContain('12.9716');
    expect(postedBodies[0]).not.toContain('77.5946');
    expect(postedBodies[0]).not.toContain('12.9784');
    expect(postedBodies[0]).not.toContain('77.6408');
  });

  it('shows Still trying... during retry and lets the user start without live location immediately without duplicate launch', async () => {
    sessionStorage.setItem('sr_geo_preprompt_seen', '1');
    let resolveSecondSuccess: ((pos: GeolocationPosition) => void) | null = null;
    let callCount = 0;
    const mockGeo = vi.fn((success, error) => {
      callCount += 1;
      if (callCount === 1) {
        error?.({ code: 3, message: 'timeout' } as GeolocationPositionError);
        return;
      }
      resolveSecondSuccess = success;
    });
    setGeoMock(mockGeo);

    const postedBodies: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/auth/csrf')) return jsonResponse({ csrfToken: 'test-csrf' });
      if (url.includes('/geocode/search')) return jsonResponse([]);
      if (url.includes('/sessions/start')) {
        postedBodies.push(String(init?.body ?? ''));
        return jsonResponse({ shareToken: 'tok-retry' }, 201);
      }
      return jsonResponse([]);
    });

    act(() => {
      root.render(
        <Home
          config={TEST_CONFIG}
          active={null}
          onChanged={async () => undefined}
          onShareToken={vi.fn()}
          onSos={vi.fn()}
          onNavigate={vi.fn()}
          setNotice={vi.fn()}
        />
      );
    });
    await flush();

    const input = container.querySelector('input') as HTMLInputElement;
    act(() => {
      setNativeInputValue(input, 'Railway Station');
    });
    const form = container.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(callCount).toBe(2);
    expect(container.textContent).toContain('Still trying…');
    expect(container.textContent).toContain('Keep SafeRoam open so sharing can start when location turns on.');
    expect(container.textContent).toContain('Start without live location');

    const skipBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start without live location')
    );
    expect(skipBtn).toBeDefined();
    expect(skipBtn?.disabled).toBe(false);

    act(() => {
      skipBtn?.click();
    });
    await flush();
    expect(postedBodies).toHaveLength(1);

    // Late GPS result from the cancelled retry must NOT fire a second session start.
    resolveSecondSuccess?.({
      coords: { latitude: 13.08, longitude: 80.27, accuracy: 50 } as GeolocationCoordinates,
      timestamp: Date.now(),
    } as GeolocationPosition);
    await flush();
    expect(postedBodies).toHaveLength(1);
    const body = JSON.parse(postedBodies[0]!);
    expect(body.originLat).toBeUndefined();
    expect(body.originLng).toBeUndefined();
  });

  it('shows Location not shared and No ping yet when active journey has null coordinates', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => jsonResponse([]));
    const active: Session = {
      sessionId: 'sess-1',
      status: 'active',
      startedAt: '2026-12-26T10:00:00.000Z',
      expectedEndAt: '2026-12-26T10:30:00.000Z',
      destAddress: 'Home',
      lastLat: null,
      lastLng: null,
      lastPingAt: null,
      pingCount: 0,
    };

    act(() => {
      root.render(
        <Home
          config={TEST_CONFIG}
          active={active}
          onChanged={async () => undefined}
          onShareToken={vi.fn()}
          onSos={vi.fn()}
          onNavigate={vi.fn()}
          setNotice={vi.fn()}
        />
      );
    });
    await flush();

    expect(container.textContent).toContain('Location not shared');
    expect(container.textContent).toContain('No ping yet');
    expect(container.textContent).not.toContain('Sharing on');
    expect(container.textContent).not.toContain('Acquiring…');
  });
});

describe('UnsafeZonesView location safety', () => {
  it('blocks zone submission when location is denied and shows recovery UI', async () => {
    sessionStorage.setItem('sr_geo_preprompt_seen', '1');
    setGeoMock((_s, error) => {
      error?.({ code: 1, message: 'denied' } as GeolocationPositionError);
    });

    const postCalls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (init?.method === 'POST' && String(input).includes('/zones')) {
        postCalls.push(String(init.body ?? ''));
        return jsonResponse({}, 201);
      }
      return jsonResponse([]);
    });

    act(() => {
      root.render(<UnsafeZones config={TEST_CONFIG} setNotice={vi.fn()} />);
    });
    await flush();

    const titleInput = container.querySelector('input') as HTMLInputElement;
    const descInput = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      setNativeInputValue(titleInput, 'Dark footpath');
      setNativeInputValue(descInput, 'Streetlights are out along the east lane.');
    });
    const form = container.querySelector('form') as HTMLFormElement;
    act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(postCalls).toHaveLength(0);
    expect(container.textContent).toContain('Location is needed to post a safety notice');
    expect(container.textContent).toContain('iPhone Safari');
  });
});

describe('Null-location wording on tracking, response, and alert views', () => {
  it('PublicTrackingView shows Location not shared and handles finite 0,0', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        userName: 'Asha',
        status: 'active',
        destAddress: 'Station',
        lastLat: null,
        lastLng: null,
        lastPingAt: null,
        hasAlert: false,
      })
    );

    act(() => {
      root.render(<PublicTracking token="tok-null" config={TEST_CONFIG} />);
    });
    await flush();

    expect(container.textContent).toContain('Location not shared');
    expect(container.textContent).toContain('No location update received');
    expect(container.textContent).not.toContain('Waiting…');
    expect(container.textContent).not.toContain('Acquiring…');
    expect(container.querySelector('a[href*="google.com/maps"]')).toBeNull();

    fetchSpy.mockResolvedValueOnce(
      jsonResponse({
        userName: 'Asha',
        status: 'active',
        destAddress: 'Null Island',
        lastLat: 0,
        lastLng: 0,
        lastPingAt: '2026-12-26T10:00:00.000Z',
        hasAlert: false,
      })
    );

    act(() => {
      root.render(<PublicTracking token="tok-zero" config={TEST_CONFIG} />);
    });
    await flush();

    expect(container.textContent).toContain('0.00000, 0.00000');
    expect(container.querySelector('a[href*="google.com/maps"]')).not.toBeNull();
  });

  it('ContactResponseView states Location unknown when coordinates are null', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse({
        userName: 'Asha',
        alertType: 'manual_sos',
        severity: 'critical',
        triggeredAt: '2026-12-26T10:00:00.000Z',
        lastLat: null,
        lastLng: null,
      })
    );

    act(() => {
      root.render(<ContactResponse token="resp-1" config={TEST_CONFIG} />);
    });
    await flush();

    expect(container.textContent).toContain('Location unknown — no coordinates were attached to this alert.');
    expect(container.querySelector('a[href*="google.com/maps"]')).toBeNull();
  });

  it('AlertsView shows Location unknown (not shared) when expanded alert has null coords', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      jsonResponse([
        {
          id: 'alert-1',
          alertType: 'manual_sos',
          severity: 'critical',
          status: 'active',
          isRead: false,
          lastLat: null,
          lastLng: null,
          createdAt: '2026-12-26T10:00:00.000Z',
          deliveries: [],
        },
      ])
    );

    act(() => {
      root.render(<Alerts setNotice={vi.fn()} />);
    });
    await flush();

    clickButtonByText('Inspect details');
    await flush();

    expect(container.textContent).toContain('Location unknown (not shared)');
    expect(container.textContent).not.toContain('Not captured');
  });
});

describe('SettingsView and ToolsView permission recovery', () => {
  it('SettingsView renders notification recovery steps when Notification.permission is denied', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ enabled: false }));
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'denied', requestPermission: vi.fn() },
    });

    act(() => {
      root.render(
        <Settings
          config={TEST_CONFIG}
          user={TEST_USER}
          onUserRefresh={async () => undefined}
          setNotice={vi.fn()}
          onLogout={async () => undefined}
        />
      );
    });
    await flush();

    expect(container.textContent).toContain('Notifications are blocked');
    expect(container.textContent).toContain('Try again');
  });

  it('ToolsView renders microphone recovery steps when getUserMedia throws NotAllowedError', async () => {
    sessionStorage.setItem('sr_mic_preprompt_seen', '1');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse([]));
    Object.defineProperty(window, 'MediaRecorder', {
      configurable: true,
      value: class {},
    });
    Object.defineProperty(window.navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockRejectedValue(Object.assign(new Error('Denied'), { name: 'NotAllowedError' })),
      },
    });

    act(() => {
      root.render(
        <Tools
          config={TEST_CONFIG}
          active={null}
          shareToken={null}
          setShareToken={vi.fn()}
          enableShake={async () => undefined}
          setFakeCall={vi.fn()}
          setNotice={vi.fn()}
        />
      );
    });
    await flush();

    clickButtonByText('Record audio');
    await flush();

    expect(container.textContent).toContain('Microphone access is blocked');
    expect(container.textContent).toContain('Try again');
  });
});
