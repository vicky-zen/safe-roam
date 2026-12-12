import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createAlertingApp } from './app.js';
import { PostgresAlertRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL);
    const app = createAlertingApp({
      db,
      repository: new PostgresAlertRepository(db),
      outbox: new PostgresOutboxStore(db),
    });
    app.start();
    return;
  }

  const app = createAlertingApp();
  app.start();
}

void bootstrap();
