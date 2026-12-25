import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createJourneyApp } from './app.js';
import { PostgresJourneyRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL, {
      applicationName: 'journey-service',
    });
    const app = createJourneyApp({
      db,
      repository: new PostgresJourneyRepository(db),
      outbox: new PostgresOutboxStore(db, { supportsRetryMetadata: true }),
    });
    app.start();
    return;
  }

  const app = createJourneyApp();
  app.start();
}

void bootstrap().catch((err) => {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'journey-service',
      msg: 'Fatal startup error',
      error: err instanceof Error ? err.message : String(err),
    })}\n`
  );
  process.exit(1);
});
