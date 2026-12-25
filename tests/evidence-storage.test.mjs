import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import test from 'node:test';
import { signSessionToken } from '../packages/contracts/dist/index.js';
import { createApiGatewayApp } from '../services/api-gateway/dist/app.js';
import { createEvidenceApp } from '../services/evidence-service/dist/app.js';
import { EVIDENCE_MIGRATIONS } from '../services/evidence-service/dist/infrastructure/migrations.js';
import {
  InMemoryObjectStorage,
  S3ObjectStorage,
} from '../services/evidence-service/dist/infrastructure/object-storage.js';
import { PostgresEvidenceRepository } from '../services/evidence-service/dist/infrastructure/repositories.js';

const SIGNING_SECRET = 'test-evidence-jwt-signing-secret-32chars!!';
const INTERNAL_SECRET = 'test-evidence-internal-service-secret-32!!';
const VAULT_KEY = crypto.randomBytes(32);

function createControlledClock(initialIso = '2026-12-14T19:00:00.000Z') {
  let currentMs = Date.parse(initialIso);
  return {
    now: () => currentMs,
    advanceSeconds: (sec) => {
      currentMs += sec * 1000;
      return currentMs;
    },
  };
}

function makeSyntheticJpeg(payloadBytes = 160 * 1024) {
  const header = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00,
  ]);
  const marker = Buffer.from('SAFEROAM_PLAINTEXT_PHOTO_MARKER_DO_NOT_LEAK_IN_S3');
  const randomBody = crypto.randomBytes(payloadBytes);
  const footer = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([header, marker, randomBody, footer]);
}

function makeSyntheticWav(payloadBytes = 150 * 1024) {
  const data = Buffer.concat([
    Buffer.from('SAFEROAM_PLAINTEXT_AUDIO_MARKER_DO_NOT_LEAK_IN_S3'),
    crypto.randomBytes(payloadBytes),
  ]);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // Mono
  header.writeUInt32LE(16000, 24); // Sample rate
  header.writeUInt32LE(32000, 28); // Byte rate
  header.writeUInt16LE(2, 32); // Block align
  header.writeUInt16LE(16, 34); // Bits per sample
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

function makeSyntheticWebm(payloadBytes = 48 * 1024) {
  const ebmlHeader = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
  return Buffer.concat([ebmlHeader, crypto.randomBytes(payloadBytes)]);
}

/**
 * Lightweight S3-compatible HTTP server implementing path-style MinIO/S3 operations
 * (HeadBucket, CreateBucket, PutObject, GetObject, HeadObject, DeleteObject) so the
 * real @aws-sdk/client-s3 + @aws-sdk/lib-storage adapter is exercised end-to-end over HTTP.
 */
async function startLocalS3Server() {
  const buckets = new Map(); // bucket -> Map<key, { body: Buffer, contentType: string, metadata: Record<string,string>, etag: string }>
  const requests = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const parts = url.pathname.replace(/^\/+/, '').split('/').filter(Boolean);
    const bucket = parts[0] ? decodeURIComponent(parts[0]) : '';
    const key = parts.slice(1).map((p) => decodeURIComponent(p)).join('/');
    requests.push({ method: req.method, bucket, key, hasAuthHeader: Boolean(req.headers.authorization) });

    if (!bucket) {
      res.statusCode = 400;
      res.end();
      return;
    }

    // Bucket-level operations
    if (!key) {
      if (req.method === 'HEAD') {
        res.statusCode = buckets.has(bucket) ? 200 : 404;
        res.end();
        return;
      }
      if (req.method === 'PUT') {
        if (!buckets.has(bucket)) buckets.set(bucket, new Map());
        res.statusCode = 200;
        res.end();
        return;
      }
    }

    const bucketMap = buckets.get(bucket);
    if (!bucketMap) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'application/xml');
      res.end('<Error><Code>NoSuchBucket</Code></Error>');
      return;
    }

    if (req.method === 'PUT') {
      const chunks = [];
      for await (const c of req) {
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
      }
      const body = Buffer.concat(chunks);
      const etag = `"${crypto.createHash('md5').update(body).digest('hex')}"`;
      const metadata = {};
      for (const [h, v] of Object.entries(req.headers)) {
        if (h.startsWith('x-amz-meta-') && typeof v === 'string') {
          metadata[h.slice('x-amz-meta-'.length)] = v;
        }
      }
      bucketMap.set(key, {
        body,
        contentType: String(req.headers['content-type'] ?? 'application/octet-stream'),
        metadata,
        etag,
      });
      res.statusCode = 200;
      res.setHeader('ETag', etag);
      res.end();
      return;
    }

    if (req.method === 'HEAD') {
      const obj = bucketMap.get(key);
      if (!obj) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Length', String(obj.body.length));
      res.setHeader('Content-Type', obj.contentType);
      res.setHeader('ETag', obj.etag);
      res.end();
      return;
    }

    if (req.method === 'GET') {
      const obj = bucketMap.get(key);
      if (!obj) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'application/xml');
        res.end('<Error><Code>NoSuchKey</Code></Error>');
        return;
      }
      res.statusCode = 200;
      res.setHeader('Content-Length', String(obj.body.length));
      res.setHeader('Content-Type', obj.contentType);
      res.setHeader('ETag', obj.etag);
      // Stream response in 16 KiB slices
      const sliceSize = 16 * 1024;
      for (let off = 0; off < obj.body.length; off += sliceSize) {
        res.write(obj.body.subarray(off, Math.min(off + sliceSize, obj.body.length)));
      }
      res.end();
      return;
    }

    if (req.method === 'DELETE') {
      bucketMap.delete(key);
      res.statusCode = 204;
      res.end();
      return;
    }

    res.statusCode = 405;
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const endpoint = `http://127.0.0.1:${addr.port}`;

  return {
    endpoint,
    buckets,
    requests,
    getObject: (bucket, key) => buckets.get(bucket)?.get(key) ?? null,
    listKeys: (bucket) => [...(buckets.get(bucket)?.keys() ?? [])],
    corruptByte: (bucket, key, byteOffset) => {
      const obj = buckets.get(bucket)?.get(key);
      if (!obj) throw new Error(`Missing S3 object ${bucket}/${key}`);
      const copy = Buffer.from(obj.body);
      copy[byteOffset] ^= 0xff;
      buckets.get(bucket).set(key, { ...obj, body: copy });
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, headers: res.headers, body };
}

async function createEvidenceStack(opts = {}) {
  const clock = opts.clock ?? createControlledClock();
  const storage = opts.storage ?? new InMemoryObjectStorage();

  const evidence = createEvidenceApp({
    port: 0,
    internalAuthSecret: INTERNAL_SECRET,
    vaultKey: VAULT_KEY,
    storage,
    now: clock.now,
    uploadGrantTtlSeconds: opts.uploadGrantTtlSeconds ?? 600,
    downloadTokenTtlSeconds: opts.downloadTokenTtlSeconds ?? 60,
    maxUploadBytes: opts.maxUploadBytes,
    autoStartCleanupWorker: false,
  });
  const evPort = await evidence.listen(0);

  const gateway = createApiGatewayApp({
    port: 0,
    signingSecret: SIGNING_SECRET,
    internalAuthSecret: INTERNAL_SECRET,
    upstreams: {
      evidence: `http://127.0.0.1:${evPort}`,
    },
  });
  const gwPort = await gateway.listen(0);

  const gwOrigin = `http://127.0.0.1:${gwPort}`;
  const gwBase = `${gwOrigin}/api/v1`;
  const csrfRes = await jsonFetch(`${gwBase}/auth/csrf`);
  const csrfToken = csrfRes.body.data.csrfToken;

  const authHeaders = (userId, extra = {}) => {
    const token = signSessionToken(
      {
        sub: userId,
        email: `${userId}@example.com`,
        name: 'Vault User',
        role: 'user',
        isAdmin: false,
        isDuress: false,
        jti: crypto.randomUUID(),
      },
      SIGNING_SECRET,
      900
    );
    return {
      cookie: `sr_csrf=${csrfToken}; sr_access=${encodeURIComponent(token)}`,
      'x-csrf-token': csrfToken,
      ...extra,
    };
  };

  const stop = async () => {
    await Promise.all([gateway.stop(), evidence.stop()]);
  };

  return {
    clock,
    storage,
    evidence,
    gateway,
    gwOrigin,
    gwBase,
    evBase: `http://127.0.0.1:${evPort}`,
    csrfToken,
    authHeaders,
    stop,
  };
}

// ---------------------------------------------------------------------------
// 1. Real S3/MinIO streaming upload, encryption at rest, SHA-256, byte-identical
//    download of photo + audio, and strict cross-user isolation
// ---------------------------------------------------------------------------
test('Evidence Storage 1: photo (multipart) and audio (streaming) upload to S3-compatible storage encrypted at rest, download byte-identical, and block other users', async (t) => {
  const s3Server = await startLocalS3Server();
  t.after(() => s3Server.close());

  const bucket = 'saferoam-evidence-test';
  const s3Storage = new S3ObjectStorage({
    bucket,
    region: 'us-east-1',
    endpoint: s3Server.endpoint,
    accessKeyId: 'minio_test_access_key',
    secretAccessKey: 'minio_test_secret_key',
    forcePathStyle: true,
    serverSideEncryption: null,
  });
  await s3Storage.ensureBucket();
  assert.equal(await s3Storage.ping(), true);

  const stack = await createEvidenceStack({ storage: s3Storage, downloadTokenTtlSeconds: 60 });
  t.after(() => stack.stop());

  const userA = crypto.randomUUID();
  const userB = crypto.randomUUID();

  // 1a. Upload a >160 KiB JPEG photo via multipart/form-data (exact web-client flow)
  const originalPhoto = makeSyntheticJpeg(160 * 1024);
  const expectedPhotoSha = crypto.createHash('sha256').update(originalPhoto).digest('hex');

  const photoForm = new FormData();
  photoForm.append('file', new Blob([originalPhoto], { type: 'image/jpeg' }), '../../malicious/path/street-photo.jpg');

  const photoUploadRes = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userA),
    body: photoForm,
  });
  assert.equal(photoUploadRes.status, 201, `photo upload failed: ${JSON.stringify(photoUploadRes.body)}`);
  assert.equal(photoUploadRes.body.data.mimeType, 'image/jpeg');
  assert.equal(photoUploadRes.body.data.fileSizeBytes, originalPhoto.length);
  assert.equal(photoUploadRes.body.data.sha256Checksum, expectedPhotoSha);
  // Filename traversal components must be stripped
  assert.equal(photoUploadRes.body.data.originalFilename, 'street-photo.jpg');

  // Verify User B cannot claim User A's uploadToken
  const stealTokenAttempt = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userB, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      type: 'photo',
      title: 'Stolen',
      uploadToken: photoUploadRes.body.data.uploadToken,
    }),
  });
  assert.equal(stealTokenAttempt.status, 400);

  // User A commits the photo evidence record
  const photoCreate = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userA, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      type: 'photo',
      title: 'Night Walk Photo',
      uploadToken: photoUploadRes.body.data.uploadToken,
    }),
  });
  assert.equal(photoCreate.status, 201);
  const photoId = photoCreate.body.data.id;
  assert.equal(photoCreate.body.data.sha256Checksum, expectedPhotoSha);
  assert.equal(photoCreate.body.data.hasFile, true);

  // 1b. Upload a >150 KiB WAV audio file via direct streaming binary upload
  const originalAudio = makeSyntheticWav(150 * 1024);
  const expectedAudioSha = crypto.createHash('sha256').update(originalAudio).digest('hex');

  const audioUploadRes = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userA, {
      'content-type': 'audio/wav',
      'x-file-name': 'voice-memo.wav',
    }),
    body: originalAudio,
  });
  assert.equal(audioUploadRes.status, 201, `audio upload failed: ${JSON.stringify(audioUploadRes.body)}`);
  assert.equal(audioUploadRes.body.data.mimeType, 'audio/wav');
  assert.equal(audioUploadRes.body.data.fileSizeBytes, originalAudio.length);
  assert.equal(audioUploadRes.body.data.sha256Checksum, expectedAudioSha);

  const audioCreate = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userA, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      type: 'audio',
      title: 'Voice Note WAV',
      uploadToken: audioUploadRes.body.data.uploadToken,
    }),
  });
  assert.equal(audioCreate.status, 201);
  const audioId = audioCreate.body.data.id;

  // Also test WebM audio via multipart FormData (exact browser MediaRecorder flow)
  const originalWebm = makeSyntheticWebm(48 * 1024);
  const expectedWebmSha = crypto.createHash('sha256').update(originalWebm).digest('hex');
  const webmForm = new FormData();
  webmForm.append('file', new Blob([originalWebm], { type: 'audio/webm' }), 'saferoam-audio.webm');
  const webmUpload = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userA),
    body: webmForm,
  });
  assert.equal(webmUpload.status, 201);
  assert.equal(webmUpload.body.data.sha256Checksum, expectedWebmSha);
  const webmCreate = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userA, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      type: 'audio',
      title: 'Recorder WebM',
      uploadToken: webmUpload.body.data.uploadToken,
    }),
  });
  assert.equal(webmCreate.status, 201);

  // 1c. Verify objects in S3 are truly ENCRYPTED AT REST (never plaintext!)
  const storedKeys = s3Server.listKeys(bucket);
  assert.equal(storedKeys.length, 3, 'all 3 media files must exist as separate objects in S3');
  assert.equal(
    s3Server.requests.some((r) => r.method === 'PUT' && r.hasAuthHeader),
    true,
    'S3 requests must be AWS SigV4 signed'
  );

  for (const key of storedKeys) {
    const obj = s3Server.getObject(bucket, key);
    assert.ok(obj, `object ${key} must be present in S3`);
    assert.equal(obj.body.subarray(0, 6).toString('ascii'), 'SRENC1', 'stored object must use SRENC1 encrypted envelope');
    assert.equal(obj.body.includes(Buffer.from('SAFEROAM_PLAINTEXT_PHOTO_MARKER')), false);
    assert.equal(obj.body.includes(Buffer.from('SAFEROAM_PLAINTEXT_AUDIO_MARKER')), false);
    assert.equal(obj.body.includes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46])), false);
    assert.equal(obj.body.includes(Buffer.from('RIFF')), false);
  }

  // 1d. Download photo via short-lived download grant -> verify byte-identical + headers
  const photoGrant = await jsonFetch(`${stack.gwBase}/evidence/${photoId}/download-grant`, {
    method: 'POST',
    headers: stack.authHeaders(userA),
  });
  assert.equal(photoGrant.status, 200);
  assert.equal(photoGrant.body.data.sha256Checksum, expectedPhotoSha);

  const photoDlRes = await fetch(`${stack.gwOrigin}${photoGrant.body.data.downloadUrl}`);
  assert.equal(photoDlRes.status, 200);
  assert.equal(photoDlRes.headers.get('content-type'), 'image/jpeg');
  assert.equal(photoDlRes.headers.get('x-evidence-sha256'), expectedPhotoSha);
  assert.equal(photoDlRes.headers.get('x-content-type-options'), 'nosniff');
  assert.match(photoDlRes.headers.get('content-disposition') ?? '', /attachment;\s*filename="street-photo\.jpg"/);
  const downloadedPhoto = Buffer.from(await photoDlRes.arrayBuffer());
  assert.equal(downloadedPhoto.length, originalPhoto.length);
  assert.equal(Buffer.compare(downloadedPhoto, originalPhoto), 0, 'downloaded photo must be byte-identical');

  // 1e. Download WAV audio via short-lived download grant AND direct authenticated owner session -> byte-identical
  const audioGrant = await jsonFetch(`${stack.gwBase}/evidence/${audioId}/download-grant`, {
    method: 'POST',
    headers: stack.authHeaders(userA),
  });
  assert.equal(audioGrant.status, 200);

  const audioDlRes = await fetch(`${stack.gwOrigin}${audioGrant.body.data.downloadUrl}`);
  assert.equal(audioDlRes.status, 200);
  assert.equal(audioDlRes.headers.get('content-type'), 'audio/wav');
  assert.equal(audioDlRes.headers.get('x-evidence-sha256'), expectedAudioSha);
  const downloadedAudio = Buffer.from(await audioDlRes.arrayBuffer());
  assert.equal(downloadedAudio.length, originalAudio.length);
  assert.equal(Buffer.compare(downloadedAudio, originalAudio), 0, 'downloaded audio must be byte-identical');

  const directOwnerAudio = await fetch(`${stack.gwBase}/evidence/${audioId}/download`, {
    headers: stack.authHeaders(userA),
  });
  assert.equal(directOwnerAudio.status, 200);
  assert.equal(Buffer.compare(Buffer.from(await directOwnerAudio.arrayBuffer()), originalAudio), 0);

  // Download WebM audio byte-identical
  const webmDl = await fetch(`${stack.gwBase}/evidence/${webmCreate.body.data.id}/download`, {
    headers: stack.authHeaders(userA),
  });
  assert.equal(webmDl.status, 200);
  assert.equal(Buffer.compare(Buffer.from(await webmDl.arrayBuffer()), originalWebm), 0);

  // 1f. Cross-user access control: User B CANNOT list, grant, download, or delete User A's files
  const userBList = await jsonFetch(`${stack.gwBase}/evidence`, { headers: stack.authHeaders(userB) });
  assert.equal(userBList.status, 200);
  assert.deepEqual(userBList.body.data, []);

  for (const targetId of [photoId, audioId]) {
    const bGrant = await jsonFetch(`${stack.gwBase}/evidence/${targetId}/download-grant`, {
      method: 'POST',
      headers: stack.authHeaders(userB),
    });
    assert.equal(bGrant.status, 404, 'User B must not be able to mint download grants for User A evidence');

    const bDirectDownload = await jsonFetch(`${stack.gwBase}/evidence/${targetId}/download`, {
      headers: stack.authHeaders(userB),
    });
    assert.equal(bDirectDownload.status, 404, 'User B must not be able to download User A evidence');

    const unauthDownload = await jsonFetch(`${stack.gwBase}/evidence/${targetId}/download`);
    assert.equal(unauthDownload.status, 401, 'unauthenticated download without token must return 401');

    const bDelete = await jsonFetch(`${stack.gwBase}/evidence/${targetId}`, {
      method: 'DELETE',
      headers: stack.authHeaders(userB),
    });
    assert.equal(bDelete.status, 404, 'User B must not be able to delete User A evidence');
  }

  // Even if User B obtains User A's download token URL while signed in as User B, cross-user token use is blocked
  const bUsingAToken = await jsonFetch(`${stack.gwOrigin}${photoGrant.body.data.downloadUrl}`, {
    headers: stack.authHeaders(userB),
  });
  assert.equal(bUsingAToken.status, 403);

  // 1g. Deleting User A's photo removes BOTH the record AND the encrypted object from S3
  const delPhoto = await jsonFetch(`${stack.gwBase}/evidence/${photoId}`, {
    method: 'DELETE',
    headers: stack.authHeaders(userA),
  });
  assert.equal(delPhoto.status, 200);
  assert.equal(s3Server.listKeys(bucket).length, 2, 'deleted evidence object must be removed from S3');

  // Previously minted download grant for deleted photo no longer works
  const deletedTokenDl = await jsonFetch(`${stack.gwOrigin}${photoGrant.body.data.downloadUrl}`);
  assert.equal(deletedTokenDl.status, 404);
});

// ---------------------------------------------------------------------------
// 2. Size limit, MIME allowlist, magic-byte signature validation, and tamper detection
// ---------------------------------------------------------------------------
test('Evidence Storage 2: enforces size cap, MIME allowlist, file signature magic bytes, category match, and ciphertext tamper detection', async (t) => {
  const s3Server = await startLocalS3Server();
  t.after(() => s3Server.close());

  const bucket = 'saferoam-validation-test';
  const s3Storage = new S3ObjectStorage({
    bucket,
    region: 'us-east-1',
    endpoint: s3Server.endpoint,
    accessKeyId: 'test',
    secretAccessKey: 'test',
    forcePathStyle: true,
    serverSideEncryption: null,
  });
  await s3Storage.ensureBucket();

  // Configure 128 KiB limit so oversized stream tests run rapidly
  const stack = await createEvidenceStack({
    storage: s3Storage,
    maxUploadBytes: 128 * 1024,
  });
  t.after(() => stack.stop());

  const userId = crypto.randomUUID();

  // 2a. Empty 0-byte upload rejected
  const emptyRes = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: Buffer.alloc(0),
  });
  assert.equal(emptyRes.status, 400);

  // 2b. Disallowed MIME type rejected
  const svgRes = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/svg+xml' }),
    body: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
  });
  assert.equal(svgRes.status, 400);

  // 2c. Spoofed MIME type: HTML/script claiming image/jpeg rejected by signature check
  const spoofedHtml = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>'),
  });
  assert.equal(spoofedHtml.status, 400);
  assert.match(spoofedHtml.body.message, /signature|active markup/i);

  // 2d. Spoofed MIME type: PNG magic bytes claiming image/jpeg rejected
  const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  const spoofedPngAsJpg = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: pngHeader,
  });
  assert.equal(spoofedPngAsJpg.status, 400);
  assert.match(spoofedPngAsJpg.body.message, /File signature does not match/);

  // 2e. Windows PE executable disguised as application/octet-stream rejected
  const fakeExe = Buffer.concat([Buffer.from([0x4d, 0x5a, 0x90, 0x00]), crypto.randomBytes(64)]);
  const exeRes = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'application/octet-stream' }),
    body: fakeExe,
  });
  assert.equal(exeRes.status, 400);

  // 2f. Oversized JPEG (> 128 KiB) rejected with 413 Payload Too Large and leaves 0 objects in S3
  const oversizedJpeg = makeSyntheticJpeg(140 * 1024);
  const oversizeRes = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: oversizedJpeg,
  });
  assert.equal(oversizeRes.status, 413);

  // Confirm ZERO objects were stored in S3 for any of the failed uploads
  assert.equal(s3Server.listKeys(bucket).length, 0, 'failed/rejected uploads must leave 0 objects in S3');

  // 2g. Category mismatch: uploading WAV audio then claiming type='photo' rejected and orphaned S3 object deleted
  const smallWav = makeSyntheticWav(2048);
  const wavUpload = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'audio/wav' }),
    body: smallWav,
  });
  assert.equal(wavUpload.status, 201);
  assert.equal(s3Server.listKeys(bucket).length, 1);

  const mismatchRes = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      type: 'photo',
      title: 'Wrong Category',
      uploadToken: wavUpload.body.data.uploadToken,
    }),
  });
  assert.equal(mismatchRes.status, 400);
  assert.equal(s3Server.listKeys(bucket).length, 0, 'mismatched media upload object must be cleaned up');

  // 2h. Ciphertext tamper detection: corrupting 1 byte in S3 breaks authenticated decryption
  const validJpeg = makeSyntheticJpeg(10 * 1024);
  const up = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: validJpeg,
  });
  assert.equal(up.status, 201);
  const created = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'application/json' }),
    body: JSON.stringify({ type: 'photo', title: 'Tamper Target', uploadToken: up.body.data.uploadToken }),
  });
  assert.equal(created.status, 201);

  const [storedKey] = s3Server.listKeys(bucket);
  // Corrupt a byte deep inside the encrypted frame payload
  const storedObj = s3Server.getObject(bucket, storedKey);
  s3Server.corruptByte(bucket, storedKey, storedObj.body.length - 5);

  const opened = await stack.evidence.useCases.openAuthorizedDownload(created.body.data.id, { userId });
  await assert.rejects(async () => {
    for await (const _chunk of opened.stream) {
      // consume stream to trigger GCM auth tag failure
    }
  }, /unable to authenticate|unsupported state|truncated|corrupted|integrity/i);
});

// ---------------------------------------------------------------------------
// 3. Short-lived download token expiration, expired upload grant cleanup, and
//    PostgreSQL migration + repository SQL contract verification
// ---------------------------------------------------------------------------
test('Evidence Storage 3: expires short-lived download tokens, cleans up expired upload grants & orphaned S3 objects, and validates Postgres schema', async (t) => {
  // Verify immutable migration 002 adds checksum/metadata columns & expiry index
  const migration002 = EVIDENCE_MIGRATIONS.find((m) => m.version === '002_add_evidence_file_metadata');
  assert.ok(migration002, 'migration 002_add_evidence_file_metadata must exist');
  assert.match(migration002.upSql, /sha256_checksum\s+TEXT/i);
  assert.match(migration002.upSql, /file_size_bytes\s+BIGINT/i);
  assert.match(migration002.upSql, /idx_evidence_upload_grants_expires_at/i);

  // Verify PostgresEvidenceRepository.deleteExpiredUploadGrants uses parameterized DELETE ... RETURNING
  const capturedQueries = [];
  const fakePg = {
    async query(sql, params) {
      capturedQueries.push({ sql, params });
      return { rowCount: 0, rows: [] };
    },
    async withTransaction(fn) {
      return fn(this);
    },
    ping: async () => true,
    close: async () => {},
  };
  const pgRepo = new PostgresEvidenceRepository(fakePg);
  await pgRepo.deleteExpiredUploadGrants(Date.parse('2026-12-14T20:00:00.000Z'), 50);
  assert.match(capturedQueries[0].sql, /DELETE FROM evidence_upload_grants/i);
  assert.match(capturedQueries[0].sql, /expires_at <= \$1::timestamptz/i);
  assert.equal(capturedQueries[0].params[1], 50);

  const clock = createControlledClock('2026-12-14T20:00:00.000Z');
  const memStorage = new InMemoryObjectStorage();
  const stack = await createEvidenceStack({
    clock,
    storage: memStorage,
    uploadGrantTtlSeconds: 120,
    downloadTokenTtlSeconds: 30,
  });
  t.after(() => stack.stop());

  const userId = crypto.randomUUID();

  // Upload and commit 2 files (photo + audio) to verify token scoping & expiry
  const jpgBytes = makeSyntheticJpeg(8 * 1024);
  const jpgUp = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: jpgBytes,
  });
  assert.equal(jpgUp.status, 201);
  const jpgRec = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'application/json' }),
    body: JSON.stringify({ type: 'photo', title: 'Expiring Grant Photo', uploadToken: jpgUp.body.data.uploadToken }),
  });
  assert.equal(jpgRec.status, 201);

  const wavBytes = makeSyntheticWav(8 * 1024);
  const wavUp = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'audio/wav' }),
    body: wavBytes,
  });
  assert.equal(wavUp.status, 201);
  const wavRec = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'application/json' }),
    body: JSON.stringify({ type: 'audio', title: 'Second File', uploadToken: wavUp.body.data.uploadToken }),
  });
  assert.equal(wavRec.status, 201);

  // Issue 30-second download grant for photo
  const grant = await jsonFetch(`${stack.gwBase}/evidence/${jpgRec.body.data.id}/download-grant`, {
    method: 'POST',
    headers: stack.authHeaders(userId),
  });
  assert.equal(grant.status, 200);
  const token = grant.body.data.downloadToken;

  // Token for photo cannot download audio (403)
  const wrongItemRes = await jsonFetch(
    `${stack.gwBase}/evidence/${wavRec.body.data.id}/download?token=${encodeURIComponent(token)}`
  );
  assert.equal(wrongItemRes.status, 403);

  // Forged token rejected (403)
  const forgedRes = await jsonFetch(
    `${stack.gwBase}/evidence/${jpgRec.body.data.id}/download?token=${encodeURIComponent(token.slice(0, -4) + 'AAAA')}`
  );
  assert.equal(forgedRes.status, 403);

  // Valid at T + 15s -> 200 byte-identical
  clock.advanceSeconds(15);
  const validDl = await fetch(`${stack.gwOrigin}${grant.body.data.downloadUrl}`);
  assert.equal(validDl.status, 200);
  assert.equal(Buffer.compare(Buffer.from(await validDl.arrayBuffer()), jpgBytes), 0);

  // Expired at T + 31s -> 410 Gone
  clock.advanceSeconds(16);
  const expiredDl = await jsonFetch(`${stack.gwOrigin}${grant.body.data.downloadUrl}`);
  assert.equal(expiredDl.status, 410);
  assert.equal(expiredDl.body.code, 'GONE');

  // Upload 2 abandoned/unclaimed files -> will expire at T + 120s
  const abandoned1 = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: makeSyntheticJpeg(4 * 1024),
  });
  const abandoned2 = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'audio/wav' }),
    body: makeSyntheticWav(4 * 1024),
  });
  assert.equal(abandoned1.status, 201);
  assert.equal(abandoned2.status, 201);
  assert.equal(memStorage.listKeys().length, 4); // 2 committed + 2 abandoned

  // Advance clock 90s and upload 1 fresh grant that should NOT be cleaned up yet
  clock.advanceSeconds(90);
  const freshUpload = await jsonFetch(`${stack.gwBase}/evidence/upload`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'image/jpeg' }),
    body: makeSyntheticJpeg(4 * 1024),
  });
  assert.equal(freshUpload.status, 201);
  assert.equal(memStorage.listKeys().length, 5);

  // Advance clock 35s (abandoned1 & abandoned2 expired 5s ago; freshUpload still has 85s left)
  clock.advanceSeconds(35);

  // Consuming an expired uploadToken must fail with 400
  const expiredClaim = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      type: 'photo',
      title: 'Too Late',
      uploadToken: abandoned1.body.data.uploadToken,
    }),
  });
  assert.equal(expiredClaim.status, 400);

  // Trigger cleanup via internal endpoint (and verify external gateway blocks /internal/*)
  const extBlocked = await jsonFetch(`${stack.gwBase}/internal/v1/grants/cleanup`, {
    method: 'POST',
    headers: stack.authHeaders(userId),
  });
  assert.equal(extBlocked.status, 403);

  const cleanupRes = await jsonFetch(`${stack.evBase}/internal/v1/grants/cleanup`, {
    method: 'POST',
    headers: { 'x-saferoam-internal-token': INTERNAL_SECRET },
  });
  assert.equal(cleanupRes.status, 200);
  assert.deepEqual(cleanupRes.body.data, {
    cleanedGrants: 2,
    deletedObjects: 2,
    failedObjectDeletions: 0,
  });

  // Only the 2 committed records + 1 fresh unexpired grant remain in object storage
  assert.equal(memStorage.listKeys().length, 3);

  // The fresh unexpired grant can still be claimed and downloaded
  const freshCommit = await jsonFetch(`${stack.gwBase}/evidence`, {
    method: 'POST',
    headers: stack.authHeaders(userId, { 'content-type': 'application/json' }),
    body: JSON.stringify({
      type: 'photo',
      title: 'Fresh Upload',
      uploadToken: freshUpload.body.data.uploadToken,
    }),
  });
  assert.equal(freshCommit.status, 201);

  // Second cleanup run is idempotent (0 grants left to clean)
  const secondCleanup = await stack.evidence.cleanupWorker.runOnce();
  assert.equal(secondCleanup.cleanedGrants, 0);
  assert.equal(secondCleanup.deletedObjects, 0);
});
