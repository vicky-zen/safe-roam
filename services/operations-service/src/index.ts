import { createPostgresExecutor } from '@saferoam/contracts';
import { createOperationsApp } from './app.js';
import { PostgresOperationsRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL);
    const app = createOperationsApp({
      db,
      repository: new PostgresOperationsRepository(db),
    });
    app.start();
    return;
  }

  const app = createOperationsApp();
  app.start();
}

void bootstrap();
