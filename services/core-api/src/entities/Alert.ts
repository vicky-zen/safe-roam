/**
 * src/entities/Alert.ts
 *
 * A single triggered anomaly event.  One Alert can spawn multiple
 * EscalationLog rows (one per contact attempt).
 *
 * idempotencyKey — Java engine attaches a nonce; Node.js rejects
 * duplicate POSTs within the same 30-second window.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import type { TravelSession } from './TravelSession.js';
import type { User } from './User.js';
import type { EscalationLog } from './EscalationLog.js';
import type { EscalationState } from '@saferoam/shared';
import type { EncryptedLocationEnvelope } from '@saferoam/shared';

export type AlertType =
  | 'route_deviation'
  | 'ping_silence'
  | 'speed_anomaly'
  | 'late_arrival'
  | 'manual_sos'
  | 'shake_sos'
  | 'duress_login'
  | 'battery_critical'
  | 'checkin_missed';

export type AlertSeverity = 'soft' | 'medium' | 'high' | 'critical';
export type AlertStatus =
  | 'pending'
  | 'escalating'
  | 'resolved'
  | 'false_positive'
  | 'manual_handoff_requested'
  | 'manual_handoff_confirmed'
  /** Read-only compatibility for records created before manual handoff. */
  | 'emergency_services_called';

@Entity('alerts')
export class Alert {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('TravelSession', (s: TravelSession) => s.alerts, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn()
  session: TravelSession | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  sessionId: string | null;

  @ManyToOne('User', (u: User) => u.alerts, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 30 })
  alertType: AlertType;

  @Column({ type: 'varchar', length: 20 })
  severity: AlertSeverity;

  @Column({ type: 'smallint' })
  severityScore: number;

  @Index()
  @Column({ type: 'varchar', length: 40, default: 'pending' })
  status: AlertStatus;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  resolutionNote: string | null;

  @Column({ type: 'text', nullable: true })
  sosMessage: string | null;

  /** Denormalized coords at alert time — for fast emergency display */
  @Column({ type: 'decimal', precision: 10, scale: 8, nullable: true, select: false })
  lastLat: string | null;

  @Column({ type: 'decimal', precision: 11, scale: 8, nullable: true, select: false })
  lastLng: string | null;

  @Column({ type: 'jsonb', nullable: true })
  encryptedLocation: EncryptedLocationEnvelope | null;

  @Index()
  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  anomalyTriggeredAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  escalationStartedAt: Date | null;

  @Index()
  @Column({ type: 'varchar', length: 40, default: 'queued' })
  escalationState: EscalationState;

  @Column({ type: 'smallint', nullable: true })
  currentPriorityLevel: number | null;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  nextEscalationAt: Date | null;

  @Index({ unique: true })
  @Column({ type: 'text', nullable: true, unique: true })
  idempotencyKey: string | null;

  /** Alert Center — unread indicator */
  @Index()
  @Column({ type: 'boolean', default: false })
  isRead: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;

  @OneToMany('EscalationLog', (e: EscalationLog) => e.alert)
  escalationLogs: EscalationLog[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
