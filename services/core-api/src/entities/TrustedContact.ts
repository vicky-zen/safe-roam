/**
 * src/entities/TrustedContact.ts
 *
 * The escalation chain for a user.
 * priorityLevel 1 = highest — notified first.
 * responseRate is learned from escalation_log and powers V2 scoring.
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
import type { EscalationLog } from './EscalationLog.js';

@Entity('trusted_contacts')
export class TrustedContact {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.trustedContacts, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 100 })
  contactName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  contactPhone: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  contactEmail: string | null;

  /** Rotated by authenticated contact-device registration. */
  @Column({ type: 'text', nullable: true, select: false })
  fcmToken: string | null;

  @Column({ type: 'simple-array', default: 'fcm,sms' })
  notifyVia: string[];

  /** 1 = first alerted. Max 10. */
  @Index()
  @Column({ type: 'smallint', default: 1 })
  priorityLevel: number;

  @Column({ type: 'time', nullable: true })
  activeHoursStart: string | null;

  @Column({ type: 'time', nullable: true })
  activeHoursEnd: string | null;

  /** 0.00–1.00. Updated by escalation engine. */
  @Column({ type: 'decimal', precision: 3, scale: 2, nullable: true })
  responseRate: string | null;

  @OneToMany('EscalationLog', (e: EscalationLog) => e.contact)
  escalationLogs: EscalationLog[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
