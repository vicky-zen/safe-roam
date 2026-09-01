import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum WebhookEvent {
  // Alert events
  ALERT_CREATED = 'alert.created',
  ALERT_RESOLVED = 'alert.resolved',
  ALERT_ESCALATED = 'alert.escalated',

  // Session events
  SESSION_STARTED = 'session.started',
  SESSION_ENDED = 'session.ended',
  SESSION_SOS_TRIGGERED = 'session.sos_triggered',
  SESSION_ANOMALY_DETECTED = 'session.anomaly_detected',

  // User events
  USER_CREATED = 'user.created',
  USER_SUSPENDED = 'user.suspended',
  USER_DELETED = 'user.deleted',

  // Zone events
  ZONE_REPORTED = 'zone.reported',
  ZONE_VERIFIED = 'zone.verified',
  ZONE_REJECTED = 'zone.rejected',

  // System events
  SYSTEM_HEALTH_CRITICAL = 'system.health_critical',
  SYSTEM_RATE_LIMIT_EXCEEDED = 'system.rate_limit_exceeded',

  // Campaign events
  CAMPAIGN_SENT = 'campaign.sent',
}

@Entity('webhooks')
@Index(['isActive'])
@Index(['createdAt'])
export class Webhook {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 255 })
  name!: string;

  @Column({ type: 'varchar', length: 2048 })
  url!: string;

  @Column({ type: 'varchar', length: 64, select: false })
  secret!: string;

  @Column({
    type: 'text',
    array: true,
    default: () => "'{}'",
  })
  events!: WebhookEvent[];

  @Column({ type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'varchar', length: 10, default: 'POST' })
  method!: 'GET' | 'POST' | 'PUT' | 'PATCH';

  @Column({ type: 'int', default: 30 })
  timeoutSeconds!: number;

  @Column({ type: 'int', default: 3 })
  maxRetries!: number;

  @Column({ type: 'simple-json', nullable: true })
  headers?: Record<string, string>;

  @Column({ type: 'boolean', default: true })
  signPayload!: boolean;

  @Column({ type: 'int', default: 0 })
  successCount!: number;

  @Column({ type: 'int', default: 0 })
  failureCount!: number;

  @Column({ type: 'timestamp', nullable: true })
  lastTriggeredAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  lastSuccessAt!: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  lastFailureAt!: Date | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  lastError!: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  @Column({ type: 'uuid', nullable: true })
  createdByAdminId!: string | null;
}
