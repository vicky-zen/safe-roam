import { createPostgresExecutor, MigrationRunner } from '@saferoam/contracts';
import { IDENTITY_MIGRATIONS } from './infrastructure/migrations.js';

async function main() {
  const dbUrl = process.env.DATABASE_URL ?? '';
  const db = await createPostgresExecutor(dbUrl);
  try {
    const runner = new MigrationRunner('identity-service', db, IDENTITY_MIGRATIONS);
    const report = await runner.run();
    process.stdout.write(`${JSON.stringify({ level: 'info', msg: 'Migrations completed', ...report })}\n`);
  } finally {
    await db.close();
  }
}

void main().catch((err) => {
  process.stderr.write(`${JSON.stringify({ level: 'error', msg: 'Migration failed', error: String(err) })}\n`);
  process.exit(1);
});
