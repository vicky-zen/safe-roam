export type UpstreamName =
  | 'identity'
  | 'journey'
  | 'alerting'
  | 'community'
  | 'evidence'
  | 'operations';

export type UpstreamRegistry = Record<UpstreamName, string>;

export const DEFAULT_UPSTREAMS: UpstreamRegistry = {
  identity: process.env.IDENTITY_SERVICE_URL ?? 'http://identity-service.saferoam-core.svc.cluster.local:4001',
  journey: process.env.JOURNEY_SERVICE_URL ?? 'http://journey-service.saferoam-safety.svc.cluster.local:4002',
  alerting: process.env.ALERTING_SERVICE_URL ?? 'http://alerting-service.saferoam-safety.svc.cluster.local:4003',
  community: process.env.COMMUNITY_SERVICE_URL ?? 'http://community-service.saferoam-core.svc.cluster.local:4004',
  evidence: process.env.EVIDENCE_SERVICE_URL ?? 'http://evidence-service.saferoam-core.svc.cluster.local:4005',
  operations: process.env.OPERATIONS_SERVICE_URL ?? 'http://operations-service.saferoam-ops.svc.cluster.local:4006',
};

export const CLIENT_CONFIG = Object.freeze({
  market: { countryCode: 'IN', countryName: 'India', defaultPhonePrefix: '+91', emergencyNumber: '112' },
  journeyDurations: [
    { value: 15, label: '15 minutes' },
    { value: 30, label: '30 minutes' },
    { value: 60, label: '1 hour' },
    { value: 120, label: '2 hours' },
  ],
  transportModes: [
    { value: 'walk', label: 'Walking' },
    { value: 'car', label: 'Car' },
    { value: 'bike', label: 'Bike' },
    { value: 'transit', label: 'Public transport' },
  ],
  snoozeDurations: [
    { value: 15, label: '15 min' },
    { value: 30, label: '30 min' },
    { value: 60, label: '60 min' },
  ],
  zoneCategories: [
    { value: 'harassment', label: 'Harassment' },
    { value: 'assault', label: 'Assault' },
    { value: 'theft', label: 'Theft' },
    { value: 'poor_lighting', label: 'Poor lighting' },
    { value: 'isolated_area', label: 'Isolated area' },
    { value: 'other', label: 'Other' },
  ],
  fakeCallDelays: [
    { value: 5, label: 'In 5 seconds' },
    { value: 10, label: 'In 10 seconds' },
    { value: 30, label: 'In 30 seconds' },
  ],
  fakeCallCallerName: 'Home',
});

export interface ResolvedRoute {
  readonly upstream: UpstreamName;
  readonly target: string;
  readonly forwardPath: string;
}

export function resolveUpstreamRoute(apiPath: string, upstreams: UpstreamRegistry): ResolvedRoute | null {
  if (apiPath.startsWith('/auth') || apiPath.startsWith('/users') || apiPath.startsWith('/contacts')) {
    return { upstream: 'identity', target: upstreams.identity, forwardPath: apiPath };
  }
  if (
    apiPath.startsWith('/sessions') ||
    apiPath.startsWith('/checkins') ||
    apiPath.startsWith('/geocode') ||
    apiPath.startsWith('/routing')
  ) {
    return { upstream: 'journey', target: upstreams.journey, forwardPath: apiPath };
  }
  if (apiPath.startsWith('/alerts') || apiPath.startsWith('/notifications')) {
    return { upstream: 'alerting', target: upstreams.alerting, forwardPath: apiPath };
  }
  if (apiPath.startsWith('/zones')) {
    return { upstream: 'community', target: upstreams.community, forwardPath: apiPath };
  }
  if (apiPath.startsWith('/evidence') || apiPath.startsWith('/crypto')) {
    return { upstream: 'evidence', target: upstreams.evidence, forwardPath: apiPath };
  }
  if (apiPath.startsWith('/admin')) {
    return { upstream: 'operations', target: upstreams.operations, forwardPath: apiPath };
  }
  return null;
}
