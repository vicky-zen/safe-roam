import crypto from 'node:crypto';

export interface EncryptedEnvelope {
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface TravelSession {
  sessionId: string;
  userId: string;
  status: 'active' | 'completed';
  clientPlatform: 'android' | 'ios_pwa' | 'web';
  startedAt: string;
  expectedEndAt: string | null;
  destAddress: string | null;
  snoozedUntil: number | null;
  encryptedLastLocation: EncryptedEnvelope | null;
  lastPingAt: string | null;
  pingCount: number;
  shareTokenHash: string;
  hasAlert: boolean;
}

export interface Checkin {
  id: string;
  userId: string;
  deadline: string;
  message: string | null;
  contactIds: string[];
  status: 'pending' | 'confirmed' | 'cancelled' | 'missed';
  createdAt: string;
}

export interface JourneyRepository {
  createSession(session: TravelSession): Promise<TravelSession>;
  findSessionById(sessionId: string): Promise<TravelSession | null>;
  findActiveSessionByUser(userId: string): Promise<TravelSession | null>;
  findActiveSessionByShareTokenHash(tokenHash: string): Promise<TravelSession | null>;
  listAllActiveSessions(): Promise<TravelSession[]>;
  listCompletedSessionsByUser(userId: string): Promise<TravelSession[]>;
  updateSession(session: TravelSession): Promise<void>;
  hasProcessedPingKey(idempotencyKey: string): Promise<boolean>;
  recordPingKey(idempotencyKey: string, sessionId: string): Promise<void>;
  listCheckinsByUser(userId: string): Promise<Checkin[]>;
  createCheckin(checkin: Checkin): Promise<Checkin>;
  updateCheckinStatus(
    userId: string,
    checkinId: string,
    status: 'confirmed' | 'cancelled' | 'missed'
  ): Promise<Checkin | null>;
}

export class CoordinateCipher {
  constructor(
    private readonly key: Buffer,
    private readonly keyId = process.env.DATA_ENCRYPTION_KEY_ID ?? 'v1'
  ) {}

  public encrypt(lat: number, lng: number): EncryptedEnvelope {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const plaintext = Buffer.from(JSON.stringify({ lat, lng }), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return {
      keyId: this.keyId,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  }

  public decrypt(env: EncryptedEnvelope): { lat: number; lng: number } {
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(env.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(env.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(plain.toString('utf8')) as { lat: number; lng: number };
  }
}

export function hashShareToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}
