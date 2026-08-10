/**
 * src/entities/EscalationLog.ts
 *
 * Append-only audit trail of every individual contact alert attempt.
 * One row per (Alert × TrustedContact × attempt).
 *
 * Powers V2 ML contact-availability scoring via responseRate.
 * Rows are NEVER deleted — this is an immutable compliance record.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import type { Alert } from './Alert.js';
import type { TravelSession } from './TravelSession.js';
import type { TrustedContact } from './TrustedContact.js';

export type EscalationOutcome =
  | 'pending'
  | 'delivered'
  | 'opened'
  | 'responded'
  | 'unreachable'
  | 'declined'
  | 'cancelled';

@Entity('escalation_log')
export class EscalationLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('Alert', (a: Alert) => a.escalationLogs, { onDelete: 'CASCADE' })
  @JoinColumn()
  alert: Alert;

  @Index()
  @Column({ type: 'uuid' })
  alertId: string;

  @ManyToOne('TravelSession', (s: TravelSession) => s.escalationLogs, { onDelete: 'CASCADE' })
  @JoinColumn()
  session: TravelSession;

  @Index()
  @Column({ type: 'uuid' })
  sessionId: string;

  @ManyToOne('TrustedContact', (tc: TrustedContact) => tc.escalationLogs, { onDelete: 'CASCADE' })
  @JoinColumn()
  contact: TrustedContact;

  @Index()
  @Column({ type: 'uuid' })
  contactId: string;

  @Column({ type: 'smallint' })
  priorityLevel: number;

  @Column({ type: 'varchar', length: 30 })
  alertType: string;

  @Column({ type: 'simple-array', default: 'fcm' })
  channelsUsed: string[];

  @Index()
  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  attemptedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  deliveredAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  openedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  respondedAt: Date | null;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'pending' })
  outcome: EscalationOutcome;

  @Column({ type: 'text', nullable: true })
  failureReason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
  // No DeleteDateColumn — this is an immutable compliance table
}
