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
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_location_pings_session_pinged_desc"
      ON "location_pings" ("session_id", "pinged_at" DESC);
    `);

    // Location pings: Time-series cleanup (GDPR purge)
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_location_pings_pinged_at"
      ON "location_pings" ("pinged_at");
    `);

    // Alerts: User's unread alerts (Alert Center)
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_alerts_user_unread"
      ON "alerts" ("user_id", "is_read", "created_at" DESC)
      WHERE "is_read" = false;
    `);

    // Alerts: Session's active alerts
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_alerts_session_status"
      ON "alerts" ("session_id", "status", "created_at" DESC)
      WHERE "status" IN ('pending', 'escalating');
    `);

    // Travel sessions: User's active sessions
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sessions_user_active"
      ON "travel_sessions" ("user_id", "status", "started_at" DESC)
      WHERE "status" IN ('active', 'sos');
    `);

    // Travel sessions: Expected end time (cleanup jobs)
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sessions_expected_end"
      ON "travel_sessions" ("expected_end_at")
      WHERE "status" = 'active';
    `);

    // Travel sessions: Share token lookups (public tracking)
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_sessions_share_token"
      ON "travel_sessions" ("share_token")
      WHERE "share_token" IS NOT NULL;
    `);

    // Refresh tokens: Token hash lookups
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_refresh_tokens_hash"
      ON "refresh_tokens" ("token_hash")
      WHERE "is_revoked" = false;
    `);

    // Refresh tokens: User's active sessions (logout all)
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_refresh_tokens_user_active"
      ON "refresh_tokens" ("user_id", "is_revoked", "created_at" DESC)
      WHERE "is_revoked" = false;
    `);

    // Trusted contacts: User's contacts by priority
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_contacts_user_priority"
      ON "trusted_contacts" ("user_id", "priority_level");
    `);

    // Notifications: User's unread notifications
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_notifications_user_unread"
      ON "notifications" ("user_id", "is_read", "created_at" DESC)
      WHERE "is_read" = false;
    `);

    // Audit logs: Admin/User lookups with time
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_audit_user_time"
      ON "audit_logs" ("user_id", "created_at" DESC);
    `);

    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_audit_admin_time"
      ON "audit_logs" ("admin_id", "created_at" DESC)
      WHERE "admin_id" IS NOT NULL;
    `);

    // OTP: Phone lookup (rate limiting)
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_otp_phone_created"
      ON "otp_verifications" ("phone", "created_at" DESC)
      WHERE "deleted_at" IS NULL;
    `);

    // Automation rules: Non-expired active rules
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_rules_active"
      ON "automation_rules" ("trigger_type")
      WHERE "is_active" = true AND "deleted_at" IS NULL
        AND ("expires_at" IS NULL OR "expires_at" > NOW());
    `);

    // Zone votes: User vote history
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_zone_votes_user_created"
      ON "zone_votes" ("user_id", "created_at" DESC);
    `);

    // Covering index for alerts list: avoid table heap access
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_alerts_user_list"
      ON "alerts" ("user_id", "created_at" DESC)
      INCLUDE ("alert_type", "severity", "status", "is_read");
    `);

    // Covering index for notification list
    await queryRunner.query(`
      CREATE INDEX CONCURRENTLY IF NOT EXISTS "idx_notifications_user_list"
      ON "notifications" ("user_id", "created_at" DESC)
      INCLUDE ("type", "title", "is_read", "metadata");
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