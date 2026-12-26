import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __resetHistoryStackForTests,
  commitViewHistory,
  getActiveOverlayCount,
  isBackGuarded,
  registerBackGuard,
  sanitizeStaleHistoryState,
  subscribeViewPop,
} from '../../apps/web-client/src/lib/historyStack';
import { Sheet } from '../../apps/web-client/src/components/ui/Sheet';
import { ActionSheet } from '../../apps/web-client/src/components/ui/ActionSheet';
import { SegmentedControl } from '../../apps/web-client/src/components/ui/SegmentedControl';
import { Skeleton } from '../../apps/web-client/src/components/ui/Skeleton';
import { FeatureLoader } from '../../apps/web-client/src/components/ui/FeatureLoader';
import { SosCountdown } from '../../apps/web-client/src/components/SosCountdown';
import { ResourceState, StatusTag } from '../../apps/web-client/src/lib/ui';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function firePopState(state: unknown) {
  window.history.replaceState(state, '', window.location.href);
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
}

describe('Group 2 HIG — History API back navigation', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    __resetHistoryStackForTests();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    window.history.replaceState({ srView: 'home' }, '', '/');
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    __resetHistoryStackForTests();
    vi.restoreAllMocks();
  });

  it('closes ActionSheet first, then Sheet, then returns sub-view to home without trapping', () => {
    const viewChanges: string[] = [];
    const unsubscribe = subscribeViewPop((state) => {
      viewChanges.push(String(state?.srView ?? 'home'));
    });

    const onCloseSheet = vi.fn();
    const onCancelAction = vi.fn();

    commitViewHistory('contacts', 'home', '/?view=contacts');
    expect(window.history.state?.srView).toBe('contacts');

    act(() => {
      root.render(
        <Sheet open onClose={onCloseSheet} title="Safety Workspace">
          <p>Sheet content</p>
          <ActionSheet
            open
            title="Remove contact?"
            message="Confirm removal"
            confirmLabel="Remove"
            onConfirm={vi.fn()}
            onCancel={onCancelAction}
          />
        </Sheet>
      );
    });

    expect(getActiveOverlayCount()).toBe(2);

    const actionOverlayId = window.history.state?.srOverlay?.id;
    expect(actionOverlayId).toContain('action-sheet');

    // Back #1: pops ActionSheet only
    act(() => {
      firePopState({ srView: 'contacts', srOverlay: { id: 'sr-sheet-1', kind: 'sheet' } });
    });
    expect(onCancelAction).toHaveBeenCalledTimes(1);
    expect(onCloseSheet).not.toHaveBeenCalled();
    expect(viewChanges).toHaveLength(0);

    // Re-render with ActionSheet closed, Sheet still open
    act(() => {
      root.render(
        <Sheet open onClose={onCloseSheet} title="Safety Workspace">
          <p>Sheet content</p>
        </Sheet>
      );
    });
    expect(getActiveOverlayCount()).toBe(1);

    // Back #2: pops Sheet only
    act(() => {
      firePopState({ srView: 'contacts' });
    });
    expect(onCloseSheet).toHaveBeenCalledTimes(1);
    expect(viewChanges).toHaveLength(0);

    // Re-render with Sheet closed
    act(() => {
      root.render(<div />);
    });
    expect(getActiveOverlayCount()).toBe(0);

    // Back #3: returns sub-view to Home
    act(() => {
      firePopState({ srView: 'home' });
    });
    expect(viewChanges).toEqual(['home']);
    expect(getActiveOverlayCount()).toBe(0);
    unsubscribe();
  });

  it('strips stale srOverlay state on reload or deep link so a dead sheet never reopens', () => {
    window.history.replaceState(
      { srView: 'contacts', srOverlay: { id: 'dead-sheet-99', kind: 'sheet' }, extra: 'keep' },
      '',
      '/?view=contacts'
    );

    const cleaned = sanitizeStaleHistoryState();
    expect(cleaned.srOverlay).toBeUndefined();
    expect(cleaned.srView).toBe('contacts');
    expect(cleaned.extra).toBe('keep');
    expect(window.history.state?.srOverlay).toBeUndefined();
    expect(getActiveOverlayCount()).toBe(0);
  });

  it('pops matching history entry once on programmatic close without double-calling onClose', () => {
    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {
      window.dispatchEvent(new PopStateEvent('popstate', { state: { srView: 'home' } }));
    });
    const onClose = vi.fn();

    act(() => {
      root.render(
        <Sheet open onClose={onClose} title="Quick Sheet">
          <p>Body</p>
        </Sheet>
      );
    });
    expect(getActiveOverlayCount()).toBe(1);

    act(() => {
      root.render(
        <Sheet open={false} onClose={onClose} title="Quick Sheet">
          <p>Body</p>
        </Sheet>
      );
    });

    expect(backSpy).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    expect(getActiveOverlayCount()).toBe(0);
  });

  it('replaces top overlay entry when navigating from a menu Sheet instead of calling history.back()', () => {
    const backSpy = vi.spyOn(window.history, 'back');
    const onClose = vi.fn();

    act(() => {
      root.render(
        <Sheet open onClose={onClose} title="Menu">
          <button type="button">Settings</button>
        </Sheet>
      );
    });
    expect(window.history.state?.srOverlay?.kind).toBe('sheet');

    commitViewHistory('settings', 'home', '/?view=settings');
    expect(backSpy).not.toHaveBeenCalled();
    expect(window.history.state?.srOverlay).toBeUndefined();
    expect(window.history.state?.srView).toBe('settings');
    expect(getActiveOverlayCount()).toBe(0);
  });

  it('has no gesture handlers on or near emergency actions in AuthenticatedApp', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web-client/src/app/AuthenticatedApp.tsx'),
      'utf8'
    );
    expect(source).not.toMatch(/onPointerDown|onPointerMove|onTouchStart|onTouchMove/);
    expect(source).toContain('Send SOS now');
    expect(source).toContain('Cancel SOS');
    expect(source).toContain('Call {config.market.emergencyNumber}');
  });

  it('never silently cancels or sends an active SOS countdown on Back and releases the guard after cancel', () => {
    const onSend = vi.fn();
    const onCancel = vi.fn();
    const viewChanges: string[] = [];
    const unsubscribe = subscribeViewPop((state) => {
      viewChanges.push(String(state?.srView ?? 'home'));
    });

    act(() => {
      root.render(<SosCountdown onSend={onSend} onCancel={onCancel} countdownSeconds={3} />);
    });

    expect(isBackGuarded()).toBe(false);

    // Start the 3-second SOS countdown
    const sosBtn = container.querySelector('button') as HTMLButtonElement;
    act(() => {
      sosBtn.click();
    });

    expect(isBackGuarded()).toBe(true);
    expect(container.textContent).toContain('Sending SOS in');

    // Back while countdown is active: must NOT cancel, send, or switch view
    act(() => {
      firePopState({ srView: 'other' });
    });
    expect(onSend).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
    expect(viewChanges).toHaveLength(0);
    expect(container.textContent).toContain('Sending SOS in');

    // Explicit Cancel releases the Back guard so user is never trapped
    const cancelBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Cancel')
    );
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn?.click();
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
    expect(isBackGuarded()).toBe(false);
    unsubscribe();
  });

  it('blocks Back navigation while an in-flight SOS guard is active and resumes once settled', () => {
    const viewChanges: string[] = [];
    const unsubscribe = subscribeViewPop((state) => {
      viewChanges.push(String(state?.srView ?? 'home'));
    });
    let sending = true;
    const release = registerBackGuard('sos-sending', () => sending);

    act(() => {
      firePopState({ srView: 'home' });
    });
    expect(viewChanges).toHaveLength(0);

    sending = false;
    release();
    act(() => {
      firePopState({ srView: 'home' });
    });
    expect(viewChanges).toEqual(['home']);
    unsubscribe();
  });
});

describe('Group 2 HIG — 200% text scaling & multilingual wrapping', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('wraps Tamil and Hindi labels in SegmentedControl and StatusTag without truncate or whitespace-nowrap', () => {
    act(() => {
      root.render(
        <div lang="ta">
          <SegmentedControl
            ariaLabel="வழிசெலுத்தல்"
            value="home"
            onChange={vi.fn()}
            options={[
              { value: 'home', label: 'பாதுகாப்பான பயணம்' },
              { value: 'alerts', label: 'सुरक्षा अलर्ट केंद्र' },
            ]}
          />
          <StatusTag tone="amber" label="நேரடி இருப்பிடம் பகிரப்படவில்லை" />
        </div>
      );
    });

    expect(container.querySelectorAll('.truncate')).toHaveLength(0);
    expect(container.querySelectorAll('.whitespace-nowrap')).toHaveLength(0);
    expect(container.textContent).toContain('பாதுகாப்பான பயணம்');
    expect(container.textContent).toContain('सुरक्षा अलर्ट केंद्र');
    expect(container.textContent).toContain('நேரடி இருப்பிடம் பகிரப்படவில்லை');
  });

  it('keeps zero truncate or line-clamp classes across apps/web-client/src', () => {
    const srcDir = path.resolve(process.cwd(), 'apps/web-client/src');
    const offenders: string[] = [];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const text = fs.readFileSync(full, 'utf8');
          if (/\b(truncate|line-clamp-\d+)\b/.test(text)) {
            offenders.push(path.relative(process.cwd(), full));
          }
        }
      }
    }
    walk(srcDir);
    expect(offenders).toEqual([]);
  });

  it('uses overflow-wrap:anywhere on unbroken emails, key IDs, coordinates, SHA-256 hashes, and bottom tabs', () => {
    const filesToCheck = [
      'apps/web-client/src/app/AuthenticatedApp.tsx',
      'apps/web-client/src/components/QuantumCipherBadge.tsx',
      'apps/web-client/src/features/tracking/PublicTrackingView.tsx',
      'apps/web-client/src/features/contacts/ContactsView.tsx',
      'apps/web-client/src/features/settings/SettingsView.tsx',
      'apps/web-client/src/features/settings/AccountPrivacySection.tsx',
      'apps/web-client/src/features/vault/ToolsView.tsx',
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(content, rel).toContain('[overflow-wrap:anywhere]');
    }
    const shell = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web-client/src/app/AuthenticatedApp.tsx'),
      'utf8'
    );
    expect(shell).toContain('items-stretch');
    expect(shell).toContain('pb-28');
  });
});

describe('Group 2 HIG — Accessible skeletons and reduced motion', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders screen-reader loading label and skeleton blocks for ResourceState loading and FeatureLoader', () => {
    act(() => {
      root.render(
        <div>
          <ResourceState kind="loading" title="Loading contacts" detail="Retrieving trusted circle." />
          <FeatureLoader label="Loading journeys…" />
          <Skeleton label="Loading cards" variant="cards" rows={2} />
        </div>
      );
    });

    const statuses = container.querySelectorAll('[role="status"]');
    expect(statuses.length).toBeGreaterThanOrEqual(3);
    expect(container.textContent).toContain('Loading contacts');
    expect(container.textContent).toContain('Loading journeys…');
    expect(container.textContent).toContain('Loading cards');
    expect(container.querySelectorAll('.sr-skeleton').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.animate-spin')).toHaveLength(0);
  });

  it('never renders a skeleton for error or offline states', () => {
    act(() => {
      root.render(
        <div>
          <ResourceState kind="error" title="Request failed" detail="Could not reach server." onRetry={vi.fn()} />
          <ResourceState kind="offline" title="You are offline" detail="Reconnect to sync." onRetry={vi.fn()} />
        </div>
      );
    });

    expect(container.querySelectorAll('.sr-skeleton')).toHaveLength(0);
    expect(container.querySelectorAll('[role="alert"]')).toHaveLength(2);
    expect(container.textContent).toContain('Request failed');
    expect(container.textContent).toContain('You are offline');
  });

  it('animates .sr-skeleton with opacity only and stops under prefers-reduced-motion', () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), 'apps/web-client/src/tailwind.css'),
      'utf8'
    );
    const keyframeMatch = css.match(/@keyframes\s+sr-skeleton-pulse\s*\{([\s\S]*?)\n\}/);
    expect(keyframeMatch).not.toBeNull();
    expect(keyframeMatch![1]).toContain('opacity:');
    expect(keyframeMatch![1]).not.toMatch(/background-position|width|height|left|top|filter|box-shadow/);

    const reducedMatch = css.match(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{([\s\S]*?)\n\}/);
    expect(reducedMatch).not.toBeNull();
    expect(reducedMatch![1]).toMatch(/\.sr-skeleton[\s\S]*animation:\s*none\s*!important/);
  });
});
