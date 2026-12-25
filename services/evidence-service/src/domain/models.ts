import crypto from 'node:crypto';
import { Transform, type TransformCallback } from 'node:stream';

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
  mimeType: string | null;
  fileSizeBytes: number | null;
  sha256Checksum: string | null;
  originalFilename: string | null;
  encryptionKeyId: string | null;
  pqcKeyId?: string | null;
  pqcCipherMode?: string | null;
  pqcVerified?: boolean;
  createdAt: string;
}

export interface UploadGrant {
  uploadToken: string;
  userId: string;
  objectKey: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
  originalFilename: string | null;
  encryptionKeyId: string;
  expiresAt: number;
}

export interface DownloadTokenPayload {
  readonly evidenceId: string;
  readonly userId: string;
  readonly objectKey: string;
  readonly exp: number; // epoch ms
  readonly jti: string;
}

export type DownloadTokenVerificationResult =
  | { readonly status: 'valid'; readonly payload: DownloadTokenPayload }
  | { readonly status: 'expired'; readonly payload: DownloadTokenPayload }
  | { readonly status: 'invalid' };

export interface ListEvidenceOptions {
  readonly limit?: number;
  readonly cursor?: string | null;
}

export interface EvidenceRepository {
  listByUser(userId: string, options?: ListEvidenceOptions): Promise<EvidenceRecord[]>;
  countByUser(userId: string): Promise<number>;
  findById(evidenceId: string): Promise<EvidenceRecord | null>;
  findByIdForUser(userId: string, evidenceId: string): Promise<EvidenceRecord | null>;
  create(record: EvidenceRecord): Promise<EvidenceRecord>;
  deleteForUser(userId: string, evidenceId: string): Promise<EvidenceRecord | null>;
  createUploadGrant(grant: UploadGrant): Promise<void>;
  consumeUploadGrant(uploadToken: string, userId: string, nowMs?: number): Promise<UploadGrant | null>;
  deleteExpiredUploadGrants(nowMs: number, limit?: number): Promise<UploadGrant[]>;
}

const STREAM_MAGIC = Buffer.from('SRENC1', 'ascii');
const STREAM_CHUNK_BYTES = 64 * 1024; // 64 KiB authenticated chunks
const GCM_IV_BYTES = 12;
const GCM_TAG_BYTES = 16;
const DEK_BYTES = 32;
const NONCE_PREFIX_BYTES = 8;

function makeChunkIv(noncePrefix: Buffer, chunkIndex: number): Buffer {
  const iv = Buffer.allocUnsafe(GCM_IV_BYTES);
  noncePrefix.copy(iv, 0, 0, NONCE_PREFIX_BYTES);
  iv.writeUInt32BE(chunkIndex, NONCE_PREFIX_BYTES);
  return iv;
}

function makeChunkAad(aadContext: string, chunkIndex: number, isFinal: boolean): Buffer {
  return Buffer.from(`saferoam:chunk:${aadContext}:${chunkIndex}:${isFinal ? 1 : 0}`, 'utf8');
}

export class VaultCipher {
  private readonly downloadTokenMacKey: Buffer;

  constructor(
    private readonly key: Buffer,
    private readonly keyId = process.env.DATA_ENCRYPTION_KEY_ID ?? 'v1'
  ) {
    if (!Buffer.isBuffer(key) || key.length !== 32) {
      throw new Error(`VaultCipher requires a 32-byte AES-256 key (received ${key?.length ?? 0} bytes).`);
    }
    this.downloadTokenMacKey = crypto
      .createHmac('sha256', this.key)
      .update('saferoam:evidence-download-token:v1')
      .digest();
  }

  public getKeyId(): string {
    return this.keyId;
  }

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

  /**
   * Creates a constant-memory streaming AES-256-GCM envelope encryptor.
   * Each object uses a freshly generated 256-bit DEK wrapped by the KEK (`this.key`)
   * with AAD bound to `aadContext`, and encrypts plaintext in authenticated 64 KiB chunks.
   */
  public createEncryptStream(aadContext: string): Transform {
    const dek = crypto.randomBytes(DEK_BYTES);
    const wrapIv = crypto.randomBytes(GCM_IV_BYTES);
    const noncePrefix = crypto.randomBytes(NONCE_PREFIX_BYTES);
    const keyIdBuf = Buffer.from(this.keyId, 'utf8');
    if (keyIdBuf.length > 255) {
      throw new Error('DATA_ENCRYPTION_KEY_ID exceeds 255 bytes.');
    }

    const wrapCipher = crypto.createCipheriv('aes-256-gcm', this.key, wrapIv);
    wrapCipher.setAAD(Buffer.from(`saferoam:dek:${aadContext}`, 'utf8'));
    const wrappedDek = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
    const wrapTag = wrapCipher.getAuthTag();

    const header = Buffer.concat([
      STREAM_MAGIC,
      Buffer.from([keyIdBuf.length]),
      keyIdBuf,
      wrapIv,
      wrapTag,
      wrappedDek,
      noncePrefix,
    ]);

    let headerPushed = false;
    let chunkIndex = 0;
    let pending: Buffer = Buffer.alloc(0);

    const encryptFrame = (plainChunk: Buffer, isFinal: boolean): Buffer => {
      const iv = makeChunkIv(noncePrefix, chunkIndex);
      const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
      cipher.setAAD(makeChunkAad(aadContext, chunkIndex, isFinal));
      const ct = Buffer.concat([cipher.update(plainChunk), cipher.final()]);
      const tag = cipher.getAuthTag();
      chunkIndex += 1;

      const meta = Buffer.allocUnsafe(5);
      meta[0] = isFinal ? 0x01 : 0x00;
      meta.writeUInt32BE(ct.length, 1);
      return Buffer.concat([meta, ct, tag]);
    };

    return new Transform({
      transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
        try {
          if (!headerPushed) {
            this.push(header);
            headerPushed = true;
          }
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          pending = pending.length > 0 ? Buffer.concat([pending, buf]) : buf;

          // Keep at least 1 byte buffered until flush so the final frame carries the isFinal flag
          while (pending.length > STREAM_CHUNK_BYTES) {
            const slice = pending.subarray(0, STREAM_CHUNK_BYTES);
            pending = pending.subarray(STREAM_CHUNK_BYTES);
            this.push(encryptFrame(slice, false));
          }
          callback();
        } catch (err) {
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      },
      flush(callback: TransformCallback) {
        try {
          if (!headerPushed) {
            this.push(header);
            headerPushed = true;
          }
          this.push(encryptFrame(pending, true));
          pending = Buffer.alloc(0);
          dek.fill(0);
          callback();
        } catch (err) {
          dek.fill(0);
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      },
    });
  }

  /**
   * Creates a constant-memory streaming AES-256-GCM envelope decryptor.
   * Authenticates every 64 KiB chunk against tampering, reordering, AAD mismatch, and truncation.
   */
  public createDecryptStream(aadContext: string): Transform {
    const kek = this.key;
    let buffer: Buffer = Buffer.alloc(0);
    let dek: Buffer | null = null;
    let noncePrefix: Buffer | null = null;
    let chunkIndex = 0;
    let sawFinal = false;

    const tryParseHeader = (): boolean => {
      if (buffer.length < STREAM_MAGIC.length + 1) return false;
      if (!buffer.subarray(0, STREAM_MAGIC.length).equals(STREAM_MAGIC)) {
        throw new Error('Encrypted evidence stream has invalid magic header.');
      }
      const keyIdLen = buffer[STREAM_MAGIC.length]!;
      const totalHeaderLen =
        STREAM_MAGIC.length + 1 + keyIdLen + GCM_IV_BYTES + GCM_TAG_BYTES + DEK_BYTES + NONCE_PREFIX_BYTES;
      if (buffer.length < totalHeaderLen) return false;

      let offset = STREAM_MAGIC.length + 1 + keyIdLen;
      const wrapIv = buffer.subarray(offset, offset + GCM_IV_BYTES);
      offset += GCM_IV_BYTES;
      const wrapTag = buffer.subarray(offset, offset + GCM_TAG_BYTES);
      offset += GCM_TAG_BYTES;
      const wrappedDek = buffer.subarray(offset, offset + DEK_BYTES);
      offset += DEK_BYTES;
      noncePrefix = Buffer.from(buffer.subarray(offset, offset + NONCE_PREFIX_BYTES));
      buffer = buffer.subarray(totalHeaderLen);

      const unwrap = crypto.createDecipheriv('aes-256-gcm', kek, wrapIv);
      unwrap.setAAD(Buffer.from(`saferoam:dek:${aadContext}`, 'utf8'));
      unwrap.setAuthTag(wrapTag);
      dek = Buffer.concat([unwrap.update(wrappedDek), unwrap.final()]);
      if (dek.length !== DEK_BYTES) {
        throw new Error('Unwrapped evidence DEK has invalid length.');
      }
      return true;
    };

    return new Transform({
      transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
        try {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          buffer = buffer.length > 0 ? Buffer.concat([buffer, buf]) : buf;

          if (!dek) {
            if (!tryParseHeader()) {
              callback();
              return;
            }
          }

          while (buffer.length >= 5) {
            if (sawFinal) {
              throw new Error('Unexpected trailing bytes after final encrypted evidence frame.');
            }
            const flags = buffer[0]!;
            if (flags !== 0x00 && flags !== 0x01) {
              throw new Error(`Invalid encrypted evidence frame flag: ${flags}.`);
            }
            const isFinal = flags === 0x01;
            const ctLen = buffer.readUInt32BE(1);
            if (ctLen > STREAM_CHUNK_BYTES) {
              throw new Error(`Encrypted evidence chunk exceeds maximum size (${ctLen} bytes).`);
            }
            const frameLen = 5 + ctLen + GCM_TAG_BYTES;
            if (buffer.length < frameLen) break;

            const ct = buffer.subarray(5, 5 + ctLen);
            const tag = buffer.subarray(5 + ctLen, frameLen);
            buffer = buffer.subarray(frameLen);

            const iv = makeChunkIv(noncePrefix!, chunkIndex);
            const decipher = crypto.createDecipheriv('aes-256-gcm', dek!, iv);
            decipher.setAAD(makeChunkAad(aadContext, chunkIndex, isFinal));
            decipher.setAuthTag(tag);
            const plain = Buffer.concat([decipher.update(ct), decipher.final()]);
            chunkIndex += 1;

            if (plain.length > 0) {
              this.push(plain);
            }
            if (isFinal) {
              sawFinal = true;
            }
          }

          callback();
        } catch (err) {
          if (dek) dek.fill(0);
          callback(err instanceof Error ? err : new Error(String(err)));
        }
      },
      flush(callback: TransformCallback) {
        if (dek) dek.fill(0);
        if (!dek || !sawFinal || buffer.length > 0) {
          callback(new Error('Encrypted evidence stream was truncated or corrupted.'));
          return;
        }
        callback();
      },
    });
  }

  public signDownloadToken(payload: DownloadTokenPayload): string {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', this.downloadTokenMacKey).update(body).digest('base64url');
    return `${body}.${sig}`;
  }

  public verifyDownloadToken(token: string, nowMs: number = Date.now()): DownloadTokenVerificationResult {
    if (!token || typeof token !== 'string') return { status: 'invalid' };
    const dot = token.indexOf('.');
    if (dot <= 0 || dot !== token.lastIndexOf('.')) return { status: 'invalid' };
    const body = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expectedSig = crypto
      .createHmac('sha256', this.downloadTokenMacKey)
      .update(body)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { status: 'invalid' };
    }

    let parsed: Partial<DownloadTokenPayload>;
    try {
      parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<DownloadTokenPayload>;
    } catch {
      return { status: 'invalid' };
    }

    if (
      typeof parsed.evidenceId !== 'string' ||
      !parsed.evidenceId ||
      typeof parsed.userId !== 'string' ||
      !parsed.userId ||
      typeof parsed.objectKey !== 'string' ||
      !parsed.objectKey ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      typeof parsed.jti !== 'string' ||
      !parsed.jti
    ) {
      return { status: 'invalid' };
    }

    const validPayload: DownloadTokenPayload = {
      evidenceId: parsed.evidenceId,
      userId: parsed.userId,
      objectKey: parsed.objectKey,
      exp: parsed.exp,
      jti: parsed.jti,
    };

    if (validPayload.exp <= nowMs) {
      return { status: 'expired', payload: validPayload };
    }

    return { status: 'valid', payload: validPayload };
  }
}
