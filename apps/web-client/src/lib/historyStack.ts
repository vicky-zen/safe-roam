import { useEffect, useRef } from 'react';

export type OverlayKind = 'sheet' | 'action-sheet';

interface OverlayEntry {
  id: string;
  kind: OverlayKind;
  onClose: () => void;
}

interface SrHistoryState {
  srOverlay?: { id: string; kind: OverlayKind };
  srView?: string;
  [key: string]: unknown;
}

let overlaySeq = 0;
let suppressNextPop = 0;
let listenerAttached = false;
const overlayStack: OverlayEntry[] = [];
const viewPopListeners = new Set<(state: SrHistoryState | null) => void>();
const backGuards = new Map<string, () => boolean>();

function findLastOverlayIndex(kind: OverlayKind): number {
  for (let i = overlayStack.length - 1; i >= 0; i -= 1) {
    if (overlayStack[i]!.kind === kind) return i;
  }
  return -1;
}

function readHistoryState(): SrHistoryState {
  if (typeof window === 'undefined') return {};
  const state = window.history.state;
  return state && typeof state === 'object' ? { ...(state as SrHistoryState) } : {};
}

function handleGlobalPopState() {
  if (suppressNextPop > 0) {
    suppressNextPop -= 1;
    return;
  }

  const state = readHistoryState();
  const stateOverlayId = state.srOverlay?.id;

  // Strict priority + LIFO: ActionSheet always closes before Sheet, which closes before sub-views.
  if (overlayStack.length > 0) {
    const actionIdx = findLastOverlayIndex('action-sheet');
    const targetIdx = actionIdx >= 0 ? actionIdx : overlayStack.length - 1;
    const top = overlayStack[targetIdx]!;
    if (stateOverlayId !== top.id) {
      overlayStack.splice(targetIdx, 1);
      top.onClose();
      return;
    }
  }

  // Never let Back silently cancel or send an active SOS countdown or in-flight SOS.
  if (isBackGuarded()) {
    const fallbackState = readHistoryState();
    window.history.pushState(fallbackState, '', window.location.href);
    return;
  }

  for (const listener of viewPopListeners) {
    listener(state);
  }
}

export function registerBackGuard(id: string, shouldBlock: () => boolean): () => void {
  backGuards.set(id, shouldBlock);
  return () => {
    backGuards.delete(id);
  };
}

export function isBackGuarded(): boolean {
  for (const guard of backGuards.values()) {
    if (guard()) return true;
  }
  return false;
}

function ensurePopListener() {
  if (listenerAttached || typeof window === 'undefined') return;
  window.addEventListener('popstate', handleGlobalPopState);
  listenerAttached = true;
}

/**
 * Strips stale overlay metadata from window.history.state on reload or deep link
 * so a dead Sheet or ActionSheet never reopens or traps Back navigation.
 */
export function sanitizeStaleHistoryState(): SrHistoryState {
  if (typeof window === 'undefined') return {};
  const state = readHistoryState();
  if ('srOverlay' in state && overlayStack.length === 0) {
    delete state.srOverlay;
    window.history.replaceState(state, '', window.location.href);
  }
  return state;
}

export function getActiveOverlayCount(): number {
  return overlayStack.length;
}

/**
 * Replaces the top overlay history entry (if any) when navigating away from a
 * view menu Sheet, avoiding a race between history.back() and history.pushState().
 */
export function commitViewHistory(nextView: string, currentView: string, url?: string) {
  if (typeof window === 'undefined') return;
  const targetUrl = url ?? window.location.href;
  const hadOverlay = overlayStack.length > 0;
  const state = readHistoryState();
  const hadOverlayState = 'srOverlay' in state;

  if (hadOverlay) {
    overlayStack.length = 0;
  }

  const nextState: SrHistoryState = { ...state, srView: nextView };
  delete nextState.srOverlay;

  if (hadOverlay || hadOverlayState) {
    window.history.replaceState(nextState, '', targetUrl);
    return;
  }

  if (nextView === 'home') {
    window.history.replaceState(nextState, '', targetUrl);
  } else if (currentView === 'home' && nextView !== currentView) {
    window.history.pushState(nextState, '', targetUrl);
  } else {
    window.history.replaceState(nextState, '', targetUrl);
  }
}

export function subscribeViewPop(listener: (state: SrHistoryState | null) => void): () => void {
  ensurePopListener();
  viewPopListeners.add(listener);
  return () => {
    viewPopListeners.delete(listener);
  };
}

/**
 * Hooks an overlay (Sheet or ActionSheet) into browser Back navigation.
 * Closing via Back pops the entry naturally; closing via UI pops the matching
 * history entry without double-invoking onClose or trapping the user.
 */
export function useOverlayHistory(open: boolean, kind: OverlayKind, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof window === 'undefined') return undefined;
    ensurePopListener();

    const id = `sr-${kind}-${++overlaySeq}`;
    let closedByPop = false;
    const entry: OverlayEntry = {
      id,
      kind,
      onClose: () => {
        closedByPop = true;
        onCloseRef.current();
      },
    };

    const baseState = readHistoryState();
    if (kind === 'sheet') {
      const firstActionIdx = overlayStack.findIndex((item) => item.kind === 'action-sheet');
      if (firstActionIdx >= 0) {
        // Keep ActionSheet above Sheet even if React ran child effects before parent effects.
        overlayStack.splice(firstActionIdx, 0, entry);
        window.history.pushState(baseState, '', window.location.href);
      } else {
        overlayStack.push(entry);
        window.history.pushState(
          { ...baseState, srOverlay: { id, kind } },
          '',
          window.location.href
        );
      }
    } else {
      overlayStack.push(entry);
      window.history.pushState(
        { ...baseState, srOverlay: { id, kind } },
        '',
        window.location.href
      );
    }

    return () => {
      const idx = overlayStack.findIndex((item) => item.id === id);
      if (idx >= 0) {
        overlayStack.splice(idx, 1);
      }

      if (closedByPop) return;

      const currentState = readHistoryState();
      if (currentState.srOverlay?.id === id) {
        suppressNextPop += 1;
        window.history.back();
      }
    };
  }, [open, kind]);
}

/**
 * Test helper: resets module-level stack state between isolated unit tests.
 */
export function __resetHistoryStackForTests() {
  overlayStack.length = 0;
  suppressNextPop = 0;
  overlaySeq = 0;
  viewPopListeners.clear();
  backGuards.clear();
}
