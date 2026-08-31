/**
 * src/config/env.ts
 *
 * Centralised, strictly-typed environment configuration.
 * Validates all required variables at import time — if anything
 * is missing the process exits immediately with a clear message
 * rather than crashing at runtime with a cryptic undefined error.
 *
 * Architecture mandate §4.2: JWTs in httpOnly SameSite=Strict cookies.
 * Secrets NEVER touch localStorage. All sensitive values come
 * exclusively from process.env.
 */

interface EnvConfig {
  readonly NODE_ENV: string;
  readonly PORT: number;
  readonly isDev: boolean;
  // ── Database connection ──
  readonly DATABASE_URL?: string;
  readonly DB_HOST?: string;
  readonly DB_PORT?: number;
  readonly DB_NAME?: string;
  readonly DB_USER?: string;
  readonly DB_PASS?: string;
  readonly DB_SSL: boolean;
  readonly DB_SYNCHRONIZE: boolean;
  readonly DB_RUN_MIGRATIONS: boolean;
  readonly JWT_PRIVATE_KEY: string;
  readonly JWT_PUBLIC_KEY: string;
  readonly JWT_ACCESS_EXPIRY: string;
  readonly JWT_REFRESH_EXPIRY: string;
  readonly ALLOWED_ORIGINS: readonly string[];
  readonly RATE_LIMIT_WINDOW_MS: number;
  readonly RATE_LIMIT_MAX: number;
  readonly INTERNAL_HMAC_SECRET: string;
  readonly ANOMALY_SERVICE_URL: string;
  readonly DATA_ENCRYPTION_KEY: Buffer;
  readonly DATA_ENCRYPTION_KEY_ID: string;
  readonly REDIS_URL?: string;
  readonly FIREBASE_PROJECT_ID?: string;
  readonly FIREBASE_DATABASE_URL?: string;
  readonly FIREBASE_SERVICE_ACCOUNT_BASE64?: string;
  readonly FRONTEND_URL: string;
  readonly ADMIN_FRONTEND_URL: string;
  readonly TWILIO_ACCOUNT_SID?: string;
  readonly TWILIO_AUTH_TOKEN?: string;
  readonly TWILIO_PHONE_NUMBER?: string;
  readonly SMTP_HOST?: string;
  readonly SMTP_PORT?: number;
  readonly SMTP_USER?: string;
  readonly SMTP_PASS?: string;
  readonly SMTP_FROM?: string;
  readonly APP_VERSION: string;
}

const REQUIRED_VARS = [
  'JWT_PRIVATE_KEY_BASE64',
  'JWT_PUBLIC_KEY_BASE64',
  'DATA_ENCRYPTION_KEY_BASE64',
] as const;

function validateEnv(): void {
  const missing: string[] = REQUIRED_VARS.filter((v) => !process.env[v]) as string[];
  if (!process.env['DATABASE_URL']) {
    const dbVars = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASS'];
    const missingDb = dbVars.filter((v) => !process.env[v]);
    if (missingDb.length > 0) {
      missing.push(...missingDb);
    }
  }

  if ((process.env['NODE_ENV'] ?? 'development') === 'production') {
    const productionVars = [
      'INTERNAL_HMAC_SECRET',
      'REDIS_URL',
      'FIREBASE_PROJECT_ID',
      'FIREBASE_DATABASE_URL',
      'FIREBASE_SERVICE_ACCOUNT_BASE64',
      'TWILIO_ACCOUNT_SID',
      'TWILIO_AUTH_TOKEN',
      'TWILIO_PHONE_NUMBER',
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_PASS',
      'SMTP_FROM',
    ];
    missing.push(...productionVars.filter((v) => !process.env[v]));
  }

  if (missing.length > 0) {
    process.stderr.write(`[env] Missing required environment variables:\n  ${missing.join('\n  ')}\n`);
    process.stderr.write('[env] Provide DATABASE_URL or copy .env.example to .env and fill in real values.\n');
    process.exit(1);
  }
}

function decodeBase64Key(base64: string): string {
  return Buffer.from(base64, 'base64').toString('utf8');
}

function decodeEncryptionKey(base64: string): Buffer {
  const key = Buffer.from(base64, 'base64');
  if (key.length !== 32) {
    throw new Error('DATA_ENCRYPTION_KEY_BASE64 must decode to exactly 32 bytes.');
  }
  return key;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.trim().toLowerCase() === 'true';
}

function getEnv(): EnvConfig {
  validateEnv();

  const nodeEnv = process.env['NODE_ENV'] ?? 'development';

  return {
    NODE_ENV: nodeEnv,
    PORT: parseInt(process.env['PORT'] ?? '4000', 10),
    isDev: nodeEnv === 'development',
    DATABASE_URL: process.env['DATABASE_URL'],
    DB_HOST: process.env['DB_HOST'],
    DB_PORT: parseInt(process.env['DB_PORT'] ?? '5432', 10),
    DB_NAME: process.env['DB_NAME'],
    DB_USER: process.env['DB_USER'],
    DB_PASS: process.env['DB_PASS'],
    DB_SSL: parseBoolean(process.env['DB_SSL'], nodeEnv !== 'development'),
    DB_SYNCHRONIZE: parseBoolean(process.env['DB_SYNCHRONIZE'], nodeEnv === 'development'),
    DB_RUN_MIGRATIONS: parseBoolean(process.env['DB_RUN_MIGRATIONS'], nodeEnv !== 'development'),
    JWT_PRIVATE_KEY: decodeBase64Key(process.env['JWT_PRIVATE_KEY_BASE64'] as string),
    JWT_PUBLIC_KEY: decodeBase64Key(process.env['JWT_PUBLIC_KEY_BASE64'] as string),
    JWT_ACCESS_EXPIRY: process.env['JWT_ACCESS_EXPIRY'] ?? '15m',
    JWT_REFRESH_EXPIRY: process.env['JWT_REFRESH_EXPIRY'] ?? '7d',
    ALLOWED_ORIGINS: (process.env['ALLOWED_ORIGINS'] ?? 'http://localhost:5173')
      .split(',')
      .map((s) => s.trim()),
    RATE_LIMIT_WINDOW_MS: parseInt(process.env['RATE_LIMIT_WINDOW_MS'] ?? '900000', 10),
    RATE_LIMIT_MAX: parseInt(process.env['RATE_LIMIT_MAX'] ?? '100', 10),
    INTERNAL_HMAC_SECRET: process.env['INTERNAL_HMAC_SECRET'] ?? '',
    ANOMALY_SERVICE_URL: process.env['ANOMALY_SERVICE_URL'] ?? 'http://localhost:8081',
    DATA_ENCRYPTION_KEY: decodeEncryptionKey(process.env['DATA_ENCRYPTION_KEY_BASE64'] as string),
    DATA_ENCRYPTION_KEY_ID: process.env['DATA_ENCRYPTION_KEY_ID'] ?? 'v1',
    REDIS_URL: process.env['REDIS_URL'],
    FIREBASE_PROJECT_ID: process.env['FIREBASE_PROJECT_ID'],
    FIREBASE_DATABASE_URL: process.env['FIREBASE_DATABASE_URL'],
    FIREBASE_SERVICE_ACCOUNT_BASE64: process.env['FIREBASE_SERVICE_ACCOUNT_BASE64'],
    FRONTEND_URL: process.env['FRONTEND_URL'] ?? 'http://localhost:5173',
    ADMIN_FRONTEND_URL: process.env['ADMIN_FRONTEND_URL'] ?? 'http://localhost:4200',
    TWILIO_ACCOUNT_SID: process.env['TWILIO_ACCOUNT_SID'],
    TWILIO_AUTH_TOKEN: process.env['TWILIO_AUTH_TOKEN'],
    TWILIO_PHONE_NUMBER: process.env['TWILIO_PHONE_NUMBER'],
    SMTP_HOST: process.env['SMTP_HOST'],
    SMTP_PORT: process.env['SMTP_PORT'] ? parseInt(process.env['SMTP_PORT'], 10) : undefined,
    SMTP_USER: process.env['SMTP_USER'],
    SMTP_PASS: process.env['SMTP_PASS'],
    SMTP_FROM: process.env['SMTP_FROM'] ?? 'noreply@saferoam.com',
    APP_VERSION: process.env['APP_VERSION'] ?? '1.0.0',
  };
}

// Singleton — evaluated once at startup, frozen for immutability
export const env: Readonly<EnvConfig> = Object.freeze(getEnv());
