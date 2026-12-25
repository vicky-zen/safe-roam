import { createPostgresExecutor, PostgresOutboxStore } from '@saferoam/contracts';
import { createAlertingApp } from './app.js';
import {
  PostgresAlertDeliveryRepository,
  PostgresAlertRepository,
  PostgresDeadLetterRepository,
  PostgresEscalationPolicyRepository,
} from './infrastructure/repositories.js';

async function bootstrap() {
  if (process.env.DATABASE_URL) {
    const db = await createPostgresExecutor(process.env.DATABASE_URL, {
      applicationName: 'alerting-service',
    });
    const app = createAlertingApp({
      db,
      repository: new PostgresAlertRepository(db),
      deliveryRepository: new PostgresAlertDeliveryRepository(db),
      policyRepository: new PostgresEscalationPolicyRepository(db),
      outbox: new PostgresOutboxStore(db, { supportsRetryMetadata: true }),
      deadLetters: new PostgresDeadLetterRepository(db),
    });
    app.start();
    return;
  }

  const app = createAlertingApp();
  app.start();
}

void bootstrap().catch((err) => {
  process.stderr.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: 'error',
      service: 'alerting-service',
      msg: 'Fatal startup error',
      error: err instanceof Error ? err.message : String(err),
    })}\n`
  );
  process.exit(1);
});
