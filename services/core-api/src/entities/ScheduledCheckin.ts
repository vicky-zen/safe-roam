/**
 * src/entities/ScheduledCheckin.ts
 *
 * Dead-man's switch. User sets a deadline; if they do not
 * confirm before it passes, contacts receive a custom alert.
 *
 * The Node.js cron (60-second interval) scans for pending rows
 * where deadline < NOW() AND status = 'pending'.
 *
 * contactIds stores a UUID[] subset of the user's trusted contacts
 * chosen specifically for this check-in.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import type { User } from './User.js';

export type CheckinStatus = 'pending' | 'reminded' | 'confirmed' | 'missed' | 'cancelled';

@Entity('scheduled_checkins')
export class ScheduledCheckin {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.scheduledCheckins, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Index()
  @Column({ type: 'timestamptz' })
  deadline: Date;

  @Column({ type: 'text', nullable: true })
  message: string | null;

  /** UUID array — subset of TrustedContact IDs to notify */
  @Column({ type: 'simple-array', nullable: true })
  contactIds: string[] | null;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'pending' })
  status: CheckinStatus;

  @Column({ type: 'timestamptz', nullable: true })
  remindedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  missedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
