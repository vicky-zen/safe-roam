import { describe, expect, it } from 'vitest';
import { formatSosDeliveryMessage } from '../../apps/web-client/src/lib/sos-delivery';

describe('formatSosDeliveryMessage', () => {
  it('formats delivered state honestly and keeps Call 112 visible', () => {
    const res = formatSosDeliveryMessage('delivered', '112');
    expect(res.isError).toBe(false);
    expect(res.isTerminal).toBe(true);
    expect(res.text).toContain('Delivered to trusted contact(s).');
    expect(res.text).toContain('Call 112');
  });

  it('does NOT claim delivered when provider only accepted (sent)', () => {
    const res = formatSosDeliveryMessage('sent', '112');
    expect(res.isError).toBe(false);
    expect(res.isTerminal).toBe(false);
    expect(res.text).toContain('Sent to provider — waiting for delivery confirmation.');
    expect(res.text).not.toMatch(/delivered to trusted/i);
    expect(res.text).toContain('Call 112');
  });

  it('formats no_contacts clearly with Call 112', () => {
    const res = formatSosDeliveryMessage('no_contacts', '112');
    expect(res.isError).toBe(true);
    expect(res.isTerminal).toBe(true);
    expect(res.text).toContain('No trusted contacts configured — nobody was notified.');
    expect(res.text).toContain('Call 112');
  });

  it('formats failed state as Not sent. Call 112.', () => {
    const res = formatSosDeliveryMessage('failed', '112');
    expect(res.isError).toBe(true);
    expect(res.isTerminal).toBe(true);
    expect(res.text).toContain('Not sent. Call 112.');
  });

  it('formats queued / not_dispatched / retrying / unknown as Saved to retry. Not sent yet. Call 112.', () => {
    for (const status of ['queued', 'retrying', 'not_dispatched', undefined]) {
      const res = formatSosDeliveryMessage(status, '112');
      expect(res.isError).toBe(true);
      expect(res.isTerminal).toBe(false);
      expect(res.text).toContain('Saved to retry. Not sent yet. Call 112.');
    }
  });

  it('produces identical output regardless of duress state (no duress parameters or wording)', () => {
    const statuses = ['delivered', 'sent', 'no_contacts', 'failed', 'not_dispatched'];
    for (const s of statuses) {
      const res = formatSosDeliveryMessage(s, '112');
      expect(res.text.toLowerCase()).not.toContain('duress');
      expect(res.text.toLowerCase()).not.toContain('covert');
    }
  });
});
