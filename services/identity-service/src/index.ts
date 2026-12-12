import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createIdentityApp } from './app.js';
import { PostgresIdentityRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL);
    const app = createIdentityApp({
      db,
      repository: new PostgresIdentityRepository(db),
      outbox: new PostgresOutboxStore(db),
    });
    app.start();
    return;
  }

  const app = createIdentityApp();
  app.start();
}

void bootstrap();
