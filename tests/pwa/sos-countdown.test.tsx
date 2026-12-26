// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SosCountdown, SOS_COUNTDOWN_SECONDS } from '../../apps/web-client/src/components/SosCountdown';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-26T10:00:00.000Z'));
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
});

function findButton(label: string): HTMLButtonElement | undefined {
  return [...container.querySelectorAll('button')].find((b) =>
    b.textContent?.includes(label)
  );
}

describe('SosCountdown (deadline-based 3-second protected path)', () => {
  it('starts a 3-second deadline countdown and uses emergencyRing token plus icon and text', () => {
    const onSend = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} />);
    });

    const trigger = findButton('Send SOS');
    expect(trigger).toBeDefined();
    expect(trigger!.className).toContain('border-sr-emergency-ring');
    expect(trigger!.querySelector('img')).not.toBeNull();

    act(() => {
      trigger!.click();
    });

    expect(onSend).not.toHaveBeenCalled();
    expect(container.textContent).toContain(`Sending SOS in ${SOS_COUNTDOWN_SECONDS}s`);

    act(() => {
      vi.advanceTimersByTime(2200);
    });
    expect(onSend).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Sending SOS in 1s');
  });

  it('sends SOS immediately when "Send SOS now" is tapped without waiting or double-firing', () => {
    const onSend = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} />);
    });

    act(() => {
      findButton('Send SOS')!.click();
    });
    expect(onSend).not.toHaveBeenCalled();

    const sendNowBtn = findButton('Send SOS now');
    expect(sendNowBtn).toBeDefined();
    expect(sendNowBtn!.className).toContain('border-sr-emergency-ring');
    expect(sendNowBtn!.querySelector('svg')).not.toBeNull();

    act(() => {
      sendNowBtn!.click();
    });

    expect(onSend).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('cancels the countdown cleanly and never calls onSend', () => {
    const onSend = vi.fn();
    const onCancel = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} onCancel={onCancel} />);
    });

    act(() => {
      findButton('Send SOS')!.click();
    });
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    const cancelBtn = findButton('Cancel');
    expect(cancelBtn).toBeDefined();
    act(() => {
      cancelBtn!.click();
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSend).not.toHaveBeenCalled();
    expect(findButton('Send SOS')).toBeDefined();

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onSend).not.toHaveBeenCalled();
  });

  it('fires onSend immediately on visibilitychange wake-up when a throttled timer missed the deadline', () => {
    const onSend = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} />);
    });

    act(() => {
      findButton('Send SOS')!.click();
    });
    expect(onSend).not.toHaveBeenCalled();

    // Simulate OS throttling: wall clock jumps +4.5 s WITHOUT firing setInterval ticks
    vi.setSystemTime(new Date('2026-12-26T10:00:04.500Z'));
    expect(onSend).not.toHaveBeenCalled();

    // Tab wakes up — deadline already passed, so SOS must dispatch immediately
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(onSend).toHaveBeenCalledTimes(1);

    // Subsequent focus/timer events must NOT double-fire
    act(() => {
      window.dispatchEvent(new Event('focus'));
      vi.advanceTimersByTime(10_000);
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('fires onSend exactly once when the 3-second countdown completes naturally', () => {
    const onSend = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} />);
    });

    act(() => {
      findButton('Send SOS')!.click();
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(onSend).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('preserves offline queuing path on both countdown finish and instant "Send SOS now"', () => {
    const queued: string[] = [];
    const queueOfflineSos = vi.fn(() => {
      queued.push('queued-offline-sos');
    });

    act(() => {
      root.render(<SosCountdown onSend={queueOfflineSos} isOffline emergencyNumber="112" />);
    });

    expect(container.textContent).toContain('Offline — saves SOS locally');

    act(() => {
      findButton('Send SOS')!.click();
    });
    expect(container.textContent).toContain('You are offline — this SOS will be saved locally');
    const telLink = container.querySelector('a[href="tel:112"]');
    expect(telLink).not.toBeNull();
    expect(telLink!.className).toContain('border-sr-emergency-ring');
    expect(telLink!.querySelector('svg')).not.toBeNull();

    act(() => {
      findButton('Send SOS now')!.click();
    });
    expect(queueOfflineSos).toHaveBeenCalledTimes(1);
    expect(queued).toHaveLength(1);

    act(() => {
      findButton('Send SOS')!.click();
    });
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(queueOfflineSos).toHaveBeenCalledTimes(2);
    expect(queued).toHaveLength(2);
  });

  it('prevents duplicate sends on rapid double-clicks and clears timer on unmount', () => {
    const onSend = vi.fn();
    act(() => {
      root.render(<SosCountdown onSend={onSend} />);
    });

    act(() => {
      findButton('Send SOS')!.click();
    });
    const sendNowBtn = findButton('Send SOS now')!;
    act(() => {
      sendNowBtn.click();
      sendNowBtn.click();
    });
    expect(onSend).toHaveBeenCalledTimes(1);

    act(() => {
      findButton('Send SOS')!.click();
    });
    act(() => {
      root.unmount();
    });
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
