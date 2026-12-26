// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientConfig, EmergencyPage, TrackingPage } from '../../apps/web-client/src/types/app';

const { apiMock } = vi.hoisted(() => ({
  apiMock: vi.fn(),
}));

vi.mock('../../apps/web-client/src/lib/api', () => ({
  api: apiMock,
}));

import { PublicTracking } from '../../apps/web-client/src/features/tracking/PublicTrackingView';
import { ContactResponse } from '../../apps/web-client/src/features/tracking/ContactResponseView';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const MOCK_CONFIG: ClientConfig = {
  market: {
    countryCode: 'IN',
    emergencyNumber: '112',
    currency: 'INR',
    phonePrefix: '+91',
  },
  journeyDurations: [{ value: 30, label: '30m' }],
  transportModes: [{ value: 'walk', label: 'Walk' }],
  snoozeDurations: [{ value: 5, label: '5m' }],
  fakeCallDelays: [{ value: 5, label: '5 seconds' }],
  zoneCategories: [{ value: 'poor_lighting', label: 'Poor lighting' }],
} as ClientConfig;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-26T10:06:00.000Z'));
  apiMock.mockReset();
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
    await Promise.resolve();
  });
}

describe('PublicTracking (/track/:token)', () => {
  it('shows last-known coordinates and stale-age warning when a 15s refresh fails after initial load', async () => {
    const initial: TrackingPage = {
      sessionId: 'sess-1',
      userName: 'Asha',
      status: 'active',
      hasAlert: false,
      destAddress: 'Indiranagar Metro',
      lastLat: '12.97160',
      lastLng: '77.59460',
      lastPingAt: '2026-12-26T10:00:00.000Z',
    } as TrackingPage;

    apiMock.mockResolvedValueOnce(initial);

    await act(async () => {
      root.render(<PublicTracking token="tok-123" config={MOCK_CONFIG} />);
    });
    await flushAsync();

    expect(container.textContent).toContain('12.97160, 77.59460');
    const callLink = container.querySelector('a[href="tel:112"]');
    expect(callLink).not.toBeNull();
    expect(callLink?.textContent).toContain('Call 112');
    expect(container.querySelector('[role="alert"]')).toBeNull();

    // Advance 15 seconds — refresh fails
    apiMock.mockRejectedValueOnce(new Error('Network offline'));
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    await flushAsync();

    // Must keep last-known coordinates on screen (NOT full error screen)
    expect(container.textContent).not.toContain('Journey link unavailable');
    expect(container.textContent).toContain('12.97160, 77.59460');
    const warning = container.querySelector('[role="alert"]');
    expect(warning).not.toBeNull();
    expect(warning?.textContent).toContain('Last received 6 minutes ago');
    expect(warning?.textContent).toContain('Network offline');

    // Next 15s poll succeeds — warning clears and new coords appear
    apiMock.mockResolvedValueOnce({
      ...initial,
      lastLat: '12.97500',
      lastLng: '77.60100',
      lastPingAt: '2026-12-26T10:06:30.000Z',
    });
    await act(async () => {
      vi.advanceTimersByTime(15_000);
    });
    await flushAsync();

    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain('12.97500, 77.60100');
  });

  it('shows the full error screen with Call 112 only when initial load never succeeded', async () => {
    apiMock.mockRejectedValueOnce(new Error('Link expired'));

    await act(async () => {
      root.render(<PublicTracking token="tok-expired" config={MOCK_CONFIG} />);
    });
    await flushAsync();

    expect(container.textContent).toContain('Journey link unavailable');
    expect(container.textContent).toContain('Link expired');
    const callLink = container.querySelector('a[href="tel:112"]');
    expect(callLink).not.toBeNull();
    expect(callLink?.textContent).toContain('Call 112');
  });

  it('shows a calm "This journey has ended" card with no red, no old location, and stops polling when completed without alert', async () => {
    apiMock.mockResolvedValueOnce({
      status: 'completed',
      endedAt: '2026-12-26T10:05:00.000Z',
      hasAlert: false,
    });

    await act(async () => {
      root.render(<PublicTracking token="tok-ended" config={MOCK_CONFIG} />);
    });
    await flushAsync();

    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('This journey has ended');
    expect(container.textContent).toContain('Live sharing has stopped.');
    expect(container.textContent?.toLowerCase()).not.toContain('arrived safely');
    expect(container.textContent).not.toContain('12.97160');
    expect(container.querySelector('a[href*="google.com/maps"]')).toBeNull();
    // Calm card — no emergency red button/link when hasAlert is false
    expect(container.querySelector('a[href="tel:112"]')).toBeNull();

    // Must stop 15-second polling once completed
    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    await flushAsync();
    expect(apiMock).toHaveBeenCalledTimes(1);
  });

  it('shows worried wording and prominent Call 112 when completed with an alert, never says arrived safely, and stops polling', async () => {
    apiMock.mockResolvedValueOnce({
      status: 'completed',
      endedAt: '2026-12-26T10:05:00.000Z',
      hasAlert: true,
    });

    await act(async () => {
      root.render(<PublicTracking token="tok-ended-alert" config={MOCK_CONFIG} />);
    });
    await flushAsync();

    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(
      "This journey has ended. If you're worried, call the person or 112."
    );
    expect(container.textContent?.toLowerCase()).not.toContain('arrived safely');
    const callLink = container.querySelector('a[href="tel:112"]');
    expect(callLink).not.toBeNull();
    expect(callLink?.textContent).toContain('Call 112');

    // Stops polling once completed
    await act(async () => {
      vi.advanceTimersByTime(45_000);
    });
    await flushAsync();
    expect(apiMock).toHaveBeenCalledTimes(1);
  });
});

describe('ContactResponse (/respond/:token)', () => {
  it('renders a prominent Call 112 tel: link separate from acknowledge buttons', async () => {
    const alertData: EmergencyPage = {
      alertId: 'alert-1',
      userName: 'Asha',
      alertType: 'manual_sos',
      severity: 'critical',
      triggeredAt: '2026-12-26T10:00:00.000Z',
      lastLat: '12.97160',
      lastLng: '77.59460',
    } as EmergencyPage;

    apiMock.mockResolvedValueOnce(alertData);

    await act(async () => {
      root.render(<ContactResponse token="resp-1" config={MOCK_CONFIG} />);
    });
    await flushAsync();

    const callLink = container.querySelector('a[href="tel:112"]');
    expect(callLink).not.toBeNull();
    expect(callLink?.textContent).toContain('Call 112');

    const buttons = [...container.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(buttons.some((t) => t?.includes('I’m responding'))).toBe(true);
    expect(buttons.some((t) => t?.includes('I called 112'))).toBe(true);

    // Separate container from the acknowledge button row
    const ackRow = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('I’m responding')
    )?.parentElement;
    expect(ackRow?.contains(callLink!)).toBe(false);

    // Acknowledge — Call 112 stays visible
    apiMock.mockResolvedValueOnce({ ok: true });
    const respondBtn = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('I’m responding')
    )!;
    await act(async () => {
      respondBtn.click();
    });
    await flushAsync();

    expect(container.textContent).toContain('Response recorded');
    expect(container.querySelector('a[href="tel:112"]')).not.toBeNull();
  });

  it('keeps Call 112 visible if the response link fails to load', async () => {
    apiMock.mockRejectedValueOnce(new Error('Invalid token'));

    await act(async () => {
      root.render(<ContactResponse token="resp-bad" config={MOCK_CONFIG} />);
    });
    await flushAsync();

    expect(container.textContent).toContain('Response link unavailable');
    expect(container.querySelector('a[href="tel:112"]')).not.toBeNull();
  });
});
