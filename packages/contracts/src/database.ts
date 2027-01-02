import crypto from 'node:crypto';
import fs from 'node:fs';
import pg, { type PoolConfig } from 'pg';
import type { EventEnvelope, KafkaTopic, OutboxRecord } from './events.js';
import {
  escapePromLabelValue,
  OUTBOX_PUBLISH_LAG_BUCKETS_SECONDS,
  PrometheusHistogram,
} from './telemetry.js';

export interface SqlQueryResult<TRow = Record<string, unknown>> {
  readonly rows: TRow[];
  readonly rowCount: number;
}

export interface SqlExecutor {
  query<TRow = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[]
  ): Promise<SqlQueryResult<TRow>>;
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export interface SqlMigration {
  readonly version: string;
  readonly name: string;
  readonly upSql: string;
}

export interface MigrationReport {
  readonly serviceName: string;
  readonly applied: string[];
  readonly skipped: string[];
  readonly total: number;
}

export function computeMigrationChecksum(sql: string): string {
  return crypto.createHash('sha256').update(sql.trim(), 'utf8').digest('hex');
}

export class MigrationRunner {
  constructor(
    private readonly serviceName: string,
    private readonly db: SqlExecutor,
    private readonly migrations: readonly SqlMigration[]
  ) {}

  public async run(): Promise<MigrationReport> {
    await this.db.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const existing = await this.db.query<{ version: string; checksum: string }>(
      `SELECT version, checksum FROM schema_migrations ORDER BY version ASC`
    );
    const appliedMap = new Map(existing.rows.map((r) => [r.version, r.checksum]));

    const sorted = [...this.migrations].sort((a, b) => a.version.localeCompare(b.version));
    const applied: string[] = [];
    const skipped: string[] = [];

    for (const migration of sorted) {
      const checksum = computeMigrationChecksum(migration.upSql);
      const existingChecksum = appliedMap.get(migration.version);
      if (existingChecksum !== undefined) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Migration checksum drift detected for ${this.serviceName} version ${migration.version} (${migration.name}).`
          );
        }
        skipped.push(migration.version);
        continue;
      }

      await this.db.withTransaction(async (tx) => {
        await tx.query(migration.upSql);
        await tx.query(
          `INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)`,
          [migration.version, migration.name, checksum]
        );
      });
      applied.push(migration.version);
    }

    return {
      serviceName: this.serviceName,
      applied,
      skipped,
      total: sorted.length,
    };
  }
}

export interface PostgresPoolOptions {
  readonly applicationName?: string;
  readonly max?: number;
  readonly min?: number;
  readonly maxUses?: number;
  readonly connectionTimeoutMillis?: number;
  readonly idleTimeoutMillis?: number;
  readonly queryTimeoutMillis?: number;
  readonly statementTimeoutMillis?: number;
  readonly idleInTransactionSessionTimeoutMillis?: number;
  readonly ssl?: PoolConfig['ssl'];
}

function parseIntEnv(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
  envName: string
): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${envName} must be an integer between ${min} and ${max} (received "${raw}").`);
  }
  return parsed;
}

function parseSslFlag(raw: string | undefined, envName: string): boolean | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const normalized = raw.trim().toLowerCase();
  if (['true', '1', 'on', 'yes', 'require', 'verify-ca', 'verify-full'].includes(normalized)) {
    return true;
  }
  if (['false', '0', 'off', 'no', 'disable'].includes(normalized)) {
    return false;
  }
  throw new Error(`${envName} must be a boolean or PostgreSQL sslmode value (received "${raw}").`);
}

function resolvePostgresSslConfig(
  parsedUrl: URL,
  env: NodeJS.ProcessEnv
): PoolConfig['ssl'] {
  const explicitSsl = parseSslFlag(env.DB_SSL, 'DB_SSL');
  const urlSslMode = parsedUrl.searchParams.get('sslmode')?.trim().toLowerCase();

  let enabled: boolean;
  if (explicitSsl !== undefined) {
    enabled = explicitSsl;
  } else if (urlSslMode) {
    enabled = urlSslMode !== 'disable';
  } else {
    enabled = env.NODE_ENV === 'production';
  }

  if (!enabled) {
    return false;
  }

  const rejectUnauthorizedFlag = parseSslFlag(
    env.DB_SSL_REJECT_UNAUTHORIZED,
    'DB_SSL_REJECT_UNAUTHORIZED'
  );
  const rejectUnauthorized = rejectUnauthorizedFlag ?? true;

  let ca: string | undefined;
  if (env.DB_SSL_CA_BASE64 && env.DB_SSL_CA_BASE64.trim() !== '') {
    ca = Buffer.from(env.DB_SSL_CA_BASE64.trim(), 'base64').toString('utf8').trim();
    if (!ca) {
      throw new Error('DB_SSL_CA_BASE64 decoded to an empty certificate.');
    }
  } else if (env.DB_SSL_CA_PATH && env.DB_SSL_CA_PATH.trim() !== '') {
    ca = fs.readFileSync(env.DB_SSL_CA_PATH.trim(), 'utf8');
  }

  return ca ? { rejectUnauthorized, ca } : { rejectUnauthorized };
}

/**
 * Builds a validated `pg` PoolConfig with explicit pool limits, connection/query/statement
 * timeouts, and environment-aware TLS/SSL enforcement.
 */
export function buildPostgresPoolConfig(
  connectionString: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: PostgresPoolOptions = {}
): PoolConfig {
  const trimmedUrl = connectionString.trim();
  if (!trimmedUrl) {
    throw new Error('DATABASE_URL is required to create a PostgreSQL executor.');
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmedUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URI.');
  }
  if (parsedUrl.protocol !== 'postgres:' && parsedUrl.protocol !== 'postgresql:') {
    throw new Error(
      `DATABASE_URL must use postgres:// or postgresql:// scheme (received "${parsedUrl.protocol}").`
    );
  }

  const max = overrides.max ?? parseIntEnv(env.DB_POOL_MAX, 15, 1, 200, 'DB_POOL_MAX');
  const min = overrides.min ?? parseIntEnv(env.DB_POOL_MIN, 0, 0, max, 'DB_POOL_MIN');
  if (min > max) {
    throw new Error(`DB_POOL_MIN (${min}) cannot exceed DB_POOL_MAX (${max}).`);
  }

  const maxUses =
    overrides.maxUses ?? parseIntEnv(env.DB_POOL_MAX_USES, 7_500, 0, 1_000_000, 'DB_POOL_MAX_USES');
  const connectionTimeoutMillis =
    overrides.connectionTimeoutMillis ??
    parseIntEnv(env.DB_CONNECT_TIMEOUT_MS, 5_000, 500, 60_000, 'DB_CONNECT_TIMEOUT_MS');
  const idleTimeoutMillis =
    overrides.idleTimeoutMillis ??
    parseIntEnv(env.DB_IDLE_TIMEOUT_MS, 30_000, 1_000, 600_000, 'DB_IDLE_TIMEOUT_MS');
  const queryTimeoutMillis =
    overrides.queryTimeoutMillis ??
    parseIntEnv(env.DB_QUERY_TIMEOUT_MS, 10_000, 500, 120_000, 'DB_QUERY_TIMEOUT_MS');
  const statementTimeoutMillis =
    overrides.statementTimeoutMillis ??
    parseIntEnv(env.DB_STATEMENT_TIMEOUT_MS, 10_000, 500, 120_000, 'DB_STATEMENT_TIMEOUT_MS');
  const idleInTransactionSessionTimeoutMillis =
    overrides.idleInTransactionSessionTimeoutMillis ??
    parseIntEnv(env.DB_IDLE_IN_TX_TIMEOUT_MS, 15_000, 1_000, 120_000, 'DB_IDLE_IN_TX_TIMEOUT_MS');

  const ssl = overrides.ssl !== undefined ? overrides.ssl : resolvePostgresSslConfig(parsedUrl, env);
  const normalizedUrl = new URL(parsedUrl.toString());
  normalizedUrl.searchParams.delete('sslmode');
  normalizedUrl.searchParams.delete('ssl');

  const applicationName =
    overrides.applicationName ??
    env.DB_APPLICATION_NAME?.trim() ??
    env.SERVICE_NAME?.trim() ??
    'saferoam-service';

  return {
    connectionString: normalizedUrl.toString(),
    application_name: applicationName,
    max,
    min,
    ...(maxUses > 0 ? { maxUses } : {}),
    connectionTimeoutMillis,
    idleTimeoutMillis,
    query_timeout: queryTimeoutMillis,
    statement_timeout: statementTimeoutMillis,
    idle_in_transaction_session_timeout: idleInTransactionSessionTimeoutMillis,
    ssl,
  };
}

/**
 * Creates a pooled PostgreSQL SqlExecutor configured with validated limits,
 * timeouts, TLS/SSL settings, and idle-client error handling.
 */
export async function createPostgresExecutor(
  connectionString: string,
  options: PostgresPoolOptions = {}
): Promise<SqlExecutor> {
  const poolConfig = buildPostgresPoolConfig(connectionString, process.env, options);
  const pool = new pg.Pool(poolConfig);

  pool.on('error', (err: Error) => {
    if (process.env.SAFEROAM_LOG_SILENT !== 'true') {
      process.stderr.write(
        `${JSON.stringify({
          timestamp: new Date().toISOString(),
          level: 'error',
          component: 'postgres-pool',
          applicationName: poolConfig.application_name,
          msg: 'Unexpected error on idle PostgreSQL client',
          error: err.message,
        })}\n`
      );
    }
  });

  const normalizeQueryResult = <TRow>(
    result: pg.QueryResult | pg.QueryResult[]
  ): SqlQueryResult<TRow> => {
    if (Array.isArray(result)) {
      const last = result[result.length - 1];
      const rows = (last?.rows ?? []) as TRow[];
      const rowCount = result.reduce((sum, r) => sum + (r.rowCount ?? r.rows?.length ?? 0), 0);
      return { rows, rowCount };
    }
    const rows = (result.rows ?? []) as TRow[];
    return { rows, rowCount: result.rowCount ?? rows.length };
  };

  const executor: SqlExecutor = {
    async query<TRow = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
      const result = params.length > 0 ? await pool.query(sql, [...params]) : await pool.query(sql);
      return normalizeQueryResult<TRow>(result as pg.QueryResult | pg.QueryResult[]);
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const txExecutor: SqlExecutor = {
        async query<TRow = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
          const result =
            params.length > 0 ? await client.query(sql, [...params]) : await client.query(sql);
          return normalizeQueryResult<TRow>(result as pg.QueryResult | pg.QueryResult[]);
        },
        withTransaction: (nested) => nested(txExecutor),
        ping: async () => {
          await client.query('SELECT 1');
          return true;
        },
        close: async () => undefined,
      };
      try {
        await client.query('BEGIN');
        const value = await fn(txExecutor);
        await client.query('COMMIT');
        return value;
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Preserve the original transaction error
        }
        throw err;
      } finally {
        client.release();
      }
    },
    async ping() {
      try {
        await pool.query('SELECT 1');
        return true;
      } catch {
        return false;
      }
    },
    async close() {
      await pool.end();
    },
  };

  return executor;
}

export interface OutboxFailureMetadata {
  readonly errorMessage?: string;
  readonly nextAttemptAt?: string | null;
  readonly deadLetteredAt?: string | null;
}

export interface OutboxStore {
  enqueue<T>(
    sourceService: string,
    topic: KafkaTopic,
    eventType: string,
    aggregateType: string,
    aggregateId: string,
    payload: T,
    idempotencyKey: string,
    traceparent?: string
  ): Promise<OutboxRecord<T>> | OutboxRecord<T>;
  listPending(
    limit?: number,
    options?: { readonly includeScheduled?: boolean }
  ): Promise<OutboxRecord[]> | OutboxRecord[];
  claimPending?(limit?: number, leaseMs?: number): Promise<OutboxRecord[]> | OutboxRecord[];
  markPublished(id: string): Promise<void> | void;
  markAttemptFailed(
    id: string,
    maxAttempts: number,
    meta?: OutboxFailureMetadata
  ): Promise<void> | void;
  pendingCount(): Promise<number> | number;
  listFailed?(limit?: number): Promise<OutboxRecord[]> | OutboxRecord[];
  failedCount?(): Promise<number> | number;
  getByIdempotencyKey?(idempotencyKey: string): Promise<OutboxRecord | null> | OutboxRecord | null;
}

export interface PostgresOutboxOptions {
  readonly supportsRetryMetadata?: boolean;
}

export class PostgresOutboxStore implements OutboxStore {
  private readonly supportsRetryMetadata: boolean;

  constructor(
    private readonly db: SqlExecutor,
    options: PostgresOutboxOptions = {}
  ) {
    this.supportsRetryMetadata = options.supportsRetryMetadata ?? false;
  }

  public async enqueue<T>(
    sourceService: string,
    topic: KafkaTopic,
    eventType: string,
    aggregateType: string,
    aggregateId: string,
    payload: T,
    idempotencyKey: string,
    traceparent?: string
  ): Promise<OutboxRecord<T>> {
    const envelope: EventEnvelope<T> = {
      eventId: crypto.randomUUID(),
      eventType,
      schemaVersion: '1.0',
      sourceService,
      occurredAt: new Date().toISOString(),
      idempotencyKey,
      traceparent,
      partitionKey: aggregateId,
      payload,
    };

    await this.db.query(
      `INSERT INTO outbox_events
        (id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'pending', 0, $7)`,
      [
        envelope.eventId,
        aggregateType,
        aggregateId,
        topic,
        eventType,
        JSON.stringify(envelope),
        envelope.occurredAt,
      ]
    );

    return {
      id: envelope.eventId,
      aggregateType,
      aggregateId,
      topic,
      eventType,
      payload: envelope,
      status: 'pending',
      attempts: 0,
      createdAt: envelope.occurredAt,
      publishedAt: null,
      nextAttemptAt: envelope.occurredAt,
      lastError: null,
      deadLetteredAt: null,
    };
  }

  public async listPending(
    limit = 50,
    options: { readonly includeScheduled?: boolean } = {}
  ): Promise<OutboxRecord[]> {
    const sql = this.supportsRetryMetadata
      ? options.includeScheduled
        ? `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at, next_attempt_at, last_error, dead_lettered_at
           FROM outbox_events
           WHERE status = 'pending'
           ORDER BY next_attempt_at ASC, created_at ASC
           LIMIT $1`
        : `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at, next_attempt_at, last_error, dead_lettered_at
           FROM outbox_events
           WHERE status = 'pending' AND next_attempt_at <= NOW()
           ORDER BY next_attempt_at ASC, created_at ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED`
      : `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at
         FROM outbox_events
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT $1`;

    const res = await this.db.query<{
      id: string;
      aggregate_type: string;
      aggregate_id: string;
      topic: KafkaTopic;
      event_type: string;
      payload: EventEnvelope;
      status: 'pending' | 'published' | 'failed';
      attempts: number;
      created_at: string;
      published_at: string | null;
      next_attempt_at?: string | null;
      last_error?: string | null;
      dead_lettered_at?: string | null;
    }>(sql, [limit]);

    return res.rows.map((r) => ({
      id: r.id,
      aggregateType: r.aggregate_type,
      aggregateId: r.aggregate_id,
      topic: r.topic,
      eventType: r.event_type,
      payload: typeof r.payload === 'string' ? (JSON.parse(r.payload) as EventEnvelope) : r.payload,
      status: r.status,
      attempts: r.attempts,
      createdAt: r.created_at,
      publishedAt: r.published_at,
      nextAttemptAt: r.next_attempt_at ?? null,
      lastError: r.last_error ?? null,
      deadLetteredAt: r.dead_lettered_at ?? null,
    }));
  }

  public async claimPending(limit = 50, leaseMs = 30_000): Promise<OutboxRecord[]> {
    if (!this.supportsRetryMetadata) {
      return this.listPending(limit);
    }
    const leaseSeconds = Math.max(1, Math.ceil(leaseMs / 1000));
    return this.db.withTransaction(async (tx) => {
      const res = await tx.query<{
        id: string;
        aggregate_type: string;
        aggregate_id: string;
        topic: KafkaTopic;
        event_type: string;
        payload: EventEnvelope;
        status: 'pending' | 'published' | 'failed';
        attempts: number;
        created_at: string;
        published_at: string | null;
        next_attempt_at?: string | null;
        last_error?: string | null;
        dead_lettered_at?: string | null;
      }>(
        `WITH claimed AS (
           SELECT id
           FROM outbox_events
           WHERE status = 'pending' AND next_attempt_at <= NOW()
           ORDER BY next_attempt_at ASC, created_at ASC
           LIMIT $1
           FOR UPDATE SKIP LOCKED
         )
         UPDATE outbox_events o
         SET next_attempt_at = NOW() + make_interval(secs => $2)
         FROM claimed
         WHERE o.id = claimed.id
         RETURNING o.id, o.aggregate_type, o.aggregate_id, o.topic, o.event_type, o.payload, o.status, o.attempts, o.created_at, o.published_at, o.next_attempt_at, o.last_error, o.dead_lettered_at`,
        [limit, leaseSeconds]
      );
      return res.rows.map((r) => ({
        id: r.id,
        aggregateType: r.aggregate_type,
        aggregateId: r.aggregate_id,
        topic: r.topic,
        eventType: r.event_type,
        payload: typeof r.payload === 'string' ? (JSON.parse(r.payload) as EventEnvelope) : r.payload,
        status: r.status,
        attempts: r.attempts,
        createdAt: r.created_at,
        publishedAt: r.published_at,
        nextAttemptAt: r.next_attempt_at ?? null,
        lastError: r.last_error ?? null,
        deadLetteredAt: r.dead_lettered_at ?? null,
      }));
    });
  }

  public async getByIdempotencyKey(idempotencyKey: string): Promise<OutboxRecord | null> {
    const sql = this.supportsRetryMetadata
      ? `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at, next_attempt_at, last_error, dead_lettered_at
         FROM outbox_events
         WHERE payload->>'idempotencyKey' = $1
         ORDER BY created_at DESC
         LIMIT 1`
      : `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at
         FROM outbox_events
         WHERE payload->>'idempotencyKey' = $1
         ORDER BY created_at DESC
         LIMIT 1`;
    const res = await this.db.query<{
      id: string;
      aggregate_type: string;
      aggregate_id: string;
      topic: KafkaTopic;
      event_type: string;
      payload: EventEnvelope;
      status: 'pending' | 'published' | 'failed';
      attempts: number;
      created_at: string;
      published_at: string | null;
      next_attempt_at?: string | null;
      last_error?: string | null;
      dead_lettered_at?: string | null;
    }>(sql, [idempotencyKey]);
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      aggregateType: r.aggregate_type,
      aggregateId: r.aggregate_id,
      topic: r.topic,
      eventType: r.event_type,
      payload: typeof r.payload === 'string' ? (JSON.parse(r.payload) as EventEnvelope) : r.payload,
      status: r.status,
      attempts: r.attempts,
      createdAt: r.created_at,
      publishedAt: r.published_at,
      nextAttemptAt: r.next_attempt_at ?? null,
      lastError: r.last_error ?? null,
      deadLetteredAt: r.dead_lettered_at ?? null,
    };
  }

  public async listFailed(limit = 50): Promise<OutboxRecord[]> {
    const sql = this.supportsRetryMetadata
      ? `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at, next_attempt_at, last_error, dead_lettered_at
         FROM outbox_events
         WHERE status = 'failed'
         ORDER BY created_at DESC
         LIMIT $1`
      : `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at
         FROM outbox_events
         WHERE status = 'failed'
         ORDER BY created_at DESC
         LIMIT $1`;

    const res = await this.db.query<{
      id: string;
      aggregate_type: string;
      aggregate_id: string;
      topic: KafkaTopic;
      event_type: string;
      payload: EventEnvelope;
      status: 'pending' | 'published' | 'failed';
      attempts: number;
      created_at: string;
      published_at: string | null;
      next_attempt_at?: string | null;
      last_error?: string | null;
      dead_lettered_at?: string | null;
    }>(sql, [limit]);

    return res.rows.map((r) => ({
      id: r.id,
      aggregateType: r.aggregate_type,
      aggregateId: r.aggregate_id,
      topic: r.topic,
      eventType: r.event_type,
      payload: typeof r.payload === 'string' ? (JSON.parse(r.payload) as EventEnvelope) : r.payload,
      status: r.status,
      attempts: r.attempts,
      createdAt: r.created_at,
      publishedAt: r.published_at,
      nextAttemptAt: r.next_attempt_at ?? null,
      lastError: r.last_error ?? null,
      deadLetteredAt: r.dead_lettered_at ?? null,
    }));
  }

  public async markPublished(id: string): Promise<void> {
    if (this.supportsRetryMetadata) {
      await this.db.query(
        `UPDATE outbox_events SET status = 'published', published_at = NOW(), last_error = NULL WHERE id = $1`,
        [id]
      );
      return;
    }
    await this.db.query(
      `UPDATE outbox_events SET status = 'published', published_at = NOW() WHERE id = $1`,
      [id]
    );
  }

  public async markAttemptFailed(
    id: string,
    maxAttempts: number,
    meta: OutboxFailureMetadata = {}
  ): Promise<void> {
    if (this.supportsRetryMetadata) {
      await this.db.query(
        `UPDATE outbox_events
         SET attempts = attempts + 1,
             status = CASE WHEN attempts + 1 >= $2 THEN 'failed' ELSE 'pending' END,
             last_error = $3,
             next_attempt_at = COALESCE($4::timestamptz, NOW()),
             dead_lettered_at = CASE WHEN attempts + 1 >= $2 THEN COALESCE($5::timestamptz, NOW()) ELSE dead_lettered_at END
         WHERE id = $1`,
        [
          id,
          maxAttempts,
          meta.errorMessage ?? null,
          meta.nextAttemptAt ?? new Date().toISOString(),
          meta.deadLetteredAt ?? null,
        ]
      );
      return;
    }

    await this.db.query(
      `UPDATE outbox_events
       SET attempts = attempts + 1,
           status = CASE WHEN attempts + 1 >= $2 THEN 'failed' ELSE 'pending' END
       WHERE id = $1`,
      [id, maxAttempts]
    );
  }

  public async pendingCount(): Promise<number> {
    const res = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM outbox_events WHERE status = 'pending'`
    );
    return Number(res.rows[0]?.count ?? 0);
  }

  public async failedCount(): Promise<number> {
    const res = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM outbox_events WHERE status = 'failed'`
    );
    return Number(res.rows[0]?.count ?? 0);
  }
}

export interface EventBusPublisher {
  publish(topic: KafkaTopic, envelope: EventEnvelope): Promise<void>;
}

export const ALERT_OUTBOX_EVENT_TYPES = new Set<string>([
  'anomaly.created',
  'checkin.missed',
  'identity.duress_detected',
]);
export const DEFAULT_ALERT_MAX_RETRY_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_ALERT_OVERDUE_WARN_MS = 60_000; // 1 minute

export interface HttpAlertFallbackPublisherOptions {
  readonly alertingServiceUrl: string;
  readonly internalAuthSecret: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

/**
 * Authenticated internal HTTP fallback publisher that delivers alert-producing
 * outbox events directly to alerting-service's idempotent POST /internal/v1/alerts/trigger.
 */
export class HttpAlertFallbackPublisher implements EventBusPublisher {
  private readonly baseUrl: string;
  private readonly internalAuthSecret: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpAlertFallbackPublisherOptions) {
    this.baseUrl = options.alertingServiceUrl.replace(/\/+$/, '');
    this.internalAuthSecret = options.internalAuthSecret;
    this.timeoutMs = options.timeoutMs ?? 3_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  public async publish(_topic: KafkaTopic, envelope: EventEnvelope): Promise<void> {
    const body = this.mapEnvelopeToTriggerPayload(envelope);
    if (!body) {
      // Non-alert event types are ignored by the alert-trigger HTTP fallback.
      return;
    }
    const res = await this.fetchImpl(`${this.baseUrl}/internal/v1/alerts/trigger`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-saferoam-internal-token': this.internalAuthSecret,
        ...(envelope.traceparent ? { traceparent: envelope.traceparent } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`HTTP alert fallback failed (HTTP ${res.status})${detail ? `: ${detail.slice(0, 200)}` : ''}`);
    }
  }

  public mapEnvelopeToTriggerPayload(envelope: EventEnvelope): Record<string, unknown> | null {
    const payload = (envelope.payload ?? {}) as Record<string, unknown>;
    if (envelope.eventType === 'anomaly.created') {
      return {
        ...(typeof payload.anomalyId === 'string' ? { alertId: payload.anomalyId } : {}),
        idempotencyKey: envelope.idempotencyKey,
        userId: payload.userId,
        userName: payload.userName,
        sessionId: payload.sessionId ?? null,
        alertType: payload.alertType ?? 'manual_sos',
        severity: payload.severity ?? 'critical',
        lastLat: payload.lastLat ?? null,
        lastLng: payload.lastLng ?? null,
      };
    }
    if (envelope.eventType === 'checkin.missed') {
      const contactIds = Array.isArray(payload.contactIds)
        ? payload.contactIds.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        : [];
      return {
        ...(typeof payload.alertId === 'string' ? { alertId: payload.alertId } : {}),
        idempotencyKey: envelope.idempotencyKey || `checkin:missed:${String(payload.checkinId ?? '')}`,
        userId: payload.userId,
        alertType: 'missed_checkin',
        severity: 'high',
        targetContactIds: contactIds.length > 0 ? contactIds : null,
      };
    }
    if (envelope.eventType === 'identity.duress_detected') {
      return {
        idempotencyKey: envelope.idempotencyKey,
        userId: payload.userId,
        userName: payload.userName,
        alertType: 'duress_login',
        severity: 'critical',
        isCovert: true,
      };
    }
    return null;
  }
}

/**
 * Dual-path publisher for alert reliability:
 * - Always publishes to Kafka when configured.
 * - For alert-producing events (SOS, missed check-in, duress), ALSO delivers via the
 *   authenticated HTTP fallback so alerts are still created immediately even if Kafka
 *   accepts the event while alerting-service's consumer is down.
 * - Succeeds if either path delivers for alert events; idempotencyKey prevents duplicates.
 */
export class CompositeAlertPublisher implements EventBusPublisher {
  constructor(
    private readonly primary: EventBusPublisher | null,
    private readonly fallback: EventBusPublisher | null
  ) {}

  public async publish(topic: KafkaTopic, envelope: EventEnvelope): Promise<void> {
    const isAlertEvent = ALERT_OUTBOX_EVENT_TYPES.has(envelope.eventType);
    if (!isAlertEvent) {
      if (this.primary) {
        await this.primary.publish(topic, envelope);
      }
      return;
    }

    const errors: unknown[] = [];
    let succeeded = false;
    if (this.primary) {
      try {
        await this.primary.publish(topic, envelope);
        succeeded = true;
      } catch (err) {
        errors.push(err);
      }
    }
    if (this.fallback) {
      try {
        await this.fallback.publish(topic, envelope);
        succeeded = true;
      } catch (err) {
        errors.push(err);
      }
    }
    if (!succeeded) {
      throw errors[0] ?? new Error('No alert publisher (Kafka or HTTP fallback) is configured.');
    }
  }
}

export interface OutboxRelayOptions {
  readonly serviceName?: string;
  readonly pollIntervalMs?: number;
  readonly batchSize?: number;
  readonly maxAttempts?: number;
  readonly baseBackoffMs?: number;
  readonly maxBackoffMs?: number;
  /** Minimum retry horizon for alert events (SOS, missed check-in, duress). Defaults to 24h. */
  readonly alertMaxRetryAgeMs?: number;
  /** Age threshold after which an unsent alert event logs a warning and increments overdue metric. Defaults to 60s. */
  readonly alertOverdueWarnMs?: number;
  /** Claim lease duration to prevent concurrent relay replicas from sending the same outbox row. Defaults to 30s. */
  readonly claimLeaseMs?: number;
  readonly now?: () => number;
  readonly onDeadLetter?: (record: OutboxRecord, reason: string) => Promise<void> | void;
  readonly logger?: {
    info: (msg: string, fields?: Record<string, unknown>) => void;
    warn: (msg: string, fields?: Record<string, unknown>) => void;
    error: (msg: string, fields?: Record<string, unknown>) => void;
  };
}

export interface OutboxFlushResult {
  readonly published: number;
  readonly failed: number;
}

export interface OutboxRelayStats {
  readonly running: boolean;
  readonly publishedTotal: number;
  readonly failedAttemptsTotal: number;
  readonly deadLetteredTotal: number;
  readonly lastError: string | null;
  readonly lastFlushAt: string | null;
}

export interface OutboxLagSnapshot {
  readonly pendingCount: number;
  readonly failedCount: number;
  readonly oldestPendingAgeSeconds: number;
}

export class OutboxRelayWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private flushing: Promise<OutboxFlushResult> | null = null;
  private publishedTotal = 0;
  private failedAttemptsTotal = 0;
  private deadLetteredTotal = 0;
  private lastError: string | null = null;
  private lastFlushAt: string | null = null;
  private pendingCountGauge = 0;
  private failedCountGauge = 0;
  private overdueAlertsGauge = 0;
  private oldestPendingAgeSeconds = 0;
  private readonly publishLagHistogram = new PrometheusHistogram(
    'saferoam_outbox_publish_lag_seconds',
    'Time elapsed between outbox record creation and successful Kafka publish in seconds',
    OUTBOX_PUBLISH_LAG_BUCKETS_SECONDS
  );

  constructor(
    private readonly store: OutboxStore,
    private readonly publisher: EventBusPublisher,
    private readonly options: OutboxRelayOptions = {}
  ) {}

  public getStats(): OutboxRelayStats {
    return {
      running: this.running,
      publishedTotal: this.publishedTotal,
      failedAttemptsTotal: this.failedAttemptsTotal,
      deadLetteredTotal: this.deadLetteredTotal,
      lastError: this.lastError,
      lastFlushAt: this.lastFlushAt,
    };
  }

  public getLagSnapshot(): OutboxLagSnapshot {
    return {
      pendingCount: this.pendingCountGauge,
      failedCount: this.failedCountGauge,
      oldestPendingAgeSeconds: this.oldestPendingAgeSeconds,
    };
  }

  public async refreshLagMetrics(): Promise<OutboxLagSnapshot> {
    try {
      const [pendingCount, failedCount] = await Promise.all([
        Promise.resolve(this.store.pendingCount()),
        this.store.failedCount ? Promise.resolve(this.store.failedCount()) : Promise.resolve(0),
      ]);
      const alertOverdueWarnMs = this.options.alertOverdueWarnMs ?? DEFAULT_ALERT_OVERDUE_WARN_MS;
      let oldestAge = 0;
      let overdueAlerts = 0;
      if (pendingCount > 0) {
        const sample = await Promise.resolve(this.store.listPending(50, { includeScheduled: true }));
        const now = this.options.now ? this.options.now() : Date.now();
        for (const rec of sample) {
          const createdMs = Date.parse(rec.createdAt);
          if (Number.isFinite(createdMs)) {
            const ageMs = Math.max(0, now - createdMs);
            const ageSec = ageMs / 1000;
            if (ageSec > oldestAge) oldestAge = ageSec;
            if (ALERT_OUTBOX_EVENT_TYPES.has(rec.eventType) && ageMs >= alertOverdueWarnMs) {
              overdueAlerts += 1;
            }
          }
        }
      }
      this.pendingCountGauge = pendingCount;
      this.failedCountGauge = failedCount;
      this.overdueAlertsGauge = overdueAlerts;
      this.oldestPendingAgeSeconds = Number(oldestAge.toFixed(3));
    } catch {
      // Never allow observability refresh failures to disrupt outbox relaying
    }
    return this.getLagSnapshot();
  }

  public getMetricLines(serviceName = this.options.serviceName ?? 'unknown'): string[] {
    const svc = escapePromLabelValue(serviceName);
    return [
      `# HELP saferoam_outbox_published_total Outbox events published to Kafka`,
      `# TYPE saferoam_outbox_published_total counter`,
      `saferoam_outbox_published_total{service="${svc}"} ${this.publishedTotal}`,
      `# HELP saferoam_outbox_failed_attempts_total Outbox publish attempts that failed`,
      `# TYPE saferoam_outbox_failed_attempts_total counter`,
      `saferoam_outbox_failed_attempts_total{service="${svc}"} ${this.failedAttemptsTotal}`,
      `# HELP saferoam_outbox_dead_lettered_total Outbox events moved to failed/DLQ state`,
      `# TYPE saferoam_outbox_dead_lettered_total counter`,
      `saferoam_outbox_dead_lettered_total{service="${svc}"} ${this.deadLetteredTotal}`,
      `# HELP saferoam_outbox_pending_count Current number of pending outbox events awaiting publish`,
      `# TYPE saferoam_outbox_pending_count gauge`,
      `saferoam_outbox_pending_count{service="${svc}"} ${this.pendingCountGauge}`,
      `# HELP saferoam_outbox_failed_count Current number of outbox events in failed/DLQ state`,
      `# TYPE saferoam_outbox_failed_count gauge`,
      `saferoam_outbox_failed_count{service="${svc}"} ${this.failedCountGauge}`,
      `# HELP saferoam_outbox_oldest_pending_age_seconds Age in seconds of the oldest pending outbox event`,
      `# TYPE saferoam_outbox_oldest_pending_age_seconds gauge`,
      `saferoam_outbox_oldest_pending_age_seconds{service="${svc}"} ${this.oldestPendingAgeSeconds}`,
      `# HELP saferoam_outbox_overdue_alerts Alert outbox events still unsent after overdue threshold (default 60s)`,
      `# TYPE saferoam_outbox_overdue_alerts gauge`,
      `saferoam_outbox_overdue_alerts{service="${svc}"} ${this.overdueAlertsGauge}`,
      ...this.publishLagHistogram.toPrometheusLines(),
    ];
  }

  public async flushOnce(): Promise<OutboxFlushResult> {
    if (this.flushing) {
      return this.flushing;
    }

    const run = async (): Promise<OutboxFlushResult> => {
      const nowFn = this.options.now ?? (() => Date.now());
      const batchSize = this.options.batchSize ?? 25;
      const maxAttempts = this.options.maxAttempts ?? 5;
      const baseBackoffMs = Math.max(0, this.options.baseBackoffMs ?? 0);
      const maxBackoffMs = Math.max(baseBackoffMs, this.options.maxBackoffMs ?? 30_000);
      const alertMaxRetryAgeMs = this.options.alertMaxRetryAgeMs ?? DEFAULT_ALERT_MAX_RETRY_AGE_MS;
      const alertOverdueWarnMs = this.options.alertOverdueWarnMs ?? DEFAULT_ALERT_OVERDUE_WARN_MS;
      const claimLeaseMs = this.options.claimLeaseMs ?? 30_000;
      const svcLabel = this.options.serviceName ?? 'unknown';

      const pending = this.store.claimPending
        ? await this.store.claimPending(batchSize, claimLeaseMs)
        : await this.store.listPending(batchSize);
      let published = 0;
      let failed = 0;

      for (const record of pending) {
        try {
          await this.publisher.publish(record.topic, record.payload);
          await this.store.markPublished(record.id);
          published += 1;
          this.publishedTotal += 1;
          const createdMs = Date.parse(record.createdAt);
          if (Number.isFinite(createdMs)) {
            this.publishLagHistogram.observe(Math.max(0, (nowFn() - createdMs) / 1000), {
              service: svcLabel,
            });
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          const nowMs = nowFn();
          const createdMs = Date.parse(record.createdAt);
          const ageMs = Number.isFinite(createdMs) ? Math.max(0, nowMs - createdMs) : 0;
          const isAlertEvent = ALERT_OUTBOX_EVENT_TYPES.has(record.eventType);
          const nextAttemptNumber = record.attempts + 1;
          // Alert events keep retrying with capped backoff for at least 24 hours instead of giving up at 10 attempts.
          const effectiveMaxAttempts = isAlertEvent ? 1_000_000 : maxAttempts;
          const willDeadLetter = isAlertEvent
            ? ageMs >= alertMaxRetryAgeMs
            : nextAttemptNumber >= maxAttempts;
          const delayMs =
            !willDeadLetter && baseBackoffMs > 0
              ? Math.min(maxBackoffMs, baseBackoffMs * 2 ** Math.min(record.attempts, 16))
              : 0;
          const nextAttemptAt = new Date(nowMs + delayMs).toISOString();
          const deadLetteredAt = willDeadLetter ? new Date(nowMs).toISOString() : null;

          await this.store.markAttemptFailed(
            record.id,
            willDeadLetter ? nextAttemptNumber : effectiveMaxAttempts,
            {
              errorMessage: reason,
              nextAttemptAt,
              deadLetteredAt,
            }
          );
          failed += 1;
          this.failedAttemptsTotal += 1;
          this.lastError = reason;

          if (isAlertEvent && ageMs >= alertOverdueWarnMs) {
            this.options.logger?.warn('Alert outbox event still unsent after overdue threshold', {
              outboxId: record.id,
              topic: record.topic,
              eventType: record.eventType,
              ageSeconds: Math.round(ageMs / 1000),
              attempt: nextAttemptNumber,
              error: reason,
            });
          }

          if (willDeadLetter) {
            this.deadLetteredTotal += 1;
            this.options.logger?.error('Outbox event exhausted retries and moved to failed/DLQ state', {
              outboxId: record.id,
              topic: record.topic,
              eventType: record.eventType,
              attempts: nextAttemptNumber,
              error: reason,
            });
            if (this.options.onDeadLetter) {
              try {
                await this.options.onDeadLetter(
                  { ...record, attempts: nextAttemptNumber, status: 'failed', lastError: reason, deadLetteredAt },
                  reason
                );
              } catch {
                // Keep outbox row marked failed even if external DLQ sink is also unavailable
              }
            }
          } else {
            this.options.logger?.warn('Outbox publish failed; scheduled retry with backoff', {
              outboxId: record.id,
              topic: record.topic,
              eventType: record.eventType,
              attempt: nextAttemptNumber,
              maxAttempts,
              nextAttemptAt,
              error: reason,
            });
          }
        }
      }

      await this.refreshLagMetrics();
      this.lastFlushAt = new Date().toISOString();
      return { published, failed };
    };

    this.flushing = run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    const interval = this.options.pollIntervalMs ?? 2_000;
    this.timer = setInterval(() => {
      void this.flushOnce();
    }, interval);
    this.timer.unref?.();
  }

  public stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const OUTBOX_TABLE_MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS outbox_events (
  id UUID PRIMARY KEY,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_outbox_events_pending ON outbox_events (status, created_at) WHERE status = 'pending';
`;

export const OUTBOX_RETRY_AND_DLQ_MIGRATION_SQL = `
ALTER TABLE outbox_events
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS dead_lettered_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_outbox_events_due
  ON outbox_events (status, next_attempt_at, created_at)
  WHERE status = 'pending';
`;
