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

  it('applies dark theme to documentElement and theme-color meta safely when document.body is null', () => {
    sessionStorage.setItem('sr_theme', 'dark');
    document.documentElement.classList.remove('dark-theme');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.style.colorScheme = '';

    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#FAF9F7');
    document.head.appendChild(meta);

    const originalBody = document.body;
    Object.defineProperty(document, 'body', {
      configurable: true,
      get: () => null,
    });

    try {
      TestBed.configureTestingModule({});
      const service = TestBed.inject(ThemeService);
      TestBed.flushEffects();

      expect(service.isDark()).toBe(true);
      expect(document.documentElement.classList.contains('dark-theme')).toBe(true);
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
      expect(document.documentElement.style.colorScheme).toBe('dark');
      expect(meta.getAttribute('content')).toBe('#0A0A0B');
    } finally {
      Object.defineProperty(document, 'body', {
        configurable: true,
        get: () => originalBody,
      });
      meta.remove();
    }
  });

  it('mirrors head-applied dark theme to document.body once DOMContentLoaded fires', () => {
    sessionStorage.setItem('sr_theme', 'dark');
    document.documentElement.classList.remove('dark-theme');
    document.documentElement.removeAttribute('data-theme');
    document.body.classList.remove('dark-theme');
    document.body.removeAttribute('data-theme');

    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#FAF9F7');
    document.head.appendChild(meta);

    const savedBody = document.body;
    const savedReadyState = document.readyState;
    Object.defineProperty(document, 'readyState', {
      configurable: true,
      get: () => 'loading',
    });
    Object.defineProperty(document, 'body', {
      configurable: true,
      get: () => null,
    });

    try {
      // Exact behavior of the synchronous <head> script in index.html
      const savedTheme = sessionStorage.getItem('sr_theme');
      const dark = savedTheme === 'dark';
      const root = document.documentElement;
      if (dark) {
        root.classList.add('dark-theme');
        root.setAttribute('data-theme', 'dark');
        root.style.colorScheme = 'dark';
      }
      document.querySelectorAll('meta[name="theme-color"]').forEach((el) => {
        el.setAttribute('content', dark ? '#0A0A0B' : '#FAF9F7');
      });
      document.addEventListener(
        'DOMContentLoaded',
        () => {
          if (document.body && dark) {
            document.body.classList.add('dark-theme');
            document.body.setAttribute('data-theme', 'dark');
          }
        },
        { once: true }
      );

      expect(document.documentElement.classList.contains('dark-theme')).toBe(true);
      expect(meta.getAttribute('content')).toBe('#0A0A0B');

      Object.defineProperty(document, 'body', {
        configurable: true,
        get: () => savedBody,
      });
      document.dispatchEvent(new Event('DOMContentLoaded'));

      expect(document.body.classList.contains('dark-theme')).toBe(true);
      expect(document.body.getAttribute('data-theme')).toBe('dark');
    } finally {
      Object.defineProperty(document, 'body', {
        configurable: true,
        get: () => savedBody,
      });
      Object.defineProperty(document, 'readyState', {
        configurable: true,
        get: () => savedReadyState,
      });
      meta.remove();
    }
  });
});
