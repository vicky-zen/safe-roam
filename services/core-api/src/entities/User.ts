/**
 * src/entities/User.ts
 *
 * Core identity entity. All other user-scoped entities FK here.
 *
 * Security notes:
 *   duressHash  — bcrypt hash of the coercion password. NULL = feature disabled.
 *                 Both passwordHash and duressHash are checked simultaneously
 *                 via Promise.all to prevent timing attacks (Mandate §4.3).
 *   shakeSOSEnabled — opt-in to DeviceMotionEvent 3-shake SOS.
 *   fcmToken    — Firebase Cloud Messaging device token for push delivery.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToOne,
  OneToMany,
  ManyToOne,
  JoinColumn,
  VersionColumn,
  Index,
} from 'typeorm';

import type { Role } from './Role.js';

import type { UserSettings } from './UserSettings.js';
import type { RefreshToken } from './RefreshToken.js';
import type { TrustedContact } from './TrustedContact.js';
import type { TravelSession } from './TravelSession.js';
import type { Route } from './Route.js';
import type { UserKnownStop } from './UserKnownStop.js';
import type { Alert } from './Alert.js';
import type { EvidenceEntry } from './EvidenceEntry.js';
import type { ScheduledCheckin } from './ScheduledCheckin.js';
import type { UnsafeZone } from './UnsafeZone.js';
import type { ZoneVote } from './ZoneVote.js';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 20, nullable: true, unique: true })
  phone: string | null;

  @Column({ type: 'boolean', default: false })
  phoneVerified: boolean;

  @Column({ type: 'boolean', default: false })
  emailVerified: boolean;

  @Column({ type: 'text' })
  passwordHash: string;

  /** NULL = duress feature not configured */
  @Column({ type: 'text', nullable: true })
  duressHash: string | null;

  @Column({ type: 'boolean', default: false })
  shakeSOSEnabled: boolean;

  @Index()
  @Column({ type: 'text', nullable: true })
  fcmToken: string | null;

  @Column({ type: 'boolean', default: false })
  isSuspended: boolean;

  @Column({ type: 'text', nullable: true })
  suspensionReason: string | null;

  /** Profile photo URL (Firebase Storage or CDN) */
  @Column({ type: 'text', nullable: true })
  avatarUrl: string | null;

  /** Denormalized — updated on every authenticated request for admin analytics */
  @Column({ type: 'timestamptz', nullable: true })
  lastActiveAt: Date | null;

  @Column({ type: 'date', nullable: true })
  dateOfBirth: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  termsAcceptedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  privacyAcceptedAt: Date | null;

  // ── Relations ────────────────────────────────────────────────

  @OneToOne('UserSettings', (s: UserSettings) => s.user, { cascade: true })
  settings: UserSettings;

  @OneToMany('RefreshToken', (rt: RefreshToken) => rt.user)
  refreshTokens: RefreshToken[];

  @OneToMany('TrustedContact', (tc: TrustedContact) => tc.user)
  trustedContacts: TrustedContact[];

  @OneToMany('TravelSession', (ts: TravelSession) => ts.user)
  sessions: TravelSession[];

  @OneToMany('Route', (r: Route) => r.user)
  routes: Route[];

  @OneToMany('UserKnownStop', (s: UserKnownStop) => s.user)
  knownStops: UserKnownStop[];

  @OneToMany('Alert', (a: Alert) => a.user)
  alerts: Alert[];

  @OneToMany('EvidenceEntry', (e: EvidenceEntry) => e.user)
  evidenceEntries: EvidenceEntry[];

  @OneToMany('ScheduledCheckin', (c: ScheduledCheckin) => c.user)
  scheduledCheckins: ScheduledCheckin[];

  @OneToMany('UnsafeZone', (z: UnsafeZone) => z.reportedBy)
  reportedZones: UnsafeZone[];

  @OneToMany('ZoneVote', (v: ZoneVote) => v.user)
  zoneVotes: ZoneVote[];

  @Column({ type: 'text', nullable: true })
  totpSecret: string | null;

  @Column({ type: 'boolean', default: false })
  totpEnabled: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  passwordChangedAt: Date | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  roleId: string | null;

  @ManyToOne('Role', (r: Role) => r.users, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'role_id' })
  role: Role | null;

  @VersionColumn({ default: 1 })
  version: number;

  // ── Audit ────────────────────────────────────────────────────

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
