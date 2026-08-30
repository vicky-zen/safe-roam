/**
 * src/entities/AdminUser.ts
 *
 * Admin portal identity — stored in a SEPARATE table from users.
 * Admins CANNOT share accounts with user app accounts.
 *
 * role-based access control (RBAC):
 *   super_admin  — full access, can create other admins
 *   admin        — moderate content, view users, suspend
 *   support      — view-only, respond to alerts
 *   analyst      — read-only access to analytics
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  OneToMany,
  ManyToOne,
  JoinColumn,
  VersionColumn,
  Index,
} from 'typeorm';
import type { AdminLoginLog } from './AdminLoginLog.js';
import type { AuditLog } from './AuditLog.js';
import type { Role } from './Role.js';

export type AdminRole = 'super_admin' | 'admin' | 'support' | 'analyst';

@Entity('admin_users')
export class AdminUser {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 255, unique: true })
  email: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'text' })
  passwordHash: string;

  @Column({ type: 'varchar', length: 20, default: 'admin' })
  role: AdminRole;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  passwordChangedAt: Date | null;

  @Index({ unique: true })
  @Column({ type: 'text', nullable: true, unique: true, select: false })
  passwordResetTokenHash: string | null;

  @Column({ type: 'timestamptz', nullable: true, select: false })
  passwordResetExpiresAt: Date | null;

  /** TOTP secret for 2FA (stored encrypted in production) */
  @Column({ type: 'text', nullable: true })
  totpSecret: string | null;

  @Column({ type: 'boolean', default: false })
  totpEnabled: boolean;

  @OneToMany('AdminLoginLog', (l: AdminLoginLog) => l.admin)
  loginLogs: AdminLoginLog[];

  @OneToMany('AuditLog', (a: AuditLog) => a.admin)
  auditLogs: AuditLog[];

  @Index()
  @Column({ type: 'uuid', nullable: true })
  roleId: string | null;

  @ManyToOne('Role', (r: Role) => r.adminUsers, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'role_id' })
  roleRel: Role | null;

  @VersionColumn({ default: 1 })
  version: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
