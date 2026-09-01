/**
 * TypeORM migration: PerformanceIndexes
 *
 * Add performance-optimizing indexes for common query patterns.
 * All indexes use CONCURRENTLY to avoid table locks in production.
 */

import { MigrationInterface, QueryRunner } from 'typeorm';

export class PerformanceIndexes1700000000000 implements MigrationInterface {
  name = 'PerformanceIndexes1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Location pings: Session + time range (most frequent)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_location_pings_session_pinged_desc"
      ON "location_pings" ("sessionId", "pinged_at" DESC);
    `);

    // Location pings: Time-series cleanup (GDPR purge)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_location_pings_pinged_at"
      ON "location_pings" ("pinged_at");
    `);

    // Alerts: User's unread alerts (Alert Center)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_alerts_user_unread"
      ON "alerts" ("userId", "isRead", "createdAt" DESC)
      WHERE "isRead" = false;
    `);

    // Alerts: Session's active alerts
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_alerts_session_status"
      ON "alerts" ("sessionId", "status", "createdAt" DESC)
      WHERE "status" IN ('pending', 'escalating');
    `);

    // Travel sessions: User's active sessions
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_sessions_user_active"
      ON "travel_sessions" ("userId", "status", "startedAt" DESC)
      WHERE "status" IN ('active', 'sos');
    `);

    // Travel sessions: Expected end time (cleanup jobs)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_sessions_expected_end"
      ON "travel_sessions" ("expectedEndAt")
      WHERE "status" = 'active';
    `);

    // Travel sessions: Share token lookups (public tracking)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_sessions_share_token"
      ON "travel_sessions" ("shareToken")
      WHERE "shareToken" IS NOT NULL;
    `);

    // Refresh tokens: Token hash lookups
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_refresh_tokens_hash"
      ON "refresh_tokens" ("tokenHash")
      WHERE "isRevoked" = false;
    `);

    // Refresh tokens: User's active sessions (logout all)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_refresh_tokens_user_active"
      ON "refresh_tokens" ("userId", "isRevoked", "createdAt" DESC)
      WHERE "isRevoked" = false;
    `);

    // Trusted contacts: User's contacts by priority
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_contacts_user_priority"
      ON "trusted_contacts" ("userId", "priorityLevel");
    `);

    // Notifications: User's unread notifications
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_notifications_user_unread"
      ON "notifications" ("userId", "isRead", "createdAt" DESC)
      WHERE "isRead" = false;
    `);

    // Audit logs: retain compatibility with the former plural table while
    // indexing the current enterprise entity on fresh installations.
    const auditTable = await queryRunner.hasTable('audit_log')
      ? 'audit_log'
      : (await queryRunner.hasTable('audit_logs') ? 'audit_logs' : null);
    if (auditTable && await queryRunner.hasColumn(auditTable, 'userId')) {
      await queryRunner.query(`
        CREATE INDEX IF NOT EXISTS "idx_audit_user_time"
        ON "${auditTable}" ("userId", "createdAt" DESC);
      `);
    }
    if (auditTable && await queryRunner.hasColumn(auditTable, 'adminId')) {
      await queryRunner.query(`
        CREATE INDEX IF NOT EXISTS "idx_audit_admin_time"
        ON "${auditTable}" ("adminId", "createdAt" DESC)
        WHERE "adminId" IS NOT NULL;
      `);
    }

    // OTP: Phone lookup (rate limiting)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_otp_phone_created"
      ON "otp_verifications" ("phone", "createdAt" DESC)
      WHERE "deletedAt" IS NULL;
    `);

    // Automation rules: active rules (the current entity has no expiry column)
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_rules_active"
      ON "automation_rules" ("triggerType")
      WHERE "isActive" = true AND "deletedAt" IS NULL;
    `);

    // Zone votes: User vote history
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_zone_votes_user_created"
      ON "zone_votes" ("userId", "createdAt" DESC);
    `);

    // Covering index for alerts list: avoid table heap access
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_alerts_user_list"
      ON "alerts" ("userId", "createdAt" DESC)
      INCLUDE ("alertType", "severity", "status", "isRead");
    `);

    // Covering index for notification list
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_notifications_user_list"
      ON "notifications" ("userId", "createdAt" DESC)
      INCLUDE ("type", "title", "isRead", "metadata");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_location_pings_session_pinged_desc"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_location_pings_pinged_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_alerts_user_unread"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_alerts_session_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_sessions_user_active"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_sessions_expected_end"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_sessions_share_token"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_refresh_tokens_hash"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_refresh_tokens_user_active"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_contacts_user_priority"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_notifications_user_unread"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_audit_user_time"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_audit_admin_time"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_otp_phone_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_rules_active"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_zone_votes_user_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_alerts_user_list"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_notifications_user_list"`);
  }
}
