// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  THEME_REVEAL_DURATION_MS,
  THEME_REVEAL_EASING,
  computeMaxRevealRadius,
  getRevealOrigin,
  runThemeViewTransition,
} from '../../apps/web-client/src/lib/themeTransition';
import { ThemeToggle } from '../../apps/web-client/src/components/ui/ThemeToggle';
import { ActionSheet } from '../../apps/web-client/src/components/ui/ActionSheet';
import { Switch } from '../../apps/web-client/src/components/ui/Switch';
import { SegmentedControl } from '../../apps/web-client/src/components/ui/SegmentedControl';
import { SosCountdown } from '../../apps/web-client/src/components/SosCountdown';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function mockMatchMedia(reducedMotion: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = '';
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const metaLight = document.createElement('meta');
  metaLight.setAttribute('name', 'theme-color');
  metaLight.setAttribute('content', '#FAF9F7');
  document.head.appendChild(metaLight);

  mockMatchMedia(false);
  delete (document as Document & { startViewTransition?: unknown }).startViewTransition;
  delete (document.documentElement as HTMLElement & { animate?: unknown }).animate;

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
  vi.restoreAllMocks();
});

describe('Theme circular View Transition helper', () => {
  it('runs circular reveal from origin to farthest corner when supported', async () => {
    let resolveFinished!: () => void;
    const finished = new Promise<void>((resolve) => {
      resolveFinished = resolve;
    });
    const ready = Promise.resolve();
    const animateMock = vi.fn();
    Object.defineProperty(document.documentElement, 'animate', {
      configurable: true,
      value: animateMock,
    });

    const startVTMock = vi.fn((cb: () => void) => {
      cb();
      return { ready, finished };
    });
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startVTMock,
    });

    const applied = vi.fn();
    const origin = { x: 100, y: 60 };
    const expectedRadius = computeMaxRevealRadius(origin);

    const usedVT = runThemeViewTransition(applied, origin);
    expect(usedVT).toBe(true);
    expect(startVTMock).toHaveBeenCalledTimes(1);
    expect(applied).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains('sr-theme-vt')).toBe(true);

    await ready;
    await Promise.resolve();

    expect(animateMock).toHaveBeenCalledWith(
      {
        clipPath: [
          `circle(0px at ${origin.x}px ${origin.y}px)`,
          `circle(${expectedRadius}px at ${origin.x}px ${origin.y}px)`,
        ],
      },
      {
        duration: THEME_REVEAL_DURATION_MS,
        easing: THEME_REVEAL_EASING,
        pseudoElement: '::view-transition-new(root)',
      }
    );

    resolveFinished();
    await finished;
    await Promise.resolve();
    expect(document.documentElement.classList.contains('sr-theme-vt')).toBe(false);
  });

  it('falls back synchronously when startViewTransition is unsupported', () => {
    const applied = vi.fn();
    const usedVT = runThemeViewTransition(applied, { x: 20, y: 20 });
    expect(usedVT).toBe(false);
    expect(applied).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains('sr-theme-vt')).toBe(false);
  });

  it('falls back synchronously when prefers-reduced-motion: reduce is active', () => {
    mockMatchMedia(true);
    const startVTMock = vi.fn();
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startVTMock,
    });

    const applied = vi.fn();
    const usedVT = runThemeViewTransition(applied, { x: 20, y: 20 });
    expect(usedVT).toBe(false);
    expect(startVTMock).not.toHaveBeenCalled();
    expect(applied).toHaveBeenCalledTimes(1);
  });

  it('cleans up and applies update synchronously if startViewTransition throws', () => {
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: vi.fn(() => {
        throw new Error('transition aborted');
      }),
    });

    const applied = vi.fn();
    const usedVT = runThemeViewTransition(applied, { x: 50, y: 50 });
    expect(usedVT).toBe(false);
    expect(applied).toHaveBeenCalledTimes(1);
    expect(document.documentElement.classList.contains('sr-theme-vt')).toBe(false);
  });

  it('resolves pointer origin or falls back to toggle button center for keyboard activation', () => {
    expect(getRevealOrigin({ clientX: 120, clientY: 48, detail: 1 }, null)).toEqual({ x: 120, y: 48 });

    const btn = document.createElement('button');
    btn.getBoundingClientRect = () =>
      ({ left: 200, top: 20, width: 44, height: 44, right: 244, bottom: 64, x: 200, y: 20, toJSON: () => ({}) }) as DOMRect;
    expect(getRevealOrigin({ clientX: 0, clientY: 0, detail: 0 }, btn)).toEqual({ x: 222, y: 42 });
  });
});

describe('ThemeToggle persistence and theme-color sync', () => {
  it('persists dark/light to localStorage.sr_client_theme and syncs meta theme-color', () => {
    act(() => {
      root.render(<ThemeToggle compact />);
    });

    const btn = container.querySelector('button')!;
    expect(localStorage.getItem('sr_client_theme')).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#FAF9F7');

    act(() => {
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('sr_client_theme')).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#0A0A0B');
    expect(btn.getAttribute('aria-label')).toBe('Switch to light theme');

    act(() => {
      btn.click();
    });
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('sr_client_theme')).toBe('light');
    expect(document.querySelector('meta[name="theme-color"]')?.getAttribute('content')).toBe('#FAF9F7');
  });
});

describe('HIG component semantics and keyboard behavior', () => {
  it('Switch exposes role="switch", aria-checked, and toggles on click', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(<Switch checked={false} onChange={onChange} label="SMS alerts" />);
    });

    const sw = container.querySelector('button[role="switch"]') as HTMLButtonElement;
    expect(sw).not.toBeNull();
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.className).toContain('min-h-[44px]');

    act(() => {
      sw.click();
    });
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('SegmentedControl supports ArrowRight/ArrowLeft keyboard navigation', () => {
    const onChange = vi.fn();
    act(() => {
      root.render(
        <SegmentedControl
          ariaLabel="Expected duration"
          value="30"
          onChange={onChange}
          options={[
            { value: '15', label: '15m' },
            { value: '30', label: '30m' },
            { value: '60', label: '1h' },
          ]}
        />
      );
    });

    const tabs = [...container.querySelectorAll<HTMLButtonElement>('button[role="tab"]')];
    expect(tabs).toHaveLength(3);
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');

    act(() => {
      tabs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith('60');

    act(() => {
      tabs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith('15');
  });

  it('ActionSheet renders plain text-style destructive button (no filled red) and closes on Escape', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    act(() => {
      root.render(
        <ActionSheet
          open={true}
          title="Remove contact?"
          message="This stops sending future alerts to this contact."
          confirmLabel="Remove"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      );
    });

    const dialog = container.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    const confirmBtn = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Remove')!;
    expect(confirmBtn.className).not.toContain('bg-sr-emergency');

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe('Safety overrides style — SOS has zero transition, blur, or delay', () => {
  it('dispatches SOS immediately with zero animation/transition/blur classes on emergency controls', () => {
    vi.useFakeTimers();
    const onSend = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} isOffline emergencyNumber="112" />);
    });

    const findBtn = (text: string) =>
      [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;

    const trigger = findBtn('Send SOS');
    expect(trigger.className).not.toMatch(/transition-|animate-|backdrop-blur|active:scale/);

    act(() => {
      trigger.click();
    });

    const sendNow = findBtn('Send SOS now');
    const cancel = findBtn('Cancel');
    const call112 = container.querySelector('a[href="tel:112"]')!;

    for (const el of [sendNow, cancel, call112]) {
      expect(el.className).not.toMatch(/transition-|animate-|backdrop-blur|active:scale/);
    }

    // Synchronous dispatch — zero timer advancement required
    act(() => {
      sendNow.click();
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
