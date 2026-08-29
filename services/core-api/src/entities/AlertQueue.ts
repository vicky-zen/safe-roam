import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import type { AlertQueueStatus, DeliveryChannel } from '@saferoam/shared';
import type { Alert } from './Alert.js';
import type { TrustedContact } from './TrustedContact.js';

@Entity('alert_queue')
@Index(['status', 'nextAttemptAt'])
export class AlertQueue {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('Alert', { onDelete: 'CASCADE' })
  @JoinColumn()
  alert: Alert;

  @Index()
  @Column({ type: 'uuid' })
  alertId: string;

  @ManyToOne('TrustedContact', { onDelete: 'CASCADE', nullable: true })
  @JoinColumn()
  contact: TrustedContact | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  contactId: string | null;

  @Column({ type: 'varchar', length: 16 })
  channel: DeliveryChannel;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'pending' })
  status: AlertQueueStatus;

  @Column({ type: 'smallint', default: 0 })
  attempts: number;

  @Column({ type: 'smallint', default: 5 })
  maxAttempts: number;

  @Column({ type: 'jsonb' })
  payload: Record<string, unknown>;

  @Column({ type: 'text', nullable: true })
  providerMessageId: string | null;

  @Column({ type: 'text', nullable: true })
  lastError: string | null;

  @Index({ unique: true })
  @Column({ type: 'text', unique: true })
  idempotencyKey: string;

  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  nextAttemptAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lockedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  lockedBy: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  deliveredAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
