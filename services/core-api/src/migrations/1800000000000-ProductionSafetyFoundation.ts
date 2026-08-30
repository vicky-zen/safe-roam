import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProductionSafetyFoundation1800000000000 implements MigrationInterface {
  name = 'ProductionSafetyFoundation1800000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "refresh_tokens" ADD COLUMN IF NOT EXISTS "isDuress" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`ALTER TABLE "trusted_contacts" ADD COLUMN IF NOT EXISTS "fcmToken" text`);
    await queryRunner.query(`ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "passwordResetTokenHash" text`);
    await queryRunner.query(`ALTER TABLE "admin_users" ADD COLUMN IF NOT EXISTS "passwordResetExpiresAt" timestamptz`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_admin_password_reset_token" ON "admin_users" ("passwordResetTokenHash") WHERE "passwordResetTokenHash" IS NOT NULL`);
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await queryRunner.query(`ALTER TABLE "travel_sessions" ADD COLUMN IF NOT EXISTS "shareTokenHash" text`);
    await queryRunner.query(`ALTER TABLE "travel_sessions" ADD COLUMN IF NOT EXISTS "knownStopLearned" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`UPDATE "travel_sessions" SET "shareTokenHash" = encode(digest("shareToken", 'sha256'), 'hex') WHERE "shareToken" IS NOT NULL AND "shareTokenHash" IS NULL`);
    await queryRunner.query(`UPDATE "travel_sessions" SET "shareToken" = NULL WHERE "shareTokenHash" IS NOT NULL`);
    await queryRunner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_session_share_token_hash" ON "travel_sessions" ("shareTokenHash") WHERE "shareTokenHash" IS NOT NULL`);
    await queryRunner.query(`CREATE TABLE IF NOT EXISTS "contact_response_grants" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "tokenHash" text NOT NULL UNIQUE,
      "alertId" uuid NOT NULL REFERENCES "alerts"("id") ON DELETE CASCADE,
      "sessionId" uuid NOT NULL REFERENCES "travel_sessions"("id") ON DELETE CASCADE,
      "contactId" uuid NOT NULL REFERENCES "trusted_contacts"("id") ON DELETE CASCADE,
      "expiresAt" timestamptz NOT NULL,
      "usedAt" timestamptz,
      "revokedAt" timestamptz,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_contact_grant_alert" ON "contact_response_grants" ("alertId")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_contact_grant_session" ON "contact_response_grants" ("sessionId")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_contact_grant_contact" ON "contact_response_grants" ("contactId")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_contact_grant_expiry" ON "contact_response_grants" ("expiresAt")`);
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
