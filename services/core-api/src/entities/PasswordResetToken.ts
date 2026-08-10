/**
 * src/entities/PasswordResetToken.ts
 *
 * Stores short-lived password reset tokens.
 * Security: Only the SHA-256 hash is stored — a DB breach cannot expose valid reset links.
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

@Entity('password_reset_tokens')
export class PasswordResetToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  /** SHA-256 hash of the password reset token */
  @Index({ unique: true })
  @Column({ type: 'text', unique: true })
  tokenHash: string;

  @Index()
  @Column({ type: 'boolean', default: false })
  isUsed: boolean;

  @Index()
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
