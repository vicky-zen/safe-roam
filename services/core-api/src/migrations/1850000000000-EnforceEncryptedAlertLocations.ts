import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EnforceEncryptedAlertLocations1850000000000 implements MigrationInterface {
  name = 'EnforceEncryptedAlertLocations1850000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "alerts" ADD COLUMN IF NOT EXISTS "encryptedLocation" jsonb`);
    const [{ count }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "alerts" WHERE ("lastLat" IS NOT NULL OR "lastLng" IS NOT NULL) AND "encryptedLocation" IS NULL`);
    if (Number(count) > 0) throw new Error(`Encrypted alert-location backfill incomplete: ${count} rows remain.`);
    await queryRunner.query(`UPDATE "alerts" SET "lastLat" = NULL, "lastLng" = NULL WHERE "encryptedLocation" IS NOT NULL`);
  }

  public async down(): Promise<void> {
    throw new Error('Encrypted alert locations are forward-only and cannot be restored to plaintext.');
  }
}
