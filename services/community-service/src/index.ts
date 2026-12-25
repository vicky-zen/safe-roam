import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createCommunityApp } from './app.js';
import { PostgresCommunityRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL, {
      applicationName: 'community-service',
    });
    const app = createCommunityApp({
      db,
      repository: new PostgresCommunityRepository(db),
      outbox: new PostgresOutboxStore(db),
    });
    app.start();
    return;
  }

  const app = createCommunityApp();
  app.start();
}

void bootstrap().catch((err) => {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'community-service',
      msg: 'Fatal startup error',
      error: err instanceof Error ? err.message : String(err),
    })}\n`
  );
  process.exit(1);
});
