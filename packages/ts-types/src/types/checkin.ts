/**
 * packages/shared/src/types/checkin.ts
 */

import type { ISODateString, UUID, PaginationQuery } from './common.js';

export type CheckinStatus = 'pending' | 'reminded' | 'confirmed' | 'missed' | 'cancelled';

export interface CheckinListQuery extends PaginationQuery {
  readonly status?: string;
}

export interface CreateCheckinRequest {
  readonly deadline:    ISODateString;
  readonly message?:   string;
  readonly contactIds?: UUID[];
}

export interface CheckinResponse {
  readonly id:          UUID;
  readonly userId:      UUID;
  readonly deadline:    ISODateString;
  readonly message:     string | null;
  readonly contactIds:  UUID[] | null;
  readonly status:      CheckinStatus;
  readonly confirmedAt: ISODateString | null;
  readonly createdAt:   ISODateString;
}

export interface CheckinActionResponse {
  readonly checkinId: UUID;
  readonly status:    CheckinStatus;
}
