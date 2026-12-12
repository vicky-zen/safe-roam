import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createJourneyApp } from './app.js';
import { PostgresJourneyRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL);
    const app = createJourneyApp({
      db,
      repository: new PostgresJourneyRepository(db),
      outbox: new PostgresOutboxStore(db),
    });
    app.start();
    return;
  }

  const app = createJourneyApp();
  app.start();
}

void bootstrap();
