import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createEvidenceApp } from './app.js';
import { PostgresEvidenceRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL);
    const app = createEvidenceApp({
      db,
      repository: new PostgresEvidenceRepository(db),
      outbox: new PostgresOutboxStore(db),
    });
    app.start();
    return;
  }

  const app = createEvidenceApp();
  app.start();
}

void bootstrap();
