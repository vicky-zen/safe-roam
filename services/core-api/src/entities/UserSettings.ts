/**
 * src/entities/UserSettings.ts
 *
 * 1-to-1 settings extension for users.
 * Kept separate from User to avoid row locks on identity reads.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToOne,
  JoinColumn,
} from 'typeorm';
import type { User } from './User.js';

@Entity('user_settings')
export class UserSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne('User', (u: User) => u.settings, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Column({ type: 'uuid' })
  userId: string;

  // ── Escalation timeouts (NULL = use system_settings global defaults) ──
  @Column({ type: 'int', nullable: true })
  escalationLevel1TimeoutS: number | null;

  @Column({ type: 'int', nullable: true })
  escalationLevel2TimeoutS: number | null;

  @Column({ type: 'int', nullable: true })
  escalationLevel3TimeoutS: number | null;

  // ── Quiet hours ───────────────────────────────────────────────
  @Column({ type: 'time', nullable: true })
  quietHoursStart: string | null;

  @Column({ type: 'time', nullable: true })
  quietHoursEnd: string | null;

  @Column({ type: 'boolean', default: false })
  quietHoursEnabled: boolean;

  // ── Notification preferences ──────────────────────────────────
  @Column({ type: 'boolean', default: true })
  notifyJourneyStart: boolean;

  @Column({ type: 'boolean', default: true })
  notifyJourneyEnd: boolean;

  @Column({ type: 'boolean', default: true })
  notifyBatteryLow: boolean;

  @Column({ type: 'boolean', default: true })
  notifyViaSms: boolean;

  @Column({ type: 'boolean', default: false })
  notifyViaEmail: boolean;

  // ── UI preferences ────────────────────────────────────────────
  @Column({ type: 'varchar', length: 5, default: 'en' })
  languageCode: string;

  @Column({ type: 'varchar', length: 2, default: 'km' })
  distanceUnit: string;

  @Column({ type: 'varchar', length: 20, default: 'system' })
  theme: string;

  @Column({ type: 'jsonb', default: {} })
  uiPreferences: Record<string, unknown>;

  // ── Privacy preferences ───────────────────────────────────────
  /** Default isAnonymous for community zone reports */
  @Column({ type: 'boolean', default: true })
  privacyAnonymousReports: boolean;

  /** Location ping retention in days (min 30, default 90) */
  @Column({ type: 'smallint', default: 90 })
  locationRetentionDays: number;

  /** Auto-delete pings older than locationRetentionDays */
  @Column({ type: 'boolean', default: true })
  storeLocationHistory: boolean;

  // ── Audit ─────────────────────────────────────────────────────
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
