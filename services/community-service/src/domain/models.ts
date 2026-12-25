export type ZoneVerificationStatus = 'pending' | 'verified' | 'rejected';

export interface PublicZoneProjection {
  id: string;
  lat: string;
  lng: string;
  radiusMeters: number;
  title: string | null;
  description: string | null;
  category: string;
  voteCount: number;
  verificationStatus: ZoneVerificationStatus;
  createdAt: string;
}

export interface ListZonesOptions {
  readonly limit?: number;
  readonly cursor?: string | null;
  readonly status?: ZoneVerificationStatus;
  readonly reporterUserId?: string;
}

export interface CommunityRepository {
  listZones(options?: ListZonesOptions): Promise<PublicZoneProjection[]>;
  countZones(options?: { readonly status?: ZoneVerificationStatus; readonly reporterUserId?: string }): Promise<number>;
  findZoneById(zoneId: string): Promise<PublicZoneProjection | null>;
  createZone(zone: PublicZoneProjection, reporterUserId: string): Promise<PublicZoneProjection>;
  setZoneVerificationStatus(zoneId: string, status: ZoneVerificationStatus): Promise<PublicZoneProjection | null>;
  deleteZone(zoneId: string): Promise<boolean>;
  recordVote(zoneId: string, voterUserId: string): Promise<{ zone: PublicZoneProjection; alreadyVoted: boolean } | null>;
}

export const ALLOWED_ZONE_CATEGORIES = new Set([
  'harassment',
  'assault',
  'theft',
  'poor_lighting',
  'isolated_area',
  'other',
]);

export const VERIFICATION_VOTE_THRESHOLD = 3;
