/**
 * packages/shared/src/types/contact.ts
 *
 * Trusted contact request/response contracts.
 */

import type { ISODateString, UUID } from './common.js';

export type NotifyChannel = 'fcm' | 'sms' | 'email';

// ── Create ─────────────────────────────────────────────────────

export interface CreateContactRequest {
  readonly contactName:       string;
  readonly contactPhone?:     string;
  readonly contactEmail?:     string;
  readonly notifyVia?:        NotifyChannel[];
  /** Strictly 1–5. 1 = first notified (highest priority). */
  readonly priorityLevel?:    1 | 2 | 3 | 4 | 5;
  readonly activeHoursStart?: string;
  readonly activeHoursEnd?:   string;
}

// ── Update ─────────────────────────────────────────────────────

export interface UpdateContactRequest {
  readonly contactName?:      string;
  readonly contactPhone?:     string;
  readonly contactEmail?:     string;
  readonly notifyVia?:        NotifyChannel[];
  readonly priorityLevel?:    1 | 2 | 3 | 4 | 5;
  readonly activeHoursStart?: string;
  readonly activeHoursEnd?:   string;
}

// ── Response ───────────────────────────────────────────────────

export interface ContactResponse {
  readonly id:               UUID;
  readonly userId:           UUID;
  readonly contactName:      string;
  readonly contactPhone:     string | null;
  readonly contactEmail:     string | null;
  readonly notifyVia:        NotifyChannel[];
  readonly priorityLevel:    number;
  readonly activeHoursStart: string | null;
  readonly activeHoursEnd:   string | null;
  readonly createdAt:        ISODateString;
  readonly updatedAt:        ISODateString;
}

// ── Priority reorder (Contact List drag-to-reorder) ────────────────

export interface ReorderContactsRequest {
  /** Ordered array of contact IDs from highest to lowest priority */
  readonly orderedIds: UUID[];
}

export interface ReorderContactsResponse {
  readonly reordered: number;
}
