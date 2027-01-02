// @vitest-environment jsdom
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { api, setCsrfToken } from '../../apps/web-client/src/lib/api';
import { resetPqcSession, rotatePqcSession } from '../../apps/web-client/src/lib/quantumCrypto';
import { AuthenticatedApp } from '../../apps/web-client/src/app/AuthenticatedApp';
import { Home } from '../../apps/web-client/src/features/journey/HomeView';
import { Checkins } from '../../apps/web-client/src/features/checkins/CheckinsView';
import { InputField, SelectField, TextareaField } from '../../apps/web-client/src/components/ui/FormField';
import { ActionSheet } from '../../apps/web-client/src/components/ui/ActionSheet';
import { Sheet } from '../../apps/web-client/src/components/ui/Sheet';
import { FieldError } from '../../apps/web-client/src/lib/ui';
import * as apiModule from '../../apps/web-client/src/lib/api';
import type { Alert, ClientConfig, User } from '../../apps/web-client/src/types/app';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
(globalThis as unknown as { __SAFEROAM_DEMO_MODE__?: boolean }).__SAFEROAM_DEMO_MODE__ = false;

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

const TEST_USER: User = {
  id: 'u-1',
  name: 'Asha Rao',
  email: 'asha@saferoam.app',
  phone: '+919876543210',
  role: 'user',
  hasDuressPassword: false,
  emailVerified: true,
  phoneVerified: true,
  mfaEnabled: false,
};

async function flush() {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((r) => setTimeout(r, 25));
    });
  }
}

describe('Redesign regression guards', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    setCsrfToken(null);
    resetPqcSession();
    window.history.replaceState(null, '', '/');
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((q: string) => ({
        matches: false,
        media: q,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
    window.scrollTo = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    setCsrfToken(null);
    resetPqcSession();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('api() unwraps { success: true, data: null } to null and rotatePqcSession syncs CSRF token for subsequent POSTs', async () => {
    const { publicKey } = ml_kem768.keygen();
    const publicKeyBase64 = btoa(String.fromCharCode(...publicKey));
    const postedCsrfHeaders: string[] = [];
    let csrfCalls = 0;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/sessions/active')) {
        return new Response(JSON.stringify({ success: true, data: null }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.endsWith('/auth/csrf')) {
        csrfCalls += 1;
        return new Response(JSON.stringify({ data: { csrfToken: `csrf-tok-${csrfCalls}` } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/crypto/pqc-key')) {
        return new Response(
          JSON.stringify({
            data: {
              keyId: 'k-sync-1',
              mode: 'ML-KEM-768+AES-256-GCM',
              publicKeyBase64,
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/crypto/pqc-handshake')) {
        const hdr = new Headers(init?.headers).get('x-csrf-token') ?? '';
        postedCsrfHeaders.push(`handshake:${hdr}`);
        // First attempt returns 403 to force CSRF refresh inside rotatePqcSession
        if (postedCsrfHeaders.length === 1) {
          return new Response(JSON.stringify({ message: 'Invalid CSRF' }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({ data: { verified: true, establishedAt: '2026-12-27T08:00:00.000Z' } }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url.endsWith('/checkins')) {
        const hdr = new Headers(init?.headers).get('x-csrf-token') ?? '';
        postedCsrfHeaders.push(`post:${hdr}`);
        return new Response(JSON.stringify({ data: { id: 'chk-1' } }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    // 1. Null-data envelope unwrapping
    const active = await api<unknown>('/sessions/active');
    expect(active).toBeNull();

    // 2. PQC handshake refreshes CSRF on 403 and syncs it into api.ts for the next POST
    const pqcState = await rotatePqcSession('ML-KEM-768+AES-256-GCM');
    expect(pqcState.status).toBe('active');
    expect(csrfCalls).toBe(2);

    await api('/checkins', { method: 'POST', body: JSON.stringify({ test: true }) });
    expect(csrfCalls).toBe(2); // Reuses synchronized token without re-fetching /auth/csrf
    expect(postedCsrfHeaders).toEqual([
      'handshake:csrf-tok-1',
      'handshake:csrf-tok-2',
      'post:csrf-tok-2',
    ]);
  });

  it('CheckinsView formats datetime-local accurately across DST spring-forward without +1h shift', async () => {
    // Mock a Date whose local wall-clock offset differs before vs after subtracting offset
    const realDate = Date;
    class DstSpringForwardDate extends realDate {
      override getFullYear() { return 2026; }
      override getMonth() { return 2; } // March
      override getDate() { return 8; }
      override getHours() { return 3; }
      override getMinutes() { return 15; }
      // Simulate getTimezoneOffset() changing if someone incorrectly mutates local minutes
      override getTimezoneOffset() { return 240; }
      override setMinutes(m: number) {
        // Reproduce V8/America/New_York DST jump when shifting 03:15 - 240m -> 23:15 EST (+300m)
        const shifted = super.setMinutes(m);
        if (m < 0) super.setTime(shifted + 60 * 60_000);
        return this.getTime();
      }
    }
    vi.stubGlobal('Date', DstSpringForwardDate);
    vi.spyOn(apiModule, 'api').mockResolvedValue([]);

    await act(async () => {
      root.render(<Checkins setNotice={vi.fn()} />);
    });

    const input = container.querySelector('input[type="datetime-local"]') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('2026-03-08T03:15');
  });

  it('FormField and FieldError do not render empty role="alert" when invalid={true} or error is whitespace', () => {
    act(() => {
      root.render(
        <div>
          <InputField label="Name" invalid value="" onChange={vi.fn()} />
          <InputField label="Email" error="   " value="" onChange={vi.fn()} />
          <TextareaField label="Notes" invalid value="" onChange={vi.fn()} />
          <SelectField label="Category" error=" " value="a" onChange={vi.fn()}>
            <option value="a">A</option>
          </SelectField>
          <FieldError message="   " />
        </div>
      );
    });

    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(0);
    const input = container.querySelector('input') as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('ActionSheet and Sheet skip hidden / display:none responsive elements when focusing initially', () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el instanceof HTMLElement && el.classList.contains('hidden')) {
        return { ...origGetComputedStyle(el), display: 'none', visibility: 'visible' } as CSSStyleDeclaration;
      }
      return origGetComputedStyle(el);
    });

    // ActionSheet: desktop cancel button has `hidden ... sm:flex`; mobile cancel button is visible
    act(() => {
      root.render(
        <ActionSheet
          open
          title="Confirm"
          message="Proceed?"
          confirmLabel="Delete"
          cancelLabel="Keep"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
      );
    });
    act(() => {
      rafQueue.splice(0).forEach((cb) => cb(0));
    });

    const activeActionEl = document.activeElement as HTMLElement | null;
    expect(activeActionEl?.tagName).toBe('BUTTON');
    expect(activeActionEl?.classList.contains('hidden')).toBe(false);
    expect(activeActionEl?.textContent).toContain('Keep');

    // Sheet: first button is hidden, second button is visible
    act(() => {
      root.render(
        <Sheet open enableDetents={false} onClose={vi.fn()} ariaLabel="Menu">
          <button type="button" className="hidden">Hidden Action</button>
          <button type="button">Visible Action</button>
        </Sheet>
      );
    });
    act(() => {
      rafQueue.splice(0).forEach((cb) => cb(0));
    });

    expect((document.activeElement as HTMLElement | null)?.textContent).toBe('Visible Action');
  });

  it('Static invariants: zero raw hex in AuthenticatedApp, min-w-0 in CheckinsView, fixed QuantumCipherBadge, sr-only file input in ToolsView', () => {
    const srcRoot = path.resolve(process.cwd(), 'apps/web-client/src');
    const authAppSrc = fs.readFileSync(path.join(srcRoot, 'app/AuthenticatedApp.tsx'), 'utf8');
    const checkinsSrc = fs.readFileSync(path.join(srcRoot, 'features/checkins/CheckinsView.tsx'), 'utf8');
    const badgeSrc = fs.readFileSync(path.join(srcRoot, 'components/QuantumCipherBadge.tsx'), 'utf8');
    const toolsSrc = fs.readFileSync(path.join(srcRoot, 'features/vault/ToolsView.tsx'), 'utf8');

    expect(authAppSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(checkinsSrc).toContain('className="min-w-0 space-y-5 lg:col-span-7"');
    expect(checkinsSrc).toContain('className="min-w-0 lg:col-span-5"');
    expect(badgeSrc).toContain('createPortal');
    expect(badgeSrc).toContain('fixed z-50');
    expect(toolsSrc).toContain('className="sr-only"');
    expect(toolsSrc).not.toMatch(/<input[^>]*type="file"[^>]*className="hidden"/);
  });

  it('Behavioral invariants: saferoam:alerts-changed sync, Journeys CTA, HomeView readiness & SosCountdown order', async () => {
    let alertsState: Alert[] = [
      {
        id: 'a-1',
        alertType: 'manual_sos',
        severity: 'critical',
        status: 'open',
        isRead: false,
        createdAt: '2026-12-27T08:00:00.000Z',
        lastLat: null,
        lastLng: null,
      },
    ];

    vi.spyOn(apiModule, 'apiPage').mockImplementation(async (url: string) => {
      if (url.startsWith('/alerts')) {
        return { data: alertsState as never[], meta: { limit: 25, nextCursor: null, hasMore: false } };
      }
      return { data: [], meta: { limit: 25, nextCursor: null, hasMore: false } };
    });
    vi.spyOn(apiModule, 'api').mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === '/users/me') return TEST_USER;
      if (url === '/sessions/active') return null;
      if (url === '/crypto/pqc-key') throw new Error('no pqc');
      if (url.startsWith('/alerts') && (!init?.method || init.method === 'GET')) return alertsState;
      if (url === '/alerts/a-1/read' && init?.method === 'PATCH') {
        alertsState = alertsState.map((a) => (a.id === 'a-1' ? { ...a, isRead: true } : a));
        return { ok: true };
      }
      return [];
    });

    // 1. AuthenticatedApp alerts unread badge + Journeys CTA
    window.history.replaceState(null, '', '/?view=journeys');
    await act(async () => {
      root.render(<AuthenticatedApp config={TEST_CONFIG} />);
    });
    await flush();

    const navAlerts = container.querySelector('nav[aria-label="Primary navigation"] button[aria-label*="Alerts"]');
    expect(navAlerts?.getAttribute('aria-label')).toBe('Alerts (1 unread)');

    const startJourneyBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Start a journey')
    );
    expect(startJourneyBtn).toBeDefined();
    await act(async () => {
      startJourneyBtn!.click();
    });
    await flush();
    expect(container.textContent).toContain('Where are you headed?');

    // SosCountdown order-first lg:order-last on HomeView
    const sosTrigger = container.querySelector('button[aria-label*="Send SOS alert"]');
    expect(sosTrigger?.parentElement?.className).toContain('order-first');
    expect(sosTrigger?.parentElement?.className).toContain('lg:order-last');

    // Navigate to Alerts and mark read -> badge clears
    await act(async () => {
      container.querySelector('nav[aria-label="Primary navigation"] button[aria-label*="Alerts"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();

    const menuBtn = container.querySelector('button[aria-label*="More actions for"]') as HTMLButtonElement;
    await act(async () => {
      menuBtn.click();
    });
    await flush();
    const markRead = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('Mark read')
    ) as HTMLButtonElement;
    await act(async () => {
      markRead.click();
    });
    await flush();
    expect(
      container.querySelector('nav[aria-label="Primary navigation"] button[aria-label*="Alerts"]')?.getAttribute('aria-label')
    ).toBe('Alerts');

    // 2. HomeView readiness Checking… / Unavailable states
    const pendingSpy = vi.spyOn(apiModule, 'api').mockImplementation(() => new Promise(() => undefined));
    await act(async () => {
      root.render(
        <Home
          config={TEST_CONFIG}
          active={null}
          onChanged={vi.fn()}
          onShareToken={vi.fn()}
          onSos={vi.fn()}
          onNavigate={vi.fn()}
          setNotice={vi.fn()}
        />
      );
    });
    const rowsLoading = Array.from(container.querySelectorAll('button')).filter((b) =>
      /Trusted circle|Pending check-ins|Safety alerts/.test(b.textContent ?? '')
    );
    expect(rowsLoading).toHaveLength(3);
    rowsLoading.forEach((r) => expect(r.textContent).toContain('Checking…'));

    pendingSpy.mockRejectedValue(new Error('down'));
    await act(async () => {
      root.render(
        <Home
          key="err-state"
          config={TEST_CONFIG}
          active={null}
          onChanged={vi.fn()}
          onShareToken={vi.fn()}
          onSos={vi.fn()}
          onNavigate={vi.fn()}
          setNotice={vi.fn()}
        />
      );
    });
    await flush();
    const rowsErr = Array.from(container.querySelectorAll('button')).filter((b) =>
      /Trusted circle|Pending check-ins|Safety alerts/.test(b.textContent ?? '')
    );
    rowsErr.forEach((r) => expect(r.textContent).toContain('Unavailable'));
  });

  it('api() syncs CSRF via saferoam:csrf-updated event and retries once on 403 CSRF_INVALID or CSRF message', async () => {
    const sentTokens: string[] = [];
    let csrfFetches = 0;
    let contactsAttempt = 0;
    let alertsAttempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.endsWith('/auth/csrf')) {
          csrfFetches += 1;
          return new Response(JSON.stringify({ data: { csrfToken: `fresh-csrf-${csrfFetches}` } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.endsWith('/contacts')) {
          contactsAttempt += 1;
          sentTokens.push(`contacts:${new Headers(init?.headers).get('x-csrf-token') ?? ''}`);
          if (contactsAttempt === 1) {
            return new Response(
              JSON.stringify({ code: 'CSRF_INVALID', message: 'Token rejected' }),
              { status: 403, headers: { 'content-type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ data: { ok: true } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        if (url.endsWith('/alerts')) {
          alertsAttempt += 1;
          sentTokens.push(`alerts:${new Headers(init?.headers).get('x-csrf-token') ?? ''}`);
          if (alertsAttempt === 1) {
            return new Response(
              JSON.stringify({ message: 'Missing or invalid CSRF token.' }),
              { status: 403, headers: { 'content-type': 'application/json' } }
            );
          }
          return new Response(JSON.stringify({ data: { ok: true } }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response('{}', { status: 404 });
      })
    );

    // 1. saferoam:csrf-updated synchronizes api() without calling /auth/csrf first
    window.dispatchEvent(
      new CustomEvent('saferoam:csrf-updated', { detail: { csrfToken: 'synced-from-queue' } })
    );
    const res1 = await api<{ ok: boolean }>('/contacts', { method: 'POST', body: '{}' });
    expect(res1).toEqual({ ok: true });
    expect(csrfFetches).toBe(1);
    expect(sentTokens.slice(0, 2)).toEqual([
      'contacts:synced-from-queue',
      'contacts:fresh-csrf-1',
    ]);

    // 2. 403 with "Missing or invalid CSRF token." message also refreshes & retries once
    const res2 = await api<{ ok: boolean }>('/alerts', { method: 'POST', body: '{}' });
    expect(res2).toEqual({ ok: true });
    expect(csrfFetches).toBe(2);
    expect(sentTokens.slice(2)).toEqual([
      'alerts:fresh-csrf-1',
      'alerts:fresh-csrf-2',
    ]);
  });

  it('Sheet keeps focus inside [role="dialog"] across inline onClose re-renders while open and restores on close', () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });

    function Harness({ open, tick }: { open: boolean; tick: number }) {
      return (
        <div>
          <button type="button" id="more-trigger">
            More
          </button>
          <Sheet open={open} enableDetents={false} onClose={() => { void tick; }} title="Safety Workspace">
            <button type="button" id="sheet-action-btn">
              Check-ins ({tick})
            </button>
          </Sheet>
        </div>
      );
    }

    act(() => {
      root.render(<Harness open={false} tick={0} />);
    });
    const trigger = container.querySelector('#more-trigger') as HTMLButtonElement;
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    // Open Sheet -> focus moves inside dialog
    act(() => {
      root.render(<Harness open={true} tick={1} />);
    });
    act(() => {
      rafQueue.splice(0).forEach((cb) => cb(0));
    });

    const dialog = container.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog).not.toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(trigger);

    // Focus specific child inside dialog and re-render with a new inline onClose reference
    const actionBtn = container.querySelector('#sheet-action-btn') as HTMLButtonElement;
    actionBtn.focus();
    expect(document.activeElement).toBe(actionBtn);

    act(() => {
      root.render(<Harness open={true} tick={2} />);
    });
    act(() => {
      rafQueue.splice(0).forEach((cb) => cb(0));
    });

    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(actionBtn);

    // Closing restores focus back to trigger
    act(() => {
      root.render(<Harness open={false} tick={3} />);
    });
    expect(document.activeElement).toBe(trigger);
  });
});
