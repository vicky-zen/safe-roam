import {
  createPostgresExecutor,
  PostgresOutboxStore,
  resolveAes256KeyBase64,
  resolveInternalServiceSecret,
} from '@saferoam/contracts';
import { createEvidenceApp } from './app.js';
import {
  InMemoryObjectStorage,
  resolveS3ConfigFromEnv,
  S3ObjectStorage,
  type ObjectStorage,
} from './infrastructure/object-storage.js';
import { PostgresPqcKeyStore } from './infrastructure/pqc-key-store.js';
import { PostgresEvidenceRepository } from './infrastructure/repositories.js';

async function resolveStorage(): Promise<ObjectStorage> {
  const s3Config = resolveS3ConfigFromEnv(process.env);
  if (s3Config) {
    const s3 = new S3ObjectStorage(s3Config);
    if (process.env.S3_AUTO_CREATE_BUCKET === 'true') {
      await s3.ensureBucket();
    }
    return s3;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'Missing required object storage configuration S3_BUCKET_NAME in production environment.'
    );
  }

  return new InMemoryObjectStorage();
}

async function bootstrap() {
  // Validate cryptographic secrets before external storage/database connections
  const vaultKey = resolveAes256KeyBase64('DATA_ENCRYPTION_KEY_BASE64');
  const internalAuthSecret = resolveInternalServiceSecret();
  const storage = await resolveStorage();

  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL, {
      applicationName: 'evidence-service',
    });
    const app = createEvidenceApp({
      db,
      vaultKey,
      internalAuthSecret,
      storage,
      repository: new PostgresEvidenceRepository(db),
      pqcKeyStore: new PostgresPqcKeyStore(db),
      outbox: new PostgresOutboxStore(db),
    });
    app.start();
    return;
  }

  const app = createEvidenceApp({ vaultKey, internalAuthSecret, storage });
  app.start();
}

void bootstrap().catch((err) => {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'evidence-service',
      msg: 'Fatal startup error',
      error: err instanceof Error ? err.message : String(err),
    })}\n`
  );
  process.exit(1);
});
