import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl as getS3SignedUrl } from '@aws-sdk/s3-request-presigner';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { makeHttpError } from '../types/common/index.js';

// Configuration
const S3_BUCKET = process.env['S3_BUCKET_NAME'];
const AWS_REGION = process.env['AWS_REGION'] || 'us-east-1';
const AWS_KEY = process.env['AWS_ACCESS_KEY_ID'];
const AWS_SECRET = process.env['AWS_SECRET_ACCESS_KEY'];

const isS3Enabled = !!(S3_BUCKET && AWS_KEY && AWS_SECRET);

let s3Client: S3Client | null = null;
if (isS3Enabled) {
  s3Client = new S3Client({
    region: AWS_REGION,
    credentials: {
      accessKeyId: AWS_KEY!,
      secretAccessKey: AWS_SECRET!,
    },
  });
  logger.info('[storage] AWS S3 storage initialized successfully.');
} else {
  logger.info('[storage] S3 credentials missing. Using local filesystem storage.');
}

const LOCAL_UPLOAD_DIR = path.resolve(__dirname, '../../public/uploads');
if (!fs.existsSync(LOCAL_UPLOAD_DIR)) {
  fs.mkdirSync(LOCAL_UPLOAD_DIR, { recursive: true });
}

/**
 * Simulates a virus scan check on a file buffer
 */
export async function scanForViruses(buffer: Buffer, filename: string): Promise<boolean> {
  logger.debug(`[storage] Running virus scan check on file: ${filename} (size: ${buffer.length})...`);
  
  // Real implementation would invoke ClamAV daemon or an API like VirusTotal.
  // Mock check: Reject files with "malware" in their name or specific signature
  if (filename.toLowerCase().includes('malware') || filename.toLowerCase().includes('eicar')) {
    return false;
  }
  
  // Simulated scan delay
  await new Promise((resolve) => setTimeout(resolve, 300));
  return true;
}

/**
 * Upload file to storage provider (S3 or Local)
 */
export async function uploadFile(
  fileBuffer: Buffer,
  originalName: string,
  mimeType: string
): Promise<{ key: string; url: string }> {
  // 1. Virus Scanning Hook
  const isClean = await scanForViruses(fileBuffer, originalName);
  if (!isClean) {
    throw makeHttpError(400, 'Security Threat Detected: File rejected by virus scanner.');
  }

  const fileExt = path.extname(originalName);
  const uniqueId = crypto.randomUUID();
  const key = `${uniqueId}${fileExt}`;

  // 2. Upload to S3 if configured
  if (isS3Enabled && s3Client) {
    try {
      const command = new PutObjectCommand({
        Bucket: S3_BUCKET,
        Key: key,
        Body: fileBuffer,
        ContentType: mimeType,
      });
      await s3Client.send(command);
      const url = `https://${S3_BUCKET}.s3.${AWS_REGION}.amazonaws.com/${key}`;
      return { key, url };
    } catch (err: any) {
      logger.error(err, '[storage] S3 Upload failed, falling back to local storage');
    }
  }

  // 3. Fallback to Local Storage
  const localFilePath = path.join(LOCAL_UPLOAD_DIR, key);
  await fs.promises.writeFile(localFilePath, fileBuffer);
  const url = `${env.FRONTEND_URL || 'http://localhost:4000'}/uploads/${key}`;
  return { key, url };
}

/**
 * Generates a secure presigned access URL for a file
 */
export async function getSignedUrl(key: string, expirySeconds = 3600): Promise<string> {
  if (isS3Enabled && s3Client) {
    try {
      const command = new GetObjectCommand({
        Bucket: S3_BUCKET,
        Key: key,
      });
      return await getS3SignedUrl(s3Client, command, { expiresIn: expirySeconds });
    } catch (err: any) {
      logger.error(err, '[storage] S3 Presigned URL generation failed');
    }
  }

  // Fallback local URL
  return `${env.FRONTEND_URL || 'http://localhost:4000'}/uploads/${key}`;
}
