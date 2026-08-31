/**
 * src/config/data-source.ts
 *
 * TypeORM DataSource — the single entry point for all DB operations.
 *
 * Imported by:
 *   - server.ts           → DataSource.initialize() at startup
 *   - All repositories    → AppDataSource.getRepository(Entity)
 *
 * Entity registration:
 *   All 18 domain entities are explicitly listed.  We avoid glob
 *   patterns here to keep module resolution predictable in both
 *   development (tsx) and production (node dist/).
 *
 * Migrations:
 *   TypeORM migrations live in src/migrations/ and are run with:
 *   pnpm typeorm migration:run
 *
 *   During development, synchronize:true auto-creates tables from
 *   entities.  This is DISABLED in production — use migrations.
 */

import 'reflect-metadata';
import { DataSource } from 'typeorm';
import path from 'path';
import { env } from './env.js';

// ── Entity imports ─────────────────────────────────────────────
import { User }              from '../entities/User.js';
import { UserSettings }      from '../entities/UserSettings.js';
import { RefreshToken }      from '../entities/RefreshToken.js';
import { TrustedContact }    from '../entities/TrustedContact.js';
import { Route }             from '../entities/Route.js';
import { TravelSession }     from '../entities/TravelSession.js';
import { LocationPing }      from '../entities/LocationPing.js';
import { UserKnownStop }     from '../entities/UserKnownStop.js';
import { Alert }             from '../entities/Alert.js';
import { AlertQueue }        from '../entities/AlertQueue.js';
import { EscalationLog }     from '../entities/EscalationLog.js';
import { ScheduledCheckin }  from '../entities/ScheduledCheckin.js';
import { EvidenceEntry }     from '../entities/EvidenceEntry.js';
import { UnsafeZone }        from '../entities/UnsafeZone.js';
import { ZoneVote }          from '../entities/ZoneVote.js';
import { AdminUser }         from '../entities/AdminUser.js';
import { AdminLoginLog }     from '../entities/AdminLoginLog.js';
import { AuditLog }          from '../entities/AuditLog.js';
import { SystemSetting }     from '../entities/SystemSetting.js';
import { OtpVerification }   from '../entities/OtpVerification.js';
import { PasswordResetToken } from '../entities/PasswordResetToken.js';
import { ZoneFlag }          from '../entities/ZoneFlag.js';
import { Role }              from '../entities/Role.js';
import { Permission }        from '../entities/Permission.js';
import { PasswordHistory }   from '../entities/PasswordHistory.js';
import { Notification }      from '../entities/Notification.js';
import { FraudCase }         from '../entities/FraudCase.js';
import { SupportTicket }     from '../entities/SupportTicket.js';
import { Incident }          from '../entities/Incident.js';
import { FeatureFlag }       from '../entities/FeatureFlag.js';
import { AutomationRule }    from '../entities/AutomationRule.js';
import { TemporaryAccessGrant } from '../entities/TemporaryAccessGrant.js';
import { Campaign }          from '../entities/Campaign.js';
import { Webhook }           from '../entities/Webhook.js';
import { WebhookDelivery }   from '../entities/WebhookDelivery.js';
import { ContactResponseGrant } from '../entities/ContactResponseGrant.js';

export const AppDataSource = new DataSource({
  type: 'postgres',
  url: env.DATABASE_URL,
  host:     env.DATABASE_URL ? undefined : env.DB_HOST,
  port:     env.DATABASE_URL ? undefined : env.DB_PORT,
  database: env.DATABASE_URL ? undefined : env.DB_NAME,
  username: env.DATABASE_URL ? undefined : env.DB_USER,
  password: env.DATABASE_URL ? undefined : env.DB_PASS,

  ssl: env.DB_SSL ? { rejectUnauthorized: false } : false,

  entities: [
    User,
    UserSettings,
    RefreshToken,
    TrustedContact,
    Route,
    TravelSession,
    LocationPing,
    UserKnownStop,
    Alert,
    AlertQueue,
    EscalationLog,
    ScheduledCheckin,
    EvidenceEntry,
    UnsafeZone,
    ZoneVote,
    AdminUser,
    AdminLoginLog,
    AuditLog,
    SystemSetting,
    OtpVerification,
    PasswordResetToken,
    ZoneFlag,
    Role,
    Permission,
    PasswordHistory,
    Notification,
    FraudCase,
    SupportTicket,
    Incident,
    FeatureFlag,
    AutomationRule,
    TemporaryAccessGrant,
    Campaign,
    Webhook,
    WebhookDelivery,
    ContactResponseGrant,
  ],

  migrations: [path.join(__dirname, '../migrations/*.{js,ts}')],

  /**
   * DEVELOPMENT: synchronize creates/alters tables to match entities.
   * PRODUCTION:  synchronize MUST be false — use migration files.
   * migrationsRun runs migrations automatically on app start in production.
   */
  synchronize: env.DB_SYNCHRONIZE,
  migrationsRun: env.DB_RUN_MIGRATIONS,

  logging: env.isDev ? ['query', 'error', 'warn'] : ['error'],

  // Connection pool tuning
  extra: {
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  },
});
