import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createCommunityApp } from './app.js';
import { PostgresCommunityRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL);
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

void bootstrap();
