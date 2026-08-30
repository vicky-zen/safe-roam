import { describe, expect, it } from 'vitest';
import { initialEscalationWindowMinutes } from './escalation-policy.js';

describe('escalation windows', () => {
  it('uses five minutes for known stops', () => {
    expect(initialEscalationWindowMinutes(90, true)).toBe(5);
  });

  it('uses three minutes below score 50', () => {
    expect(initialEscalationWindowMinutes(49, false)).toBe(3);
  });

  it('uses the normal four-minute priority-one window', () => {
    expect(initialEscalationWindowMinutes(50, false)).toBe(4);
    expect(initialEscalationWindowMinutes(70, false)).toBe(4);
  });

  it('uses three-minute windows above score 70', () => {
    expect(initialEscalationWindowMinutes(71, false)).toBe(3);
  });
});
