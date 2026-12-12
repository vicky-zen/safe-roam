import crypto from 'node:crypto';

export type AlertStatus = 'active' | 'acknowledged' | 'manual_handoff_requested' | 'resolved';

export interface AlertRecord {
  id: string;
  idempotencyKey: string;
  userId: string;
  userName: string;
  sessionId: string | null;
  alertType: string;
  severity: string;
  status: AlertStatus;
  escalationLevel: number;
  lastLat: string | null;
  lastLng: string | null;
  responseTokenHash: string;
  isRead: boolean;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AlertRepository {
  findByIdempotencyKey(key: string): Promise<AlertRecord | null>;
  findById(id: string): Promise<AlertRecord | null>;
  findByResponseTokenHash(tokenHash: string): Promise<AlertRecord | null>;
  listByUser(userId: string): Promise<AlertRecord[]>;
  create(alert: AlertRecord): Promise<AlertRecord>;
  update(alert: AlertRecord): Promise<void>;
  deleteByIdForUser(userId: string, alertId: string): Promise<boolean>;
}

export function hashResponseToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}
