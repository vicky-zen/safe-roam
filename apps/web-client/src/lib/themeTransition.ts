export interface RevealOrigin {
  x: number;
  y: number;
}

type ViewTransitionLike = {
  ready?: Promise<void>;
  finished?: Promise<void>;
};

type DocumentWithVT = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

export const THEME_REVEAL_DURATION_MS = 400;
export const THEME_REVEAL_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getRevealOrigin(
  event?: { clientX?: number; clientY?: number; detail?: number } | null,
  fallbackElement?: HTMLElement | null
): RevealOrigin {
  const width = typeof window !== 'undefined' ? window.innerWidth : 0;
  const height = typeof window !== 'undefined' ? window.innerHeight : 0;

  // Pointer click with real coordinates (detail > 0 or non-zero client coords)
  if (
    event &&
    typeof event.clientX === 'number' &&
    typeof event.clientY === 'number' &&
    (event.clientX !== 0 || event.clientY !== 0 || (event.detail ?? 0) > 0)
  ) {
    return { x: event.clientX, y: event.clientY };
  }

  // Keyboard activation fallback: center of the toggle control
  if (fallbackElement && typeof fallbackElement.getBoundingClientRect === 'function') {
    const rect = fallbackElement.getBoundingClientRect();
    if (rect.width > 0 || rect.height > 0) {
      return {
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      };
    }
  }

  return { x: width / 2, y: height / 2 };
}

export function computeMaxRevealRadius(origin: RevealOrigin): number {
  const width = typeof window !== 'undefined' ? window.innerWidth : 0;
  const height = typeof window !== 'undefined' ? window.innerHeight : 0;
  const dx = Math.max(origin.x, width - origin.x);
  const dy = Math.max(origin.y, height - origin.y);
  return Math.hypot(dx, dy);
}

/**
 * Runs a circular View Transition theme reveal expanding from the tap point (or button center).
 * Falls back synchronously when View Transitions API is unsupported or reduced motion is preferred.
 */
export function runThemeViewTransition(
  applyUpdate: () => void,
  origin: RevealOrigin
): boolean {
  if (typeof document === 'undefined') {
    applyUpdate();
    return false;
  }

  const doc = document as DocumentWithVT;
  if (prefersReducedMotion() || typeof doc.startViewTransition !== 'function') {
    applyUpdate();
    return false;
  }

  const root = document.documentElement;
  root.classList.add('sr-theme-vt');
  const maxRadius = computeMaxRevealRadius(origin);

  let transition: ViewTransitionLike | undefined;
  try {
    transition = doc.startViewTransition(() => {
      applyUpdate();
    });
  } catch {
    root.classList.remove('sr-theme-vt');
    applyUpdate();
    return false;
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

  return true;
}
