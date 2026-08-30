import 'reflect-metadata';
import { MoreThan } from 'typeorm';
import { AppDataSource } from '../config/data-source.js';
import { LocationPing } from '../entities/LocationPing.js';
import { Route } from '../entities/Route.js';
import { Alert } from '../entities/Alert.js';
import {
  decryptPingTelemetry,
  decryptRouteTelemetry,
  encryptPingTelemetry,
  encryptRouteTelemetry,
  decryptAlertLocation,
  encryptAlertLocation,
} from '../services/location-encryption.service.js';

const BATCH_SIZE = 500;

async function main(): Promise<void> {
  AppDataSource.setOptions({ synchronize: false, migrationsRun: false });
  await AppDataSource.initialize();
  const runner = AppDataSource.createQueryRunner();
  await runner.query(`ALTER TABLE "location_pings" ADD COLUMN IF NOT EXISTS "encryptedLocation" jsonb`);
  await runner.query(`ALTER TABLE "routes" ADD COLUMN IF NOT EXISTS "encryptedEndpoints" jsonb`);
  await runner.query(`ALTER TABLE "alerts" ADD COLUMN IF NOT EXISTS "encryptedLocation" jsonb`);

  let lastPingId = 0;
  let pingCount = 0;
  for (;;) {
    const rows = await AppDataSource.getRepository(LocationPing).createQueryBuilder('ping')
      .addSelect(['ping.lat', 'ping.lng', 'ping.speed', 'ping.accuracy', 'ping.heading', 'ping.metadata'])
      .where({ id: MoreThan(lastPingId) })
      .andWhere('ping.encryptedLocation IS NULL')
      .orderBy('ping.id', 'ASC').take(BATCH_SIZE).getMany();
    if (rows.length === 0) break;
    await AppDataSource.transaction(async (manager) => {
      for (const ping of rows) {
        const plaintext = decryptPingTelemetry(ping);
        ping.encryptedLocation = encryptPingTelemetry(plaintext);
        const verified = decryptPingTelemetry(ping);
        if (JSON.stringify(verified) !== JSON.stringify(plaintext)) throw new Error(`Ping ${ping.id} encryption verification failed.`);
        await manager.getRepository(LocationPing).update({ id: ping.id }, { encryptedLocation: ping.encryptedLocation });
      }
    });
    lastPingId = rows[rows.length - 1]!.id;
    pingCount += rows.length;
    process.stdout.write(`Encrypted ${pingCount} location pings.\n`);
  }

  let routeCount = 0;
  for (;;) {
    const rows = await AppDataSource.getRepository(Route).createQueryBuilder('route')
      .addSelect(['route.originLat', 'route.originLng', 'route.originAddress', 'route.destLat', 'route.destLng', 'route.destAddress', 'route.routePolyline'])
      .where('route.encryptedEndpoints IS NULL')
      .orderBy('route.createdAt', 'ASC').take(BATCH_SIZE).getMany();
    if (rows.length === 0) break;
    await AppDataSource.transaction(async (manager) => {
      for (const route of rows) {
        const plaintext = decryptRouteTelemetry(route);
        route.encryptedEndpoints = encryptRouteTelemetry(plaintext);
        const verified = decryptRouteTelemetry(route);
        if (JSON.stringify(verified) !== JSON.stringify(plaintext)) throw new Error(`Route ${route.id} encryption verification failed.`);
        await manager.getRepository(Route).update({ id: route.id }, { encryptedEndpoints: route.encryptedEndpoints });
      }
    });
    routeCount += rows.length;
    process.stdout.write(`Encrypted ${routeCount} routes.\n`);
  }

  let alertCount = 0;
  for (;;) {
    const rows = await AppDataSource.getRepository(Alert).createQueryBuilder('alert')
      .addSelect(['alert.lastLat', 'alert.lastLng'])
      .where('alert.encryptedLocation IS NULL')
      .andWhere('(alert.lastLat IS NOT NULL OR alert.lastLng IS NOT NULL)')
      .orderBy('alert.createdAt', 'ASC').take(BATCH_SIZE).getMany();
    if (rows.length === 0) break;
    await AppDataSource.transaction(async (manager) => {
      for (const alert of rows) {
        const plaintext = decryptAlertLocation(alert);
        if (!plaintext) throw new Error(`Alert ${alert.id} has incomplete plaintext coordinates.`);
        alert.encryptedLocation = encryptAlertLocation(plaintext);
        const verified = decryptAlertLocation(alert);
        if (JSON.stringify(verified) !== JSON.stringify(plaintext)) throw new Error(`Alert ${alert.id} encryption verification failed.`);
        await manager.getRepository(Alert).update({ id: alert.id }, { encryptedLocation: alert.encryptedLocation });
      }
    });
    alertCount += rows.length;
    process.stdout.write(`Encrypted ${alertCount} alert locations.\n`);
  }

  await runner.release();
  await AppDataSource.destroy();
  process.stdout.write(`Telemetry encryption backfill verified: ${pingCount} pings, ${routeCount} routes, ${alertCount} alert locations.\n`);
}

main().catch((error: unknown) => {
  process.stderr.write(`Telemetry backfill failed: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
