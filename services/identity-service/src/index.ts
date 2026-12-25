import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createIdentityApp } from './app.js';
import { PostgresIdentityRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL, {
      applicationName: 'identity-service',
    });
    const app = createIdentityApp({
      db,
      repository: new PostgresIdentityRepository(db),
      outbox: new PostgresOutboxStore(db, { supportsRetryMetadata: true }),
    });
    app.start();
    return;
  }

  const app = createIdentityApp();
  app.start();
}

void bootstrap().catch((err) => {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'identity-service',
      msg: 'Fatal startup error',
      error: err instanceof Error ? err.message : String(err),
    })}\n`
  );
  process.exit(1);
});
