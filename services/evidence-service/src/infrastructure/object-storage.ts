import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  S3Client,
  type S3ClientConfig,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { NotFoundError } from '@saferoam/contracts';

export interface PutObjectStreamOptions {
  readonly contentType?: string;
  readonly metadata?: Record<string, string>;
  readonly signal?: AbortSignal;
}

export interface PutObjectResult {
  readonly etag: string | null;
}

export interface GetObjectStreamResult {
  readonly stream: Readable;
  readonly contentLength: number | null;
  readonly etag: string | null;
}

export interface HeadObjectResult {
  readonly exists: boolean;
  readonly contentLength: number | null;
}

export interface ObjectStorage {
  putObjectStream(key: string, body: Readable, options?: PutObjectStreamOptions): Promise<PutObjectResult>;
  getObjectStream(key: string): Promise<GetObjectStreamResult>;
  deleteObject(key: string): Promise<void>;
  headObject(key: string): Promise<HeadObjectResult>;
  ensureBucket?(): Promise<void>;
  ping?(): Promise<boolean>;
}

export interface S3ObjectStorageConfig {
  readonly bucket: string;
  readonly region: string;
  readonly endpoint?: string;
  readonly accessKeyId?: string;
  readonly secretAccessKey?: string;
  readonly forcePathStyle?: boolean;
  readonly serverSideEncryption?: 'AES256' | 'aws:kms' | null;
}

function isS3NotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as {
    name?: string;
    Code?: string;
    code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  const code = candidate.Code ?? candidate.code ?? candidate.name ?? '';
  return (
    code === 'NoSuchKey' ||
    code === 'NotFound' ||
    code === 'NoSuchBucket' ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

function toNodeReadable(body: unknown): Readable {
  if (body instanceof Readable) {
    return body;
  }
  if (body && typeof (body as { transformToWebStream?: () => ReadableStream }).transformToWebStream === 'function') {
    const webStream = (body as { transformToWebStream: () => ReadableStream }).transformToWebStream();
    return Readable.fromWeb(webStream as never);
  }
  if (body && typeof (body as AsyncIterable<Uint8Array>)[Symbol.asyncIterator] === 'function') {
    return Readable.from(body as AsyncIterable<Uint8Array>);
  }
  throw new Error('Unsupported S3 GetObject response body stream.');
}

export function resolveS3ConfigFromEnv(env: NodeJS.ProcessEnv = process.env): S3ObjectStorageConfig | null {
  const bucket = env.S3_BUCKET_NAME?.trim();
  if (!bucket) return null;

  const endpoint = env.S3_ENDPOINT?.trim() || undefined;
  const region = env.AWS_REGION?.trim() || 'us-east-1';
  const accessKeyId = env.AWS_ACCESS_KEY_ID?.trim() || undefined;
  const secretAccessKey = env.AWS_SECRET_ACCESS_KEY?.trim() || undefined;
  const forcePathStyle =
    env.S3_FORCE_PATH_STYLE !== undefined
      ? env.S3_FORCE_PATH_STYLE.toLowerCase() === 'true'
      : Boolean(endpoint);

  const rawSse = env.S3_SSE_ALGORITHM?.trim();
  let serverSideEncryption: 'AES256' | 'aws:kms' | null = null;
  if (rawSse === 'AES256' || rawSse === 'aws:kms') {
    serverSideEncryption = rawSse;
  } else if (!endpoint && rawSse !== 'none') {
    // Enable S3-managed SSE-S3 in addition to client-side AES-256-GCM when targeting AWS S3 directly
    serverSideEncryption = 'AES256';
  }

  return {
    bucket,
    region,
    endpoint,
    accessKeyId,
    secretAccessKey,
    forcePathStyle,
    serverSideEncryption,
  };
}

export class S3ObjectStorage implements ObjectStorage {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly serverSideEncryption: 'AES256' | 'aws:kms' | null;

  constructor(config: S3ObjectStorageConfig) {
    if (!config.bucket || !config.bucket.trim()) {
      throw new Error('S3ObjectStorage requires a non-empty bucket name.');
    }
    this.bucket = config.bucket.trim();
    this.serverSideEncryption = config.serverSideEncryption ?? null;

    const clientConfig: S3ClientConfig = {
      region: config.region || 'us-east-1',
      forcePathStyle: config.forcePathStyle ?? Boolean(config.endpoint),
    };
    if (config.endpoint) {
      clientConfig.endpoint = config.endpoint;
    }
    if (config.accessKeyId && config.secretAccessKey) {
      clientConfig.credentials = {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      };
    }

    this.client = new S3Client(clientConfig);
  }

  public async ensureBucket(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch (err) {
      if (!isS3NotFoundError(err)) {
        throw err;
      }
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
    }
  }

  public async ping(): Promise<boolean> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
      return true;
    } catch {
      return false;
    }
  }

  public async putObjectStream(
    key: string,
    body: Readable,
    options: PutObjectStreamOptions = {}
  ): Promise<PutObjectResult> {
    const upload = new Upload({
      client: this.client,
      params: {
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: options.contentType ?? 'application/octet-stream',
        Metadata: options.metadata,
        ...(this.serverSideEncryption ? { ServerSideEncryption: this.serverSideEncryption } : {}),
      },
      partSize: 5 * 1024 * 1024,
      queueSize: 2,
      leavePartsOnError: false,
    });

    const onAbort = () => {
      void upload.abort();
    };
    if (options.signal) {
      if (options.signal.aborted) {
        await upload.abort();
        throw new Error('Object upload aborted.');
      }
      options.signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      const result = await upload.done();
      return { etag: result.ETag ?? null };
    } finally {
      options.signal?.removeEventListener('abort', onAbort);
    }
  }

  public async getObjectStream(key: string): Promise<GetObjectStreamResult> {
    try {
      const res = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
      if (!res.Body) {
        throw new NotFoundError('Stored evidence object has no readable stream.');
      }
      return {
        stream: toNodeReadable(res.Body),
        contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : null,
        etag: res.ETag ?? null,
      };
    } catch (err) {
      if (isS3NotFoundError(err)) {
        throw new NotFoundError('Stored evidence object not found.');
      }
      throw err;
    }
  }

  public async deleteObject(key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
    } catch (err) {
      if (!isS3NotFoundError(err)) {
        throw err;
      }
    }
  }

  public async headObject(key: string): Promise<HeadObjectResult> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
      return {
        exists: true,
        contentLength: typeof res.ContentLength === 'number' ? res.ContentLength : null,
      };
    } catch (err) {
      if (isS3NotFoundError(err)) {
        return { exists: false, contentLength: null };
      }
      throw err;
    }
  }
}

interface StoredMemoryObject {
  readonly data: Buffer;
  readonly contentType: string;
  readonly metadata: Record<string, string>;
  readonly etag: string;
}

/**
 * In-memory S3-compatible object store used exclusively for automated tests and local ephemeral runs
 * when S3_BUCKET_NAME is not configured.
 */
export class InMemoryObjectStorage implements ObjectStorage {
  private readonly objects = new Map<string, StoredMemoryObject>();

  public async putObjectStream(
    key: string,
    body: Readable,
    options: PutObjectStreamOptions = {}
  ): Promise<PutObjectResult> {
    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      if (options.signal?.aborted) {
        throw new Error('Object upload aborted.');
      }
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    if (options.signal?.aborted) {
      throw new Error('Object upload aborted.');
    }
    const data = Buffer.concat(chunks);
    const etag = `"${crypto.createHash('md5').update(data).digest('hex')}"`;
    this.objects.set(key, {
      data,
      contentType: options.contentType ?? 'application/octet-stream',
      metadata: { ...(options.metadata ?? {}) },
      etag,
    });
    return { etag };
  }

  public async getObjectStream(key: string): Promise<GetObjectStreamResult> {
    const obj = this.objects.get(key);
    if (!obj) {
      throw new NotFoundError('Stored evidence object not found.');
    }
    // Emit in 16 KiB slices to exercise genuine multi-chunk streaming in tests
    const data = obj.data;
    async function* generateChunks() {
      const sliceSize = 16 * 1024;
      for (let offset = 0; offset < data.length; offset += sliceSize) {
        yield data.subarray(offset, Math.min(offset + sliceSize, data.length));
      }
    }
    return {
      stream: Readable.from(generateChunks()),
      contentLength: data.length,
      etag: obj.etag,
    };
  }

  public async deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
  }

  public async headObject(key: string): Promise<HeadObjectResult> {
    const obj = this.objects.get(key);
    return obj
      ? { exists: true, contentLength: obj.data.length }
      : { exists: false, contentLength: null };
  }

  public async ping(): Promise<boolean> {
    return true;
  }

  public getRawCiphertext(key: string): Buffer | null {
    return this.objects.get(key)?.data ?? null;
  }

  public listKeys(): string[] {
    return [...this.objects.keys()];
  }
}
