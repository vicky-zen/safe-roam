import type { MigrationInterface, QueryRunner } from 'typeorm';

export class EnforceEncryptedTelemetry1810000000000 implements MigrationInterface {
  name = 'EnforceEncryptedTelemetry1810000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ count: pingCount }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "location_pings" WHERE "encryptedLocation" IS NULL`);
    const [{ count: routeCount }] = await queryRunner.query(`SELECT COUNT(*)::int AS count FROM "routes" WHERE "encryptedEndpoints" IS NULL`);
    if (Number(pingCount) > 0 || Number(routeCount) > 0) {
      throw new Error('Encrypted telemetry backfill is incomplete. Run pnpm --filter @saferoam/api telemetry:backfill before this migration.');
    }

    await queryRunner.query(`ALTER TABLE "location_pings" ALTER COLUMN "lat" DROP NOT NULL, ALTER COLUMN "lng" DROP NOT NULL`);
    await queryRunner.query(`UPDATE "location_pings" SET "lat" = NULL, "lng" = NULL, "speed" = NULL, "accuracy" = NULL, "heading" = NULL, "metadata" = NULL`);
    await queryRunner.query(`ALTER TABLE "location_pings" ALTER COLUMN "encryptedLocation" SET NOT NULL`);

    await queryRunner.query(`ALTER TABLE "routes" ALTER COLUMN "originLat" DROP NOT NULL, ALTER COLUMN "originLng" DROP NOT NULL, ALTER COLUMN "destLat" DROP NOT NULL, ALTER COLUMN "destLng" DROP NOT NULL`);
    await queryRunner.query(`UPDATE "routes" SET "originLat" = NULL, "originLng" = NULL, "originAddress" = NULL, "destLat" = NULL, "destLng" = NULL, "destAddress" = NULL, "routePolyline" = NULL`);
    await queryRunner.query(`ALTER TABLE "routes" ALTER COLUMN "encryptedEndpoints" SET NOT NULL`);
    await queryRunner.query(`UPDATE "travel_sessions" SET "originLat" = NULL, "originLng" = NULL`);
  }

  public async down(): Promise<void> {
    throw new Error('Encrypted telemetry enforcement is forward-only; restore from a pre-migration backup to roll back.');
  }
}
