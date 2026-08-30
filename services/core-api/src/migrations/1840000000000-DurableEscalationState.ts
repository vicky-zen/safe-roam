import type { MigrationInterface, QueryRunner } from 'typeorm';

export class DurableEscalationState1840000000000 implements MigrationInterface {
  name = 'DurableEscalationState1840000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "alerts" ADD COLUMN IF NOT EXISTS "escalationState" varchar(40) NOT NULL DEFAULT 'queued'`);
    await queryRunner.query(`ALTER TABLE "alerts" ADD COLUMN IF NOT EXISTS "currentPriorityLevel" smallint`);
    await queryRunner.query(`ALTER TABLE "alerts" ADD COLUMN IF NOT EXISTS "nextEscalationAt" timestamptz`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_alert_escalation_due" ON "alerts" ("status", "nextEscalationAt") WHERE "nextEscalationAt" IS NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_alert_escalation_due"`);
    await queryRunner.query(`ALTER TABLE "alerts" DROP COLUMN IF EXISTS "nextEscalationAt"`);
    await queryRunner.query(`ALTER TABLE "alerts" DROP COLUMN IF EXISTS "currentPriorityLevel"`);
    await queryRunner.query(`ALTER TABLE "alerts" DROP COLUMN IF EXISTS "escalationState"`);
  }
}
