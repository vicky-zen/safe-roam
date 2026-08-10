/**
 * packages/shared/src/types/zone.ts
 */

import type { ISODateString, UUID } from './common.js';

export type ZoneCategory           = 'theft' | 'assault' | 'harassment' | 'poor_lighting' | 'isolated_area' | 'other';
export type ZoneVerificationStatus = 'pending' | 'verified' | 'rejected';

export interface CreateZoneRequest {
  readonly lat:           number;
  readonly lng:           number;
  readonly radiusMeters?: number;
  readonly title?:        string;
  readonly description?:  string;
  readonly category?:     ZoneCategory;
  readonly isAnonymous?:  boolean;
  readonly incidentTime?: string;  // ISO datetime string
  readonly photoUrl?:     string;  // pre-uploaded Firebase URL
}

export interface ZoneListQuery {
  readonly page?:  string;
  readonly limit?: string;
  readonly [key: string]: string | string[] | undefined;
}

export interface ZoneNearbyQuery {
  readonly lat:     string;
  readonly lng:     string;
  readonly radius?: string;  // metres, default 500
  readonly [key: string]: string | string[] | undefined;
}

export interface ZoneResponse {
  readonly id:                 UUID;
  readonly lat:                string;
  readonly lng:                string;
  readonly radiusMeters:       number;
  readonly title:              string | null;
  readonly description:        string | null;
  readonly category:           ZoneCategory;
  readonly voteCount:          number;
  readonly negativeVoteCount:  number;
  readonly verificationStatus: ZoneVerificationStatus;
  readonly isAnonymous:        boolean;
  readonly incidentTime:       ISODateString | null;
  readonly photoUrl:           string | null;
  readonly flagCount:          number;
  readonly createdAt:          ISODateString;
}

// ── Vote ─────────────────────────────────────────────────────

export interface VoteZoneRequest {
  readonly type: 'upvote' | 'downvote';
}

export interface VoteZoneResponse {
  readonly zoneId:           UUID;
  readonly voteCount:        number;
  readonly negativeVoteCount: number;
  readonly userVote:         'upvote' | 'downvote';
}

// ── Flag ─────────────────────────────────────────────────────

export interface FlagZoneRequest {
  readonly reason: 'false_info' | 'inappropriate' | 'spam' | 'duplicate' | 'other';
  readonly note?:  string;
}

export interface FlagZoneResponse {
  readonly flagged:    boolean;
  readonly flaggedAt:  ISODateString;
}

// ── Zone ID + nested params ──────────────────────────────────

export interface ZoneIdParams {
  readonly id: UUID;
  readonly [key: string]: string;
}
