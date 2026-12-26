import { Injectable, signal, effect } from '@angular/core';

type ViewTransitionLike = {
  ready?: Promise<void>;
  finished?: Promise<void>;
};

type DocumentWithVT = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

const THEME_REVEAL_DURATION_MS = 400;
const THEME_REVEAL_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

@Injectable({
  providedIn: 'root'
})
export class ThemeService {
  readonly isDark = signal<boolean>(false);

  constructor() {
    // Check session storage or preferences
    const savedTheme = sessionStorage.getItem('sr_theme');
    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const dark = savedTheme === 'dark' || (!savedTheme && systemPrefersDark);

    this.isDark.set(dark);

    // Apply class to html + body in a reactive effect
    effect(() => {
      this.applyDomTheme(this.isDark());
    });
  }

  private applyDomTheme(darkActive: boolean): void {
    const root = document.documentElement;
    if (darkActive) {
      root.classList.add('dark-theme');
      root.setAttribute('data-theme', 'dark');
      root.style.colorScheme = 'dark';
      if (document.body) {
        document.body.classList.add('dark-theme');
        document.body.setAttribute('data-theme', 'dark');
      }
      sessionStorage.setItem('sr_theme', 'dark');
    } else {
      root.classList.remove('dark-theme');
      root.removeAttribute('data-theme');
      root.style.colorScheme = 'light';
      if (document.body) {
        document.body.classList.remove('dark-theme');
        document.body.removeAttribute('data-theme');
      }
      sessionStorage.setItem('sr_theme', 'light');
    }

    const themeColor = darkActive ? '#0A0A0B' : '#FAF9F7';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', themeColor);
    });
  }

  private prefersReducedMotion(): boolean {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private resolveOrigin(event?: MouseEvent): { x: number; y: number } {
    if (event && (event.clientX !== 0 || event.clientY !== 0 || event.detail > 0)) {
      return { x: event.clientX, y: event.clientY };
    }
    const target = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    if (target && typeof target.getBoundingClientRect === 'function') {
      const rect = target.getBoundingClientRect();
      if (rect.width > 0 || rect.height > 0) {
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }
    }
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  }

  toggleTheme(event?: MouseEvent): void {
    const nextDark = !this.isDark();
    const doc = document as DocumentWithVT;

    if (this.prefersReducedMotion() || typeof doc.startViewTransition !== 'function') {
      this.applyDomTheme(nextDark);
      this.isDark.set(nextDark);
      return;
    }

    const origin = this.resolveOrigin(event);
    const maxRadius = Math.hypot(
      Math.max(origin.x, window.innerWidth - origin.x),
      Math.max(origin.y, window.innerHeight - origin.y)
    );
    const root = document.documentElement;
    root.classList.add('sr-theme-vt');

    let transition: ViewTransitionLike | undefined;
    try {
      transition = doc.startViewTransition(() => {
        this.applyDomTheme(nextDark);
        this.isDark.set(nextDark);
      });
    } catch {
      root.classList.remove('sr-theme-vt');
      this.applyDomTheme(nextDark);
      this.isDark.set(nextDark);
      return;
    }

    if (transition?.ready && typeof transition.ready.then === 'function') {
      void transition.ready
        .then(() => {
          if (typeof root.animate === 'function') {
            root.animate(
              {
                clipPath: [
                  `circle(0px at ${origin.x}px ${origin.y}px)`,
                  `circle(${maxRadius}px at ${origin.x}px ${origin.y}px)`,
                ],
              },
              {
                duration: THEME_REVEAL_DURATION_MS,
                easing: THEME_REVEAL_EASING,
                pseudoElement: '::view-transition-new(root)',
              }
            );
          }
        })
        .catch(() => undefined);
    }

    if (transition?.finished && typeof transition.finished.finally === 'function') {
      void transition.finished.finally(() => {
        root.classList.remove('sr-theme-vt');
      });
    } else {
      root.classList.remove('sr-theme-vt');
    }
  }

  setTheme(dark: boolean): void {
    this.isDark.set(dark);
  }
}
