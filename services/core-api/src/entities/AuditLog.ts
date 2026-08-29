/**
 * src/entities/AuditLog.ts
 *
 * Immutable compliance audit trail for all sensitive admin actions.
 * Uses increment PK for sequential time-ordered audit trail.
 *
 * NEVER deleted — retained indefinitely.
 * actionTarget / actionTargetId: the resource being acted upon.
 * diff: JSONB before/after snapshot for data change operations.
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

/** Dotted, append-only action identifier (for example `alert.resolve`). */
export type AuditAction = string;

@Entity('audit_log')
export class AuditLog {
  /** Increment BIGINT PK for sequential append performance */
  @PrimaryGeneratedColumn('increment')
  id: number;

  @ManyToOne('AdminUser', (a: AdminUser) => a.auditLogs, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn()
  admin: AdminUser | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  adminId: string | null;

  @Index()
  @Column({ type: 'varchar', length: 50 })
  action: AuditAction;

  @Column({ type: 'varchar', length: 50, nullable: true })
  actionTarget: string | null;

  @Column({ type: 'uuid', nullable: true })
  actionTargetId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  diff: Record<string, unknown> | null;

  @Column({ type: 'inet', nullable: true })
  ipAddress: string | null;

  @Column({ type: 'text', nullable: true })
  userAgent: string | null;

  @Index()
  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
  // Immutable — no updatedAt, no deletedAt
}
