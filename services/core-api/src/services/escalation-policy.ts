export function initialEscalationWindowMinutes(severityScore: number, atKnownStop: boolean): number {
  if (atKnownStop) return 5;
  if (severityScore < 50 || severityScore > 70) return 3;
  return 4;
}
