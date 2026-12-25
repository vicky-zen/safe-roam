import { createPostgresExecutor } from '@saferoam/contracts';
import { createOperationsApp } from './app.js';
import { PostgresOperationsRepository } from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL, {
      applicationName: 'operations-service',
    });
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

void bootstrap().catch((err) => {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'operations-service',
      msg: 'Fatal startup error',
      error: err instanceof Error ? err.message : String(err),
    })}\n`
  );
  process.exit(1);
});
