import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  beforeEach(() => {
    sessionStorage.clear();
    document.body.className = '';
    document.body.removeAttribute('data-theme');
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('dark') ? false : false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  it('defaults to light when no preference is stored and system prefers light', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    TestBed.flushEffects();
    expect(service.isDark()).toBe(false);
    expect(document.body.classList.contains('dark-theme')).toBe(false);
    expect(sessionStorage.getItem('sr_theme')).toBe('light');
  });

  it('honors saved dark theme in sessionStorage', () => {
    sessionStorage.setItem('sr_theme', 'dark');
    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    TestBed.flushEffects();
    expect(service.isDark()).toBe(true);
    expect(document.body.classList.contains('dark-theme')).toBe(true);
    expect(document.body.getAttribute('data-theme')).toBe('dark');
  });

  it('falls back to system dark mode when sessionStorage is empty', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn(() => ({
        matches: true,
        media: '(prefers-color-scheme: dark)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    TestBed.flushEffects();
    expect(service.isDark()).toBe(true);
  });

  it('toggleTheme and setTheme update body attributes and sessionStorage', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    service.toggleTheme();
    TestBed.flushEffects();
    expect(service.isDark()).toBe(true);
    expect(sessionStorage.getItem('sr_theme')).toBe('dark');

    service.setTheme(false);
    TestBed.flushEffects();
    expect(service.isDark()).toBe(false);
    expect(document.body.getAttribute('data-theme')).toBeNull();
    expect(sessionStorage.getItem('sr_theme')).toBe('light');
  });

  it('uses startViewTransition circular reveal when supported and motion is allowed', async () => {
    let resolveFinished!: () => void;
    const finished = new Promise<void>((resolve) => {
      resolveFinished = resolve;
    });
    const animateMock = vi.fn();
    Object.defineProperty(document.documentElement, 'animate', {
      configurable: true,
      value: animateMock,
    });
    const startVTMock = vi.fn((cb: () => void) => {
      cb();
      return { ready: Promise.resolve(), finished };
    });
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startVTMock,
    });

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    service.toggleTheme({ clientX: 80, clientY: 40, detail: 1 } as MouseEvent);
    TestBed.flushEffects();

    expect(startVTMock).toHaveBeenCalledTimes(1);
    expect(service.isDark()).toBe(true);
    expect(sessionStorage.getItem('sr_theme')).toBe('dark');
    expect(document.documentElement.classList.contains('sr-theme-vt')).toBe(true);

    await Promise.resolve();
    await Promise.resolve();
    expect(animateMock).toHaveBeenCalledTimes(1);

    resolveFinished();
    await finished;
    await Promise.resolve();
    expect(document.documentElement.classList.contains('sr-theme-vt')).toBe(false);
  });

  it('skips startViewTransition when prefers-reduced-motion: reduce is active', () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: vi.fn((query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    const startVTMock = vi.fn();
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startVTMock,
    });

    TestBed.configureTestingModule({});
    const service = TestBed.inject(ThemeService);
    service.toggleTheme();
    TestBed.flushEffects();

    expect(startVTMock).not.toHaveBeenCalled();
    expect(service.isDark()).toBe(true);
    expect(sessionStorage.getItem('sr_theme')).toBe('dark');
  });
});
