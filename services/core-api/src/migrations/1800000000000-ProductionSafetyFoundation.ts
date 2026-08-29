import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProductionSafetyFoundation1800000000000 implements MigrationInterface {
  name = 'ProductionSafetyFoundation1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "isDuress" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "trusted_contacts" ADD COLUMN IF NOT EXISTS "fcmToken" text`);
    await queryRunner.query(`ALTER TABLE "location_pings" ADD COLUMN IF NOT EXISTS "encryptedLocation" jsonb`);
    await queryRunner.query(`ALTER TABLE "routes" ADD COLUMN IF NOT EXISTS "encryptedEndpoints" jsonb`);
    await queryRunner.query(`ALTER TABLE "evidence_entries" ADD COLUMN IF NOT EXISTS "encryptionAuthTag" text`);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "alert_queue" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "alertId" uuid NOT NULL REFERENCES "alerts"("id") ON DELETE CASCADE,
        "contactId" uuid REFERENCES "trusted_contacts"("id") ON DELETE CASCADE,
        "channel" varchar(16) NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'pending'
          CHECK ("status" IN ('pending','processing','retrying','delivered','dead_letter','cancelled')),
        "attempts" smallint NOT NULL DEFAULT 0,
        "maxAttempts" smallint NOT NULL DEFAULT 5,
        "payload" jsonb NOT NULL,
        "providerMessageId" text,
        "lastError" text,
        "idempotencyKey" text NOT NULL UNIQUE,
        "nextAttemptAt" timestamptz NOT NULL DEFAULT NOW(),
        "lockedAt" timestamptz,
        "lockedBy" text,
        "deliveredAt" timestamptz,
        "createdAt" timestamptz NOT NULL DEFAULT NOW(),
        "updatedAt" timestamptz NOT NULL DEFAULT NOW()
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_alert_queue_claim" ON "alert_queue" ("status", "nextAttemptAt")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_alert_queue_alert" ON "alert_queue" ("alertId")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_alert_queue_contact" ON "alert_queue" ("contactId")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "alert_queue"`);
    await queryRunner.query(`ALTER TABLE "evidence_entries" DROP COLUMN IF EXISTS "encryptionAuthTag"`);
    await queryRunner.query(`ALTER TABLE "routes" DROP COLUMN IF EXISTS "encryptedEndpoints"`);
    await queryRunner.query(`ALTER TABLE "location_pings" DROP COLUMN IF EXISTS "encryptedLocation"`);
    await queryRunner.query(`ALTER TABLE "trusted_contacts" DROP COLUMN IF EXISTS "fcmToken"`);
    await queryRunner.query(`ALTER TABLE "refresh_tokens" DROP COLUMN IF EXISTS "isDuress"`);
  }
}
