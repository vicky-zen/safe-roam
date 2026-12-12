import crypto from 'node:crypto';

export interface EncryptedBlob {
  keyId: string;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface EvidenceRecord {
  id: string;
  userId: string;
  sessionId: string | null;
  type: 'text' | 'photo' | 'audio';
  title: string | null;
  encryptedContent: EncryptedBlob | null;
  objectKey: string | null;
  createdAt: string;
}

export interface UploadGrant {
  uploadToken: string;
  userId: string;
  objectKey: string;
  expiresAt: number;
}

export interface EvidenceRepository {
  listByUser(userId: string): Promise<EvidenceRecord[]>;
  create(record: EvidenceRecord): Promise<EvidenceRecord>;
  deleteForUser(userId: string, evidenceId: string): Promise<boolean>;
  createUploadGrant(grant: UploadGrant): Promise<void>;
  consumeUploadGrant(uploadToken: string, userId: string): Promise<UploadGrant | null>;
}

export class VaultCipher {
  constructor(
    private readonly key: Buffer,
    private readonly keyId = process.env.DATA_ENCRYPTION_KEY_ID ?? 'v1'
  ) {}

  public encrypt(text: string): EncryptedBlob {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return {
      keyId: this.keyId,
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  }

  public decrypt(blob: EncryptedBlob): string {
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(blob.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(blob.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
}
