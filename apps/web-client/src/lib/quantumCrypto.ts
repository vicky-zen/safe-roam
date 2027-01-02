import { ml_kem1024, ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ensureCsrf, setCsrfToken } from './api';

export type PqcCipherMode = 'ML-KEM-768+AES-256-GCM' | 'ML-KEM-1024+AES-256-GCM';

export type PqcStatus = 'negotiating' | 'active' | 'fallback';

export type PqcSessionState = {
  status: PqcStatus;
  mode: PqcCipherMode;
  algorithm: 'ML-KEM-768' | 'ML-KEM-1024' | 'AES-256-GCM';
  cipherLabel: string;
  nistStandard: string;
  keyId: string | null;
  fingerprint: string | null;
  establishedAt: string | null;
  encryptedCount: number;
  error: string | null;
};

export type PqcEnvelope = {
  v: 1;
  alg: PqcCipherMode;
  keyId: string;
  iv: string;
  ct: string;
};

const rawApiBase = import.meta.env.VITE_API_URL;
const configuredApiBase =
  !rawApiBase || rawApiBase.includes('api.saferoam.app') ? '/api' : rawApiBase;
const API_BASE = configuredApiBase.replace(/\/$/, '');

const MODE_META: Record<
  PqcCipherMode,
  { algorithm: 'ML-KEM-768' | 'ML-KEM-1024'; cipherLabel: string; nistStandard: string }
> = {
  'ML-KEM-768+AES-256-GCM': {
    algorithm: 'ML-KEM-768',
    cipherLabel: 'ML-KEM-768 + AES-256-GCM',
    nistStandard: 'NIST FIPS 203 (Level 3)',
  },
  'ML-KEM-1024+AES-256-GCM': {
    algorithm: 'ML-KEM-1024',
    cipherLabel: 'ML-KEM-1024 + AES-256-GCM',
    nistStandard: 'NIST FIPS 203 (Level 5)',
  },
};

let state: PqcSessionState = {
  status: 'negotiating',
  mode: 'ML-KEM-768+AES-256-GCM',
  algorithm: 'AES-256-GCM',
  cipherLabel: 'Negotiating ML-KEM…',
  nistStandard: 'Pending server handshake',
  keyId: null,
  fingerprint: null,
  establishedAt: null,
  encryptedCount: 0,
  error: null,
};

let activeAesKey: CryptoKey | null = null;
let inFlightHandshake: Promise<PqcSessionState> | null = null;
const listeners = new Set<() => void>();

export function resetPqcSession(): void {
  activeAesKey = null;
  setState({
    status: 'negotiating',
    algorithm: 'AES-256-GCM',
    cipherLabel: 'Negotiating ML-KEM…',
    nistStandard: 'Pending server handshake',
    keyId: null,
    fingerprint: null,
    establishedAt: null,
    error: null,
  });
}

function notify(): void {
  listeners.forEach((fn) => fn());
}

function setState(patch: Partial<PqcSessionState>): void {
  state = { ...state, ...patch };
  notify();
}

export function getPqcState(): PqcSessionState {
  return state;
}

export function subscribePqcState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveSessionKeys(sharedSecret: Uint8Array, keyId: string): Promise<{
  aesKey: CryptoKey;
  confirmationMac: string;
}> {
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(sharedSecret),
    'HKDF',
    false,
    ['deriveKey', 'deriveBits']
  );

  const salt = toArrayBuffer(encoder.encode(keyId));

  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: toArrayBuffer(encoder.encode('saferoam-pqc-aes-256-gcm-v1')),
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );

  const confirmBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt,
      info: toArrayBuffer(encoder.encode('saferoam-pqc-key-confirm-v1')),
    },
    baseKey,
    256
  );

  const confirmationMac = bytesToBase64(new Uint8Array(confirmBits));
  return { aesKey, confirmationMac };
}

async function computeFingerprint(publicKey: Uint8Array, keyId: string): Promise<string> {
  const keyIdBytes = new TextEncoder().encode(keyId);
  const combined = new Uint8Array(publicKey.length + keyIdBytes.length);
  combined.set(publicKey, 0);
  combined.set(keyIdBytes, publicKey.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(combined)));
  return Array.from(digest.slice(0, 6))
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(':');
}

export async function establishPqcSession(
  mode: PqcCipherMode = state.mode,
  forceRotate = false
): Promise<PqcSessionState> {
  if (!forceRotate && state.status === 'active' && state.mode === mode && activeAesKey && state.keyId) {
    return state;
  }
  if (inFlightHandshake && !forceRotate) {
    return inFlightHandshake;
  }

  const meta = MODE_META[mode];
  setState({
    status: 'negotiating',
    mode,
    algorithm: 'AES-256-GCM',
    cipherLabel: 'Negotiating ML-KEM…',
    nistStandard: 'Pending server handshake',
    keyId: null,
    fingerprint: null,
    establishedAt: null,
    error: null,
  });

  inFlightHandshake = (async () => {
    try {
      const keyResp = await fetch(`${API_BASE}/crypto/pqc-key?mode=${encodeURIComponent(mode)}`, {
        credentials: 'include',
      });
      if (!keyResp.ok) {
        throw new Error(`Key exchange endpoint returned ${keyResp.status}`);
      }
      const keyJson = (await keyResp.json()) as {
        data?: {
          keyId: string;
          mode: PqcCipherMode;
          publicKeyBase64: string;
          fingerprint?: string;
        };
      };
      const payload = keyJson.data;
      if (!payload?.keyId || !payload?.publicKeyBase64) {
        throw new Error('Malformed post-quantum public key response.');
      }

      const serverPublicKey = base64ToBytes(payload.publicKeyBase64);
      const kem = mode === 'ML-KEM-1024+AES-256-GCM' ? ml_kem1024 : ml_kem768;
      const { cipherText, sharedSecret } = kem.encapsulate(serverPublicKey);

      const { aesKey, confirmationMac } = await deriveSessionKeys(sharedSecret, payload.keyId);
      const fingerprint = payload.fingerprint || (await computeFingerprint(serverPublicKey, payload.keyId));

      // Zeroize raw shared secret buffer after HKDF derivation
      sharedSecret.fill(0);

      const csrfToken = await ensureCsrf().catch(() => null);
      const csrfHeader: Record<string, string> = csrfToken
        ? { 'x-csrf-token': csrfToken }
        : {};

      const handshakeBody = JSON.stringify({
        keyId: payload.keyId,
        mode,
        cipherTextBase64: bytesToBase64(cipherText),
        confirmationMac,
      });

      let handshakeResp = await fetch(`${API_BASE}/crypto/pqc-handshake`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'content-type': 'application/json',
          ...csrfHeader,
        },
        body: handshakeBody,
      });

      if (handshakeResp.status === 403) {
        setCsrfToken(null);
        const refreshedToken = await ensureCsrf().catch(() => null);
        if (refreshedToken) {
          handshakeResp = await fetch(`${API_BASE}/crypto/pqc-handshake`, {
            method: 'POST',
            credentials: 'include',
            headers: {
              'content-type': 'application/json',
              'x-csrf-token': refreshedToken,
            },
            body: handshakeBody,
          });
        }
      }

      if (!handshakeResp.ok) {
        throw new Error(`Post-quantum key confirmation failed (${handshakeResp.status}).`);
      }

      const confirmJson = (await handshakeResp.json()) as {
        data?: { verified?: boolean; establishedAt?: string; fingerprint?: string };
      };
      if (!confirmJson.data?.verified) {
        throw new Error('Server did not confirm post-quantum shared secret.');
      }

      activeAesKey = aesKey;
      setState({
        status: 'active',
        mode,
        algorithm: meta.algorithm,
        cipherLabel: meta.cipherLabel,
        nistStandard: meta.nistStandard,
        keyId: payload.keyId,
        fingerprint: confirmJson.data.fingerprint || fingerprint,
        establishedAt: confirmJson.data.establishedAt || new Date().toISOString(),
        error: null,
      });
      return state;
    } catch (err) {
      activeAesKey = null;
      setState({
        status: 'fallback',
        algorithm: 'AES-256-GCM',
        cipherLabel: 'Not quantum-encrypted (handshake failed)',
        nistStandard: 'ML-KEM handshake failed',
        keyId: null,
        fingerprint: null,
        establishedAt: null,
        error: err instanceof Error ? err.message : 'Post-quantum handshake unavailable.',
      });
      return state;
    } finally {
      inFlightHandshake = null;
    }
  })();

  return inFlightHandshake;
}

export async function rotatePqcSession(nextMode?: PqcCipherMode): Promise<PqcSessionState> {
  return establishPqcSession(nextMode ?? state.mode, true);
}

export async function encryptWithPqc(
  plaintext: string,
  aad = 'saferoam:evidence:v1'
): Promise<PqcEnvelope | null> {
  if (!activeAesKey || !state.keyId || state.status !== 'active') {
    await establishPqcSession(state.mode);
  }
  if (!activeAesKey || !state.keyId || state.status !== 'active') {
    return null;
  }

  const encoder = new TextEncoder();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(encoder.encode(aad)),
      tagLength: 128,
    },
    activeAesKey,
    toArrayBuffer(encoder.encode(plaintext))
  );

  setState({ encryptedCount: state.encryptedCount + 1 });

  return {
    v: 1,
    alg: state.mode,
    keyId: state.keyId,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(encrypted)),
  };
}
