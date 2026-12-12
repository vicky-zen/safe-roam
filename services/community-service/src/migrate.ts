import { createPostgresExecutor, MigrationRunner } from '@saferoam/contracts';
import { COMMUNITY_MIGRATIONS } from './infrastructure/migrations.js';

async function main() {
  const db = await createPostgresExecutor(process.env.DATABASE_URL ?? '');
  try {
    const runner = new MigrationRunner('community-service', db, COMMUNITY_MIGRATIONS);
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
