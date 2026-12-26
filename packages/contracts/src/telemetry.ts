import crypto from 'node:crypto';

export interface ParsedTraceparent {
  readonly version: string;
  readonly traceId: string;
  readonly spanId: string;
  readonly traceFlags: string;
  readonly sampled: boolean;
}

const TRACEPARENT_RE = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/;
const ZERO_TRACE_ID = '0'.repeat(32);
const ZERO_SPAN_ID = '0'.repeat(16);

export function parseTraceparent(header: string | undefined | null): ParsedTraceparent | null {
  if (!header || typeof header !== 'string') return null;
  const trimmed = header.trim().toLowerCase();
  const match = TRACEPARENT_RE.exec(trimmed);
  if (!match) return null;
  const [, version, traceId, spanId, traceFlags] = match;
  if (traceId === ZERO_TRACE_ID || spanId === ZERO_SPAN_ID) return null;
  if (version === 'ff') return null;
  const flagsInt = Number.parseInt(traceFlags!, 16);
  return {
    version: version!,
    traceId: traceId!,
    spanId: spanId!,
    traceFlags: traceFlags!,
    sampled: (flagsInt & 0x01) === 0x01,
  };
}

export function createTraceparent(
  traceId = crypto.randomBytes(16).toString('hex'),
  spanId = crypto.randomBytes(8).toString('hex'),
  sampled = true
): string {
  const flags = sampled ? '01' : '00';
  return `00-${traceId}-${spanId}-${flags}`;
}

export function createChildTraceparent(parentHeader: string | undefined | null): {
  readonly traceparent: string;
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string | null;
  readonly sampled: boolean;
} {
  const parsed = parseTraceparent(parentHeader);
  const traceId = parsed?.traceId ?? crypto.randomBytes(16).toString('hex');
  const spanId = crypto.randomBytes(8).toString('hex');
  const sampled = parsed?.sampled ?? true;
  return {
    traceparent: createTraceparent(traceId, spanId, sampled),
    traceId,
    spanId,
    parentSpanId: parsed?.spanId ?? null,
    sampled,
  };
}

export function escapePromLabelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');
}

function formatLabels(labels: Record<string, string>): string {
  const keys = Object.keys(labels).sort();
  if (keys.length === 0) return '';
  return `{${keys.map((k) => `${k}="${escapePromLabelValue(labels[k]!)}"`).join(',')}}`;
}

export const SOS_DELIVERY_LATENCY_BUCKETS_SECONDS = [
  0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60,
] as const;

export const OUTBOX_PUBLISH_LAG_BUCKETS_SECONDS = [
  0.1, 0.5, 1, 2, 5, 10, 30, 60, 120, 300,
] as const;

interface HistogramSeries {
  readonly labels: Record<string, string>;
  readonly bucketCounts: number[];
  sum: number;
  count: number;
}

/**
 * Lightweight Prometheus histogram that tracks cumulative buckets, sum, and count
 * per sorted label combination without external dependencies.
 */
export class PrometheusHistogram {
  private readonly buckets: number[];
  private readonly series = new Map<string, HistogramSeries>();

  constructor(
    public readonly name: string,
    public readonly help: string,
    buckets: readonly number[]
  ) {
    this.buckets = [...buckets].sort((a, b) => a - b);
  }

  public observe(value: number, labels: Record<string, string> = {}): void {
    if (!Number.isFinite(value) || value < 0) return;
    const key = formatLabels(labels);
    let s = this.series.get(key);
    if (!s) {
      s = {
        labels: { ...labels },
        bucketCounts: new Array(this.buckets.length).fill(0),
        sum: 0,
        count: 0,
      };
      this.series.set(key, s);
    }
    for (let i = 0; i < this.buckets.length; i += 1) {
      if (value <= this.buckets[i]!) {
        s.bucketCounts[i]! += 1;
      }
    }
    s.sum += value;
    s.count += 1;
  }

  public toPrometheusLines(): string[] {
    const lines: string[] = [
      `# HELP ${this.name} ${this.help}`,
      `# TYPE ${this.name} histogram`,
    ];
    if (this.series.size === 0) return lines;
    for (const s of this.series.values()) {
      for (let i = 0; i < this.buckets.length; i += 1) {
        const bLabel = formatLabels({ ...s.labels, le: String(this.buckets[i]!) });
        lines.push(`${this.name}_bucket${bLabel} ${s.bucketCounts[i]!}`);
      }
      const infLabel = formatLabels({ ...s.labels, le: '+Inf' });
      lines.push(`${this.name}_bucket${infLabel} ${s.count}`);
      const baseLabel = formatLabels(s.labels);
      lines.push(`${this.name}_sum${baseLabel} ${Number(s.sum.toFixed(6))}`);
      lines.push(`${this.name}_count${baseLabel} ${s.count}`);
    }
    return lines;
  }
}

export class PrometheusLabeledCounter {
  private readonly values = new Map<string, { labels: Record<string, string>; value: number }>();

  constructor(
    public readonly name: string,
    public readonly help: string
  ) {}

  public inc(labels: Record<string, string> = {}, delta = 1): void {
    const key = formatLabels(labels);
    const existing = this.values.get(key);
    if (existing) {
      existing.value += delta;
    } else {
      this.values.set(key, { labels: { ...labels }, value: delta });
    }
  }

  public get(labels: Record<string, string> = {}): number {
    return this.values.get(formatLabels(labels))?.value ?? 0;
  }

  public toPrometheusLines(): string[] {
    const lines: string[] = [
      `# HELP ${this.name} ${this.help}`,
      `# TYPE ${this.name} counter`,
    ];
    for (const entry of this.values.values()) {
      lines.push(`${this.name}${formatLabels(entry.labels)} ${entry.value}`);
    }
    return lines;
  }
}

const REDACTED_ATTR_KEYS = new Set([
  'cookie',
  'authorization',
  'password',
  'token',
  'secret',
  'totp',
  'totpcode',
  'recoverycode',
  'email',
  'phone',
  'destination',
  'fcmtoken',
  'lat',
  'lng',
  'http.request.header.cookie',
  'http.request.header.authorization',
]);

export type SpanKind = 'INTERNAL' | 'SERVER' | 'CLIENT' | 'PRODUCER' | 'CONSUMER';

export interface TelemetrySpanRecord {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId: string | null;
  readonly name: string;
  readonly kind: SpanKind;
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly statusCode: 'UNSET' | 'OK' | 'ERROR';
  readonly statusMessage?: string;
  readonly attributes: Record<string, string | number | boolean>;
}

export interface ActiveSpan {
  readonly traceparent: string;
  readonly traceId: string;
  readonly spanId: string;
  setAttribute(key: string, value: string | number | boolean): void;
  setStatus(code: 'UNSET' | 'OK' | 'ERROR', message?: string): void;
  recordException(err: unknown): void;
  end(): void;
}

export interface OtelTelemetryOptions {
  readonly serviceName: string;
  readonly serviceVersion: string;
  readonly environment?: string;
  readonly endpoint?: string;
  readonly maxQueueSize?: number;
  readonly flushIntervalMs?: number;
  readonly exportTimeoutMs?: number;
  readonly fetchImpl?: typeof fetch;
}

function nowUnixNano(): string {
  return (BigInt(Date.now()) * 1_000_000n).toString();
}

function toOtlpAttributes(attrs: Record<string, string | number | boolean>) {
  return Object.entries(attrs).map(([key, val]) => {
    if (typeof val === 'boolean') return { key, value: { boolValue: val } };
    if (typeof val === 'number') {
      return Number.isInteger(val)
        ? { key, value: { intValue: String(val) } }
        : { key, value: { doubleValue: val } };
    }
    return { key, value: { stringValue: val } };
  });
}

function kindToOtlp(kind: SpanKind): number {
  switch (kind) {
    case 'INTERNAL':
      return 1;
    case 'SERVER':
      return 2;
    case 'CLIENT':
      return 3;
    case 'PRODUCER':
      return 4;
    case 'CONSUMER':
      return 5;
  }
}

function sanitizeAttrValue(key: string, value: string | number | boolean): string | number | boolean {
  if (REDACTED_ATTR_KEYS.has(key.toLowerCase())) return '[REDACTED]';
  return typeof value === 'string' && value.length > 512 ? value.slice(0, 512) : value;
}

/**
 * Zero-dependency OpenTelemetry-compatible tracer with W3C traceparent propagation,
 * secret/PII attribute redaction, and non-blocking OTLP/HTTP JSON export.
 */
export class OtelTelemetry {
  private readonly serviceName: string;
  private readonly serviceVersion: string;
  private readonly environment: string;
  private readonly endpoint: string;
  private readonly maxQueueSize: number;
  private readonly exportTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly queue: TelemetrySpanRecord[] = [];
  private timer: NodeJS.Timeout | null = null;
  private exportedCount = 0;
  private droppedCount = 0;
  private exportErrorsCount = 0;

  constructor(options: OtelTelemetryOptions) {
    this.serviceName = options.serviceName;
    this.serviceVersion = options.serviceVersion;
    this.environment = options.environment ?? process.env.NODE_ENV ?? 'development';
    this.endpoint = (options.endpoint ?? process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? '')
      .trim()
      .replace(/\/+$/, '');
    this.maxQueueSize = Math.max(10, options.maxQueueSize ?? 512);
    this.exportTimeoutMs = Math.max(250, options.exportTimeoutMs ?? 3_000);
    this.fetchImpl = options.fetchImpl ?? fetch;

    if (this.endpoint) {
      const interval = Math.max(500, options.flushIntervalMs ?? 5_000);
      this.timer = setInterval(() => {
        void this.flush();
      }, interval);
      this.timer.unref?.();
    }
  }

  public isEnabled(): boolean {
    return this.endpoint.length > 0;
  }

  public getStats() {
    return {
      enabled: this.isEnabled(),
      queuedSpans: this.queue.length,
      exportedSpans: this.exportedCount,
      droppedSpans: this.droppedCount,
      exportErrors: this.exportErrorsCount,
    };
  }

  public startSpan(
    name: string,
    opts: {
      readonly parentTraceparent?: string | null;
      readonly kind?: SpanKind;
      readonly attributes?: Record<string, string | number | boolean>;
    } = {}
  ): ActiveSpan {
    const child = createChildTraceparent(opts.parentTraceparent);
    const startTimeUnixNano = nowUnixNano();
    const kind = opts.kind ?? 'INTERNAL';
    const attrs: Record<string, string | number | boolean> = {};
    if (opts.attributes) {
      for (const [k, v] of Object.entries(opts.attributes)) {
        attrs[k] = sanitizeAttrValue(k, v);
      }
    }
    let statusCode: 'UNSET' | 'OK' | 'ERROR' = 'UNSET';
    let statusMessage: string | undefined;
    let ended = false;

    return {
      traceparent: child.traceparent,
      traceId: child.traceId,
      spanId: child.spanId,
      setAttribute(key, value) {
        attrs[key] = sanitizeAttrValue(key, value);
      },
      setStatus(code, message) {
        statusCode = code;
        if (message) statusMessage = message.slice(0, 256);
      },
      recordException(err) {
        statusCode = 'ERROR';
        const msg = err instanceof Error ? err.message : String(err);
        statusMessage = msg.slice(0, 256);
        attrs['exception.type'] = err instanceof Error ? err.name : 'Error';
        attrs['exception.message'] = msg.slice(0, 256);
      },
      end: () => {
        if (ended) return;
        ended = true;
        if (!this.endpoint || !child.sampled) return;
        if (this.queue.length >= this.maxQueueSize) {
          this.queue.shift();
          this.droppedCount += 1;
        }
        this.queue.push({
          traceId: child.traceId,
          spanId: child.spanId,
          parentSpanId: child.parentSpanId,
          name,
          kind,
          startTimeUnixNano,
          endTimeUnixNano: nowUnixNano(),
          statusCode,
          statusMessage,
          attributes: attrs,
        });
      },
    };
  }

  public async flush(): Promise<number> {
    if (!this.endpoint || this.queue.length === 0) return 0;
    const batch = this.queue.splice(0, 100);
    const payload = {
      resourceSpans: [
        {
          resource: {
            attributes: toOtlpAttributes({
              'service.name': this.serviceName,
              'service.version': this.serviceVersion,
              'deployment.environment': this.environment,
            }),
          },
          scopeSpans: [
            {
              scope: { name: '@saferoam/telemetry', version: '1.0.0' },
              spans: batch.map((s) => ({
                traceId: s.traceId,
                spanId: s.spanId,
                ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
                name: s.name,
                kind: kindToOtlp(s.kind),
                startTimeUnixNano: s.startTimeUnixNano,
                endTimeUnixNano: s.endTimeUnixNano,
                attributes: toOtlpAttributes(s.attributes),
                status: {
                  code: s.statusCode === 'OK' ? 1 : s.statusCode === 'ERROR' ? 2 : 0,
                  ...(s.statusMessage ? { message: s.statusMessage } : {}),
                },
              })),
            },
          ],
        },
      ],
    };

    try {
      const res = await this.fetchImpl(`${this.endpoint}/v1/traces`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.exportTimeoutMs),
      });
      if (!res.ok) {
        this.exportErrorsCount += 1;
        this.droppedCount += batch.length;
        return 0;
      }
      this.exportedCount += batch.length;
      return batch.length;
    } catch {
      this.exportErrorsCount += 1;
      this.droppedCount += batch.length;
      return 0;
    }
  }

  public async shutdown(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.flush();
  }
}
