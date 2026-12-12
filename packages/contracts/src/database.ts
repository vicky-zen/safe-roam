import crypto from 'node:crypto';
import type { EventEnvelope, KafkaTopic, OutboxRecord } from './events.js';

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

/**
 * Dynamically creates a PostgreSQL SqlExecutor when `DATABASE_URL` is configured
 * and the optional `pg` driver is installed in the container image.
 */
export async function createPostgresExecutor(connectionString: string): Promise<SqlExecutor> {
  if (!connectionString.trim()) {
    throw new Error('DATABASE_URL is required to create a PostgreSQL executor.');
  }

  // Dynamic import avoids forcing native driver installation during hermetic builds/tests
  const pgModuleName = 'pg';
  const pg = (await import(pgModuleName)) as {
    Pool: new (opts: { connectionString: string; max?: number; idleTimeoutMillis?: number }) => {
      query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>;
      connect: () => Promise<{
        query: (sql: string, params?: readonly unknown[]) => Promise<{ rows: unknown[]; rowCount: number | null }>;
        release: () => void;
      }>;
      end: () => Promise<void>;
    };
  };

  const pool = new pg.Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? 15),
    idleTimeoutMillis: 30_000,
  });

  const executor: SqlExecutor = {
    async query<TRow = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
      const result = await pool.query(sql, params);
      return {
        rows: result.rows as TRow[],
        rowCount: result.rowCount ?? result.rows.length,
      };
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      const txExecutor: SqlExecutor = {
        async query<TRow = Record<string, unknown>>(sql: string, params: readonly unknown[] = []) {
          const result = await client.query(sql, params);
          return {
            rows: result.rows as TRow[],
            rowCount: result.rowCount ?? result.rows.length,
          };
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
        await client.query('ROLLBACK');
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
  listPending(limit?: number): Promise<OutboxRecord[]> | OutboxRecord[];
  markPublished(id: string): Promise<void> | void;
  markAttemptFailed(id: string, maxAttempts: number): Promise<void> | void;
  pendingCount(): Promise<number> | number;
}

export class PostgresOutboxStore implements OutboxStore {
  constructor(private readonly db: SqlExecutor) {}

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
    };
  }

  public async listPending(limit = 50): Promise<OutboxRecord[]> {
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
    }>(
      `SELECT id, aggregate_type, aggregate_id, topic, event_type, payload, status, attempts, created_at, published_at
       FROM outbox_events
       WHERE status = 'pending'
       ORDER BY created_at ASC
       LIMIT $1`,
      [limit]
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
    }));
  }

  public async markPublished(id: string): Promise<void> {
    await this.db.query(
      `UPDATE outbox_events SET status = 'published', published_at = NOW() WHERE id = $1`,
      [id]
    );
  }

  public async markAttemptFailed(id: string, maxAttempts: number): Promise<void> {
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
}

export interface EventBusPublisher {
  publish(topic: KafkaTopic, envelope: EventEnvelope): Promise<void>;
}

export class OutboxRelayWorker {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  constructor(
    private readonly store: OutboxStore,
    private readonly publisher: EventBusPublisher,
    private readonly options: { pollIntervalMs?: number; batchSize?: number; maxAttempts?: number } = {}
  ) {}

  public async flushOnce(): Promise<{ published: number; failed: number }> {
    const batchSize = this.options.batchSize ?? 25;
    const maxAttempts = this.options.maxAttempts ?? 5;
    const pending = await this.store.listPending(batchSize);
    let published = 0;
    let failed = 0;

    for (const record of pending) {
      try {
        await this.publisher.publish(record.topic, record.payload);
        await this.store.markPublished(record.id);
        published += 1;
      } catch {
        await this.store.markAttemptFailed(record.id, maxAttempts);
        failed += 1;
      }
    }

    return { published, failed };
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
