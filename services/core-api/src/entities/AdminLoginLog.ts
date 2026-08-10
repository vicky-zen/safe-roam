/**
 * src/entities/AdminLoginLog.ts
 *
 * Immutable record of every admin login attempt.
 * NEVER deleted — retained for 7 years per compliance requirement.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import type { AdminUser } from './AdminUser.js';

export type AdminLoginOutcome = 'success' | 'invalid_password' | 'account_inactive' | 'totp_failed';

@Entity('admin_login_log')
export class AdminLoginLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('AdminUser', (a: AdminUser) => a.loginLogs, { onDelete: 'CASCADE' })
  @JoinColumn()
  admin: AdminUser;

  @Index()
  @Column({ type: 'uuid' })
  adminId: string;

  @Index()
  @Column({ type: 'inet', nullable: true })
  ipAddress: string | null;

  @Column({ type: 'text', nullable: true })
  userAgent: string | null;

  @Column({ type: 'varchar', length: 30 })
  outcome: AdminLoginOutcome;

  @Column({ type: 'text', nullable: true })
  failureReason: string | null;

  @Index()
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
  // No updatedAt or deletedAt — immutable append-only table
}
