import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { env } from '../config/env.js';
import { decryptBytes, encryptBytes, type EncryptedEnvelope } from './encryption.service.js';

const bucket = process.env['S3_BUCKET_NAME'];
const region = process.env['AWS_REGION'] ?? 'ap-south-1';
const accessKeyId = process.env['AWS_ACCESS_KEY_ID'];
const secretAccessKey = process.env['AWS_SECRET_ACCESS_KEY'];
const endpoint = process.env['S3_ENDPOINT'];

const objectStorageConfigured = !!(bucket && accessKeyId && secretAccessKey);
if (env.NODE_ENV === 'production' && !objectStorageConfigured) {
  throw new Error('Production evidence storage requires S3_BUCKET_NAME, AWS_ACCESS_KEY_ID, and AWS_SECRET_ACCESS_KEY.');
}

const client = objectStorageConfigured ? new S3Client({
  region,
  endpoint,
  forcePathStyle: !!endpoint,
  credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! },
}) : null;

const localEncryptedDir = path.resolve(__dirname, '../../private/evidence');

async function persistEncryptedObject(key: string, payload: Buffer, mimeType: string): Promise<void> {
  if (client && bucket) {
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: payload,
      ContentType: 'application/vnd.saferoam.encrypted+json',
      Metadata: { originalMimeType: mimeType },
    }));
    return;
  }
  await fs.promises.mkdir(localEncryptedDir, { recursive: true });
  await fs.promises.writeFile(path.join(localEncryptedDir, key), payload, { flag: 'wx' });
}

async function readEncryptedObject(key: string): Promise<Buffer> {
  if (!/^[a-f0-9-]+\.srfenc$/i.test(key)) throw new Error('Invalid evidence object key.');
  if (client && bucket) {
    const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if (!response.Body) throw new Error('Evidence object body is missing.');
    return Buffer.from(await response.Body.transformToByteArray());
  }
  return fs.promises.readFile(path.join(localEncryptedDir, key));
}

export async function uploadFile(
  plaintext: Buffer,
  _originalName: string,
  mimeType: string
): Promise<{ key: string; url: string }> {
  const key = `${crypto.randomUUID()}.srfenc`;
  const envelope = encryptBytes(plaintext);
  await persistEncryptedObject(key, Buffer.from(JSON.stringify(envelope), 'utf8'), mimeType);
  return { key, url: key };
}

export async function downloadFile(key: string): Promise<Buffer> {
  const serialized = await readEncryptedObject(key);
  const envelope = JSON.parse(serialized.toString('utf8')) as EncryptedEnvelope;
  return decryptBytes(envelope);
}

export async function deleteFile(key: string): Promise<void> {
  if (!/^[a-f0-9-]+\.srfenc$/i.test(key)) throw new Error('Invalid evidence object key.');
  if (client && bucket) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    return;
  }
  await fs.promises.unlink(path.join(localEncryptedDir, key)).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
}
