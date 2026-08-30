/**
 * packages/shared/src/types/evidence.ts
 */

import type { ISODateString, UUID } from './common.js';

export type EvidenceType = 'text' | 'photo' | 'audio' | 'video';

export interface CreateEvidenceRequest {
  readonly type:             EvidenceType;
  readonly sessionId?:       UUID;
  readonly title?:           string;
  readonly content?:         string;
  /** One-time opaque grant returned by POST /api/v1/evidence/upload. */
  readonly uploadToken?:     string;
}

export interface UpdateEvidenceRequest {
  /** Only text entries support content editing */
  readonly title?:   string;
  readonly content?: string;
}

export interface EvidenceListQuery {
  readonly sessionId?: UUID;
  readonly type?:      string;
  readonly [key: string]: string | string[] | undefined;
}

export interface EvidenceResponse {
  readonly id:              UUID;
  readonly type:            EvidenceType;
  readonly sessionId:       UUID | null;
  readonly title:           string | null;
  readonly content:         string | null;  // decrypted only after authenticated retrieval
  readonly fileUrl:         string | null;
  readonly fileSizeBytes:   string | null;
  readonly mimeType:        string | null;
  readonly encryptionKeyId: string | null;
  readonly encryptionIv:    string | null;
  readonly createdAt:       ISODateString;
  readonly updatedAt:       ISODateString;
}

export interface CreateEvidenceResponse {
  readonly id:        UUID;
  readonly type:      EvidenceType;
  readonly sessionId: UUID | null;
  readonly createdAt: ISODateString;
}

// ── Export PDF ───────────────────────────────────────────────

export interface ExportEvidencePdfRequest {
  readonly entryIds:         UUID[];
  readonly includeLocation?: boolean;
  readonly includeJourney?:  boolean;
  readonly orientation?:     'portrait' | 'landscape';
  readonly paperSize?:       'A4' | 'letter';
}

export interface ExportEvidencePdfResponse {
  readonly downloadUrl: string;  // pre-signed URL or data URL
  readonly expiresAt:   ISODateString;
}

// ── Upload ─────────────────────────────────────────────────

export interface EvidenceUploadResponse {
  /** One-time, user-bound grant. It is not an object-storage URL or key. */
  readonly uploadToken:   string;
  readonly expiresAt:     ISODateString;
  readonly fileSizeBytes: number;
  readonly mimeType:      string;
}

// ── Evidence ID param ───────────────────────────────────────

export interface EvidenceIdParams {
  readonly id: UUID;
  readonly [key: string]: string;
}
