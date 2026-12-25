import crypto from 'node:crypto';
import { Kafka, logLevel, type Consumer, type KafkaMessage, type Producer } from 'kafkajs';
import type { EventBusPublisher } from './database.js';
import {
  toDeadLetterTopic,
  type DeadLetterEnvelope,
  type EventEnvelope,
  type KafkaTopic,
} from './events.js';

/**
 * Thrown by event consumers when a message is structurally invalid or permanently
 * unprocessable and should be routed straight to the dead-letter topic without retrying.
 */
export class PoisonEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PoisonEventError';
  }
}

/**
 * Thrown by event consumers when a downstream dependency (such as PostgreSQL) is
 * temporarily unavailable. Consumers leave the offset uncommitted so the broker
 * redelivers the event once the dependency recovers.
 */
export class TransientEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TransientEventError';
  }
}

export interface DeadLetterPublisher {
  publishDeadLetter(record: DeadLetterEnvelope): Promise<void>;
}

export interface EventConsumerContext {
  readonly topic: string;
  readonly partition: number;
  readonly offset: string;
  readonly rawValue: string;
  readonly headers: Record<string, string | undefined>;
}

export type EventConsumerHandler = (
  envelope: EventEnvelope,
  context: EventConsumerContext
) => Promise<void>;

export interface EventConsumerStats {
  readonly processedTotal: number;
  readonly retriedTotal: number;
  readonly deadLetteredTotal: number;
  readonly transientErrorsTotal: number;
  readonly lastError: string | null;
}

export interface EventConsumer {
  start(): Promise<void>;
  stop(): Promise<void>;
  isRunning(): boolean;
  getStats(): EventConsumerStats;
}

export interface EventConsumerOptions {
  readonly serviceName: string;
  readonly groupId: string;
  readonly topics: readonly KafkaTopic[];
  readonly maxRetries?: number;
  readonly retryBaseDelayMs?: number;
  readonly retryMaxDelayMs?: number;
  readonly deadLetterPublisher?: DeadLetterPublisher;
  readonly onDeadLetter?: (record: DeadLetterEnvelope) => Promise<void> | void;
  readonly logger?: {
    info: (msg: string, fields?: Record<string, unknown>) => void;
    warn: (msg: string, fields?: Record<string, unknown>) => void;
    error: (msg: string, fields?: Record<string, unknown>) => void;
  };
}

export function parseKafkaBrokers(raw: string | undefined = process.env.KAFKA_BROKERS): string[] {
  if (!raw || raw.trim() === '') return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    t.unref?.();
  });
}

function parseEnvelope(rawValue: string): EventEnvelope {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawValue);
  } catch (err) {
    throw new PoisonEventError(
      `Malformed JSON event payload: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new PoisonEventError('Event envelope must be a JSON object.');
  }

  const candidate = parsed as Partial<EventEnvelope>;
  if (
    typeof candidate.eventId !== 'string' ||
    !candidate.eventId.trim() ||
    typeof candidate.eventType !== 'string' ||
    !candidate.eventType.trim() ||
    typeof candidate.idempotencyKey !== 'string' ||
    !candidate.idempotencyKey.trim() ||
    candidate.payload === undefined
  ) {
    throw new PoisonEventError(
      'Event envelope is missing required fields (eventId, eventType, idempotencyKey, payload).'
    );
  }

  return candidate as EventEnvelope;
}

async function processWithRetryAndDlq(
  rawValue: string,
  context: EventConsumerContext,
  handler: EventConsumerHandler,
  options: EventConsumerOptions,
  stats: {
    processedTotal: number;
    retriedTotal: number;
    deadLetteredTotal: number;
    transientErrorsTotal: number;
    lastError: string | null;
  }
): Promise<{ committed: boolean }> {
  const maxRetries = Math.max(0, options.maxRetries ?? 3);
  const retryBaseDelayMs = Math.max(0, options.retryBaseDelayMs ?? 100);
  const retryMaxDelayMs = Math.max(retryBaseDelayMs, options.retryMaxDelayMs ?? 2_000);

  let envelope: EventEnvelope | null = null;
  const routeToDeadLetter = async (reason: string, attempts: number) => {
    const dlqRecord: DeadLetterEnvelope = {
      dlqId: crypto.randomUUID(),
      originalTopic: context.topic,
      deadLetterTopic: toDeadLetterTopic(context.topic),
      failedAt: new Date().toISOString(),
      reason,
      attempts,
      sourceService: options.serviceName,
      consumerGroup: options.groupId,
      partitionKey: envelope?.partitionKey ?? context.offset,
      idempotencyKey: envelope?.idempotencyKey,
      traceparent: envelope?.traceparent ?? context.headers.traceparent,
      rawValue,
      envelope,
    };

    if (options.deadLetterPublisher) {
      await options.deadLetterPublisher.publishDeadLetter(dlqRecord);
    }
    if (options.onDeadLetter) {
      await options.onDeadLetter(dlqRecord);
    }
    stats.deadLetteredTotal += 1;
    stats.lastError = reason;
    options.logger?.error('Routed event to dead-letter path', {
      topic: context.topic,
      deadLetterTopic: dlqRecord.deadLetterTopic,
      offset: context.offset,
      idempotencyKey: dlqRecord.idempotencyKey,
      attempts,
      reason,
    });
  };

  try {
    envelope = parseEnvelope(rawValue);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    await routeToDeadLetter(reason, 1);
    return { committed: true };
  }

  let attempts = 0;
  while (true) {
    attempts += 1;
    try {
      await handler(envelope, context);
      stats.processedTotal += 1;
      return { committed: true };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      stats.lastError = reason;

      if (err instanceof PoisonEventError) {
        await routeToDeadLetter(reason, attempts);
        return { committed: true };
      }

      if (attempts <= maxRetries) {
        stats.retriedTotal += 1;
        const delayMs = Math.min(retryMaxDelayMs, retryBaseDelayMs * 2 ** (attempts - 1));
        options.logger?.warn('Event processing failed; retrying', {
          topic: context.topic,
          offset: context.offset,
          idempotencyKey: envelope.idempotencyKey,
          attempt: attempts,
          maxRetries,
          delayMs,
          error: reason,
        });
        await sleep(delayMs);
        continue;
      }

      if (err instanceof TransientEventError) {
        stats.transientErrorsTotal += 1;
        options.logger?.error('Transient outage persisted after retries; leaving offset uncommitted', {
          topic: context.topic,
          offset: context.offset,
          idempotencyKey: envelope.idempotencyKey,
          attempts,
          error: reason,
        });
        return { committed: false };
      }

      await routeToDeadLetter(reason, attempts);
      return { committed: true };
    }
  }
}

export interface KafkaClientOptions {
  readonly clientId: string;
  readonly brokers: readonly string[];
  readonly connectionTimeoutMs?: number;
  readonly requestTimeoutMs?: number;
}

function createKafkaInstance(options: KafkaClientOptions): Kafka {
  if (options.brokers.length === 0) {
    throw new Error('At least one Kafka broker address is required.');
  }
  return new Kafka({
    clientId: options.clientId,
    brokers: [...options.brokers],
    connectionTimeout: options.connectionTimeoutMs ?? 5_000,
    requestTimeout: options.requestTimeoutMs ?? 15_000,
    logLevel: logLevel.NOTHING,
  });
}

/**
 * Production KafkaJS publisher implementing both EventBusPublisher and DeadLetterPublisher.
 * Lazily connects on first publish so temporary broker outages at boot never prevent a
 * safety-critical service from starting and persisting SOS events in its durable outbox.
 */
export class KafkaEventPublisher implements EventBusPublisher, DeadLetterPublisher {
  private readonly kafka: Kafka;
  private readonly producer: Producer;
  private connected = false;
  private connecting: Promise<void> | null = null;

  constructor(options: KafkaClientOptions) {
    this.kafka = createKafkaInstance(options);
    this.producer = this.kafka.producer({
      idempotent: true,
      maxInFlightRequests: 1,
      retry: { retries: 3, initialRetryTime: 150, maxRetryTime: 2_000 },
    });
  }

  public async connect(): Promise<void> {
    if (this.connected) return;
    if (!this.connecting) {
      this.connecting = this.producer
        .connect()
        .then(() => {
          this.connected = true;
        })
        .finally(() => {
          this.connecting = null;
        });
    }
    await this.connecting;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public async publish(topic: KafkaTopic, envelope: EventEnvelope): Promise<void> {
    await this.connect();
    try {
      await this.producer.send({
        topic,
        acks: -1,
        messages: [
          {
            key: envelope.partitionKey,
            value: JSON.stringify(envelope),
            headers: {
              'x-event-id': envelope.eventId,
              'x-event-type': envelope.eventType,
              'x-idempotency-key': envelope.idempotencyKey,
              'x-source-service': envelope.sourceService,
              ...(envelope.traceparent ? { traceparent: envelope.traceparent } : {}),
            },
          },
        ],
      });
    } catch (err) {
      this.connected = false;
      throw err;
    }
  }

  public async publishDeadLetter(record: DeadLetterEnvelope): Promise<void> {
    await this.connect();
    try {
      await this.producer.send({
        topic: record.deadLetterTopic,
        acks: -1,
        messages: [
          {
            key: record.partitionKey,
            value: JSON.stringify(record),
            headers: {
              'x-dlq-id': record.dlqId,
              'x-original-topic': record.originalTopic,
              'x-source-service': record.sourceService,
              ...(record.idempotencyKey ? { 'x-idempotency-key': record.idempotencyKey } : {}),
              ...(record.traceparent ? { traceparent: record.traceparent } : {}),
            },
          },
        ],
      });
    } catch (err) {
      this.connected = false;
      throw err;
    }
  }

  public async disconnect(): Promise<void> {
    if (!this.connected && !this.connecting) return;
    this.connected = false;
    await this.producer.disconnect().catch(() => undefined);
  }
}

/**
 * Production KafkaJS consumer with manual offset commit, exponential retry backoff,
 * and automatic dead-letter routing for poison or non-transiently failing events.
 */
export class KafkaEventConsumer implements EventConsumer {
  private readonly kafka: Kafka;
  private readonly consumer: Consumer;
  private running = false;
  private readonly stats = {
    processedTotal: 0,
    retriedTotal: 0,
    deadLetteredTotal: 0,
    transientErrorsTotal: 0,
    lastError: null as string | null,
  };

  constructor(
    clientOptions: KafkaClientOptions,
    private readonly options: EventConsumerOptions,
    private readonly handler: EventConsumerHandler
  ) {
    this.kafka = createKafkaInstance(clientOptions);
    this.consumer = this.kafka.consumer({
      groupId: options.groupId,
      sessionTimeout: 30_000,
    });
  }

  public isRunning(): boolean {
    return this.running;
  }

  public getStats(): EventConsumerStats {
    return { ...this.stats };
  }

  public async start(): Promise<void> {
    if (this.running) return;
    await this.consumer.connect();
    for (const topic of this.options.topics) {
      await this.consumer.subscribe({ topic, fromBeginning: false });
    }
    this.running = true;

    await this.consumer.run({
      autoCommit: false,
      eachMessage: async ({ topic, partition, message }: { topic: string; partition: number; message: KafkaMessage }) => {
        const rawValue = message.value ? message.value.toString('utf8') : '';
        const headers: Record<string, string | undefined> = {};
        if (message.headers) {
          for (const [k, v] of Object.entries(message.headers)) {
            headers[k.toLowerCase()] =
              v === undefined ? undefined : Buffer.isBuffer(v) ? v.toString('utf8') : String(v);
          }
        }

        const result = await processWithRetryAndDlq(
          rawValue,
          { topic, partition, offset: message.offset, rawValue, headers },
          this.handler,
          this.options,
          this.stats
        );

        if (!result.committed) {
          throw new TransientEventError(
            this.stats.lastError ?? `Leaving offset ${message.offset} uncommitted on ${topic}`
          );
        }

        const nextOffset = (BigInt(message.offset) + 1n).toString();
        await this.consumer.commitOffsets([{ topic, partition, offset: nextOffset }]);
      },
    });
  }

  public async stop(): Promise<void> {
    if (!this.running) return;
    this.running = false;
    await this.consumer.disconnect().catch(() => undefined);
  }
}

interface StoredBrokerRecord {
  readonly offset: number;
  readonly topic: string;
  readonly key: string;
  readonly value: string;
  readonly headers: Record<string, string | undefined>;
}

/**
 * In-process broker test harness modeling Kafka topic logs, committed consumer-group offsets,
 * broker availability toggles, duplicate redelivery, and dead-letter topics.
 * Intended exclusively for automated tests where a live Kafka/Redpanda container is unavailable.
 */
export class InMemoryEventBroker {
  private available = true;
  private readonly topics = new Map<string, StoredBrokerRecord[]>();
  private readonly committedOffsets = new Map<string, number>(); // key: `${groupId}::${topic}`
  private readonly activeConsumers = new Set<() => Promise<void>>();

  public setAvailable(available: boolean): void {
    this.available = available;
  }

  public isAvailable(): boolean {
    return this.available;
  }

  private assertAvailable(): void {
    if (!this.available) {
      throw new Error('Kafka broker unavailable (simulated outage).');
    }
  }

  public appendRaw(
    topic: string,
    key: string,
    value: string,
    headers: Record<string, string | undefined> = {}
  ): number {
    this.assertAvailable();
    let list = this.topics.get(topic);
    if (!list) {
      list = [];
      this.topics.set(topic, list);
    }
    const offset = list.length;
    list.push({ offset, topic, key, value, headers });
    return offset;
  }

  public getTopicRecords(topic: string): readonly StoredBrokerRecord[] {
    return [...(this.topics.get(topic) ?? [])];
  }

  public getDeadLetters(originalTopic: KafkaTopic | string): DeadLetterEnvelope[] {
    const dlqTopic = toDeadLetterTopic(originalTopic);
    return (this.topics.get(dlqTopic) ?? []).map((r) => JSON.parse(r.value) as DeadLetterEnvelope);
  }

  /**
   * Simulates at-least-once broker duplicate delivery by re-appending an already published
   * record onto the same topic with a new offset.
   */
  public redeliverOffset(topic: string, offset: number): number {
    const records = this.topics.get(topic) ?? [];
    const target = records[offset];
    if (!target) {
      throw new Error(`No record found on topic "${topic}" at offset ${offset}.`);
    }
    return this.appendRaw(topic, target.key, target.value, target.headers);
  }

  public createPublisher(): EventBusPublisher & DeadLetterPublisher {
    return {
      publish: async (topic: KafkaTopic, envelope: EventEnvelope): Promise<void> => {
        this.appendRaw(topic, envelope.partitionKey, JSON.stringify(envelope), {
          'x-event-id': envelope.eventId,
          'x-event-type': envelope.eventType,
          'x-idempotency-key': envelope.idempotencyKey,
          'x-source-service': envelope.sourceService,
          traceparent: envelope.traceparent,
        });
        await this.notifyConsumers();
      },
      publishDeadLetter: async (record: DeadLetterEnvelope): Promise<void> => {
        this.appendRaw(record.deadLetterTopic, record.partitionKey, JSON.stringify(record), {
          'x-dlq-id': record.dlqId,
          'x-original-topic': record.originalTopic,
          'x-source-service': record.sourceService,
          'x-idempotency-key': record.idempotencyKey,
          traceparent: record.traceparent,
        });
      },
    };
  }

  public createConsumer(
    options: EventConsumerOptions,
    handler: EventConsumerHandler
  ): EventConsumer & { drainOnce(): Promise<number> } {
    let running = false;
    let draining = false;
    const stats = {
      processedTotal: 0,
      retriedTotal: 0,
      deadLetteredTotal: 0,
      transientErrorsTotal: 0,
      lastError: null as string | null,
    };

    const offsetKey = (topic: string) => `${options.groupId}::${topic}`;

    const drainOnce = async (): Promise<number> => {
      if (!running || !this.available || draining) return 0;
      draining = true;
      let handled = 0;
      try {
        for (const topic of options.topics) {
          const list = this.topics.get(topic) ?? [];
          let nextOffset = this.committedOffsets.get(offsetKey(topic)) ?? 0;
          while (running && this.available && nextOffset < list.length) {
            const record = list[nextOffset]!;
            const res = await processWithRetryAndDlq(
              record.value,
              {
                topic: record.topic,
                partition: 0,
                offset: String(record.offset),
                rawValue: record.value,
                headers: record.headers,
              },
              handler,
              options,
              stats
            );
            if (!res.committed) {
              break;
            }
            nextOffset += 1;
            this.committedOffsets.set(offsetKey(topic), nextOffset);
            handled += 1;
          }
        }
      } finally {
        draining = false;
      }
      return handled;
    };

    const notify = async () => {
      await drainOnce();
    };

    return {
      start: async () => {
        if (running) return;
        running = true;
        this.activeConsumers.add(notify);
        await drainOnce();
      },
      stop: async () => {
        running = false;
        this.activeConsumers.delete(notify);
      },
      isRunning: () => running,
      getStats: () => ({ ...stats }),
      drainOnce,
    };
  }

  public async notifyConsumers(): Promise<void> {
    if (!this.available) return;
    for (const notify of [...this.activeConsumers]) {
      await notify();
    }
  }
}
