import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ml_kem1024, ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { activePqcKeys, pendingPqcKeys, pqcFingerprint, prunePqcMaps } from '../store.ts';
import { readJsonBody, sendJson } from '../http.ts';
import type { PqcCipherMode } from '../types.ts';

export async function handlePqcRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  pathname: string,
  parsedUrl: URL
): Promise<boolean> {
  // ── Post-Quantum Key Encapsulation (NIST FIPS 203 ML-KEM) ──
  if (method === 'GET' && pathname === '/crypto/pqc-key') {
    prunePqcMaps();
    const requestedMode = parsedUrl.searchParams.get('mode');
    const mode: PqcCipherMode =
      requestedMode === 'ML-KEM-1024+AES-256-GCM' ? 'ML-KEM-1024+AES-256-GCM' : 'ML-KEM-768+AES-256-GCM';
    const kem = mode === 'ML-KEM-1024+AES-256-GCM' ? ml_kem1024 : ml_kem768;
    const { publicKey, secretKey } = kem.keygen();
    const keyId = `pqc_${crypto.randomBytes(8).toString('hex')}`;
    const fingerprint = pqcFingerprint(publicKey, keyId);
    pendingPqcKeys.set(keyId, {
      keyId,
      mode,
      secretKey,
      fingerprint,
      expiresAt: Date.now() + 5 * 60_000,
    });
    res.setHeader('X-SafeRoam-Cipher', mode);
    sendJson(res, 200, {
      success: true,
      status: 200,
      data: {
        keyId,
        mode,
        algorithm: mode === 'ML-KEM-1024+AES-256-GCM' ? 'ML-KEM-1024' : 'ML-KEM-768',
        nistStandard: mode === 'ML-KEM-1024+AES-256-GCM' ? 'NIST FIPS 203 (Level 5)' : 'NIST FIPS 203 (Level 3)',
        publicKeyBase64: Buffer.from(publicKey).toString('base64'),
        fingerprint,
      },
    });
    return true;
  }

  if (method === 'POST' && pathname === '/crypto/pqc-handshake') {
    prunePqcMaps();
    const body = await readJsonBody(req);
    const keyId = String(body.keyId ?? '');
    const mode = body.mode;
    const cipherTextBase64 = String(body.cipherTextBase64 ?? '');
    const confirmationMac = String(body.confirmationMac ?? '');
    if (mode !== 'ML-KEM-768+AES-256-GCM' && mode !== 'ML-KEM-1024+AES-256-GCM') {
      sendJson(res, 400, { success: false, message: 'A valid mode (ML-KEM-768+AES-256-GCM or ML-KEM-1024+AES-256-GCM) is required.' });
      return true;
    }
    const pending = pendingPqcKeys.get(keyId);
    if (!pending || pending.expiresAt < Date.now()) {
      sendJson(res, 400, { success: false, message: 'Post-quantum key exchange session expired. Retry handshake.' });
      return true;
    }
    if (pending.mode !== mode) {
      sendJson(res, 400, { success: false, message: 'Requested PQC mode does not match the issued key.' });
      return true;
    }
    try {
      const kem = pending.mode === 'ML-KEM-1024+AES-256-GCM' ? ml_kem1024 : ml_kem768;
      const cipherText = new Uint8Array(Buffer.from(cipherTextBase64, 'base64'));
      const sharedSecret = kem.decapsulate(cipherText, pending.secretKey);
      // Forward secrecy: immediately destroy ephemeral secret key after decapsulation
      pending.secretKey.fill(0);
      pendingPqcKeys.delete(keyId);

      const aesKey = Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(sharedSecret), Buffer.from(keyId, 'utf8'), Buffer.from('saferoam-pqc-aes-256-gcm-v1', 'utf8'), 32)
      );
      const expectedConfirm = Buffer.from(
        crypto.hkdfSync('sha256', Buffer.from(sharedSecret), Buffer.from(keyId, 'utf8'), Buffer.from('saferoam-pqc-key-confirm-v1', 'utf8'), 32)
      );
      sharedSecret.fill(0);

      const receivedConfirm = Buffer.from(confirmationMac, 'base64');
      if (receivedConfirm.length !== expectedConfirm.length || !crypto.timingSafeEqual(receivedConfirm, expectedConfirm)) {
        aesKey.fill(0);
        sendJson(res, 403, { success: false, message: 'Post-quantum key confirmation MAC mismatch.' });
        return true;
      }

      const establishedAt = new Date().toISOString();
      activePqcKeys.set(keyId, {
        keyId,
        mode: pending.mode,
        aesKey,
        fingerprint: pending.fingerprint,
        establishedAt,
        expiresAt: Date.now() + 60 * 60_000,
      });

      res.setHeader('X-SafeRoam-Cipher', pending.mode);
      sendJson(res, 200, {
        success: true,
        status: 200,
        data: {
          verified: true,
          keyId,
          mode: pending.mode,
          fingerprint: pending.fingerprint,
          establishedAt,
        },
      });
      return true;
    } catch {
      pending.secretKey.fill(0);
      pendingPqcKeys.delete(keyId);
      sendJson(res, 400, { success: false, message: 'Invalid post-quantum encapsulation payload.' });
      return true;
    }
  }

  const reqPqcKeyId = req.headers['x-saferoam-pqc-key-id'];
  if (typeof reqPqcKeyId === 'string' && activePqcKeys.has(reqPqcKeyId)) {
    const activePqc = activePqcKeys.get(reqPqcKeyId)!;
    res.setHeader('X-SafeRoam-Cipher', activePqc.mode);
  }

  return false;
}
