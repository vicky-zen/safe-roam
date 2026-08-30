import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Scheduled check-ins are user safety alerts even when no journey is active.
 * Keep the journey relation optional while preserving cascading cleanup when
 * a journey-backed alert does have a session.
 */
export class StandaloneCheckinAlerts1820000000000 implements MigrationInterface {
  name = 'StandaloneCheckinAlerts1820000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "alerts" ALTER COLUMN "sessionId" DROP NOT NULL`);
    await queryRunner.query(`ALTER TABLE "contact_response_grants" ALTER COLUMN "sessionId" DROP NOT NULL`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_checkin_status_deadline" ON "scheduled_checkins" ("status", "deadline")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_checkin_status_deadline"`);
    await queryRunner.query(`DELETE FROM "contact_response_grants" WHERE "sessionId" IS NULL`);
    await queryRunner.query(`DELETE FROM "alerts" WHERE "sessionId" IS NULL`);
    await queryRunner.query(`ALTER TABLE "contact_response_grants" ALTER COLUMN "sessionId" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "alerts" ALTER COLUMN "sessionId" SET NOT NULL`);
  }
}
