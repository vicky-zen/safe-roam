/**
 * src/entities/TravelSession.ts
 *
 * Core session object — the primary table read by the Java anomaly engine
 * every 60 seconds.
 *
 * State machine: active → completed | sos | cancelled | expired
 * snoozedUntil: Java engine skips all rule evaluations while NOW() < this.
 * shareToken:   256-bit random hex for the public /track/:token page.
 * metadata:     JSONB — OS, PWA version, battery at start, network type.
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
import type { User } from './User.js';
import type { Route } from './Route.js';
import type { LocationPing } from './LocationPing.js';
import type { Alert } from './Alert.js';
import type { EscalationLog } from './EscalationLog.js';
import type { EvidenceEntry } from './EvidenceEntry.js';

export type SessionStatus = 'active' | 'completed' | 'sos' | 'cancelled' | 'expired';

@Entity('travel_sessions')
export class TravelSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.sessions, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne('Route', (r: Route) => r.sessions, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn()
  route: Route | null;

  @Column({ type: 'uuid', nullable: true })
  routeId: string | null;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: SessionStatus;

  @Column({ type: 'timestamptz', nullable: true })
  snoozedUntil: Date | null;

  @Column({ type: 'text', nullable: true, select: false })
  shareToken: string | null;

  @Index({ unique: true })
  @Column({ type: 'text', nullable: true, unique: true, select: false })
  shareTokenHash: string | null;

  @Column({ type: 'smallint', default: 0 })
  escalationLevel: number;

  @Column({ type: 'boolean', default: false })
  sosTriggered: boolean;

  @Column({ type: 'text', nullable: true })
  sosMessage: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  sosTriggeredAt: Date | null;

  @Column({ type: 'varchar', length: 20, default: 'car' })
  transportMode: string;

  @Column({ type: 'decimal', precision: 10, scale: 8, nullable: true, select: false })
  originLat: string | null;

  @Column({ type: 'decimal', precision: 11, scale: 8, nullable: true, select: false })
  originLng: string | null;

  @Index()
  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  expectedEndAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  @Index()
  @Column({ type: 'timestamptz', nullable: true })
  lastPingAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ type: 'boolean', default: false })
  knownStopLearned: boolean;

  // ── Relations ────────────────────────────────────────────────

  @OneToMany('LocationPing', (p: LocationPing) => p.session)
  pings: LocationPing[];

  @OneToMany('Alert', (a: Alert) => a.session)
  alerts: Alert[];

  @OneToMany('EscalationLog', (e: EscalationLog) => e.session)
  escalationLogs: EscalationLog[];

  @OneToMany('EvidenceEntry', (ev: EvidenceEntry) => ev.session)
  evidenceEntries: EvidenceEntry[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
