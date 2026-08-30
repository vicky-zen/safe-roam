import type { MigrationInterface, QueryRunner } from 'typeorm';

export class IdempotentPingIngestion1830000000000 implements MigrationInterface {
  name = 'IdempotentPingIngestion1830000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "location_pings" ADD COLUMN IF NOT EXISTS "idempotencyKey" text`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_ping_idempotency" ON "location_pings" ("idempotencyKey") WHERE "idempotencyKey" IS NOT NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_ping_idempotency"`);
    await queryRunner.query(`ALTER TABLE "location_pings" DROP COLUMN IF EXISTS "idempotencyKey"`);
  }
}
