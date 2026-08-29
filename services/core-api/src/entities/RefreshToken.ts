/**
 * src/entities/RefreshToken.ts
 *
 * Revokable refresh token registry.
 *
 * Security: Only the SHA-256 hash is stored — a DB breach cannot
 * expose valid session tokens.  The raw 256-bit value lives only
 * in the httpOnly, SameSite=Strict cookie.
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

@Entity('refresh_tokens')
export class RefreshToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.refreshTokens, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  /** SHA-256 hash of the 256-bit token stored in the httpOnly cookie */
  @Index({ unique: true })
  @Column({ type: 'text', unique: true })
  tokenHash: string;

  /** Preserve covert duress state across refresh-token rotation. */
  @Column({ type: 'boolean', default: false })
  isDuress: boolean;

  @Column({ type: 'text', nullable: true })
  deviceInfo: string | null;

  @Column({ type: 'inet', nullable: true })
  ipAddress: string | null;

  @Index()
  @Column({ type: 'boolean', default: false })
  isRevoked: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  revokedReason: string | null;

  @Index()
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastUsedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
