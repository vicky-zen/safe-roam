/**
 * src/entities/OtpVerification.ts
 *
 * Stores hashed OTP (One-Time Password) codes for phone number verification.
 *
 * Security: OTP codes are NEVER stored in plaintext.
 * We store only their SHA-256 hash for constant-time comparison.
 * The hash includes a salt unique to each attempt to prevent rainbow table attacks.
 */

import crypto from 'crypto';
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

@Entity('otp_verifications')
export class OtpVerification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  phone: string;

  /**
   * SHA-256 hash of the OTP code with unique salt per generation.
   * Format: sha256(NNNNNN:{timestamp}:{randomSalt})
   * NOT the plaintext code. Never store sensitive data.
   */
  @Index()
  @Column({ type: 'varchar', length: 64 })
  codeHash: string;

  /** Salt used for this specific OTP generation - required for verification */
  @Column({ type: 'varchar', length: 16 })
  salt: string;

  @Index()
  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'boolean', default: false })
  verified: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;

  /**
   * Hash an OTP code with unique salt.
   * This is a one-way function - codes cannot be recovered.
   */
  static hashCode(code: string, salt: string): string {
    const data = `${code}:${salt}`;
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  /**
   * Verify an OTP code against the stored hash.
   * Uses timing-safe comparison to prevent timing attacks.
   */
  verifyCode(code: string): boolean {
    const hash = OtpVerification.hashCode(code, this.salt);
    return crypto.timingSafeEqual(
      Buffer.from(hash, 'hex'),
      Buffer.from(this.codeHash, 'hex')
    );
  }

  /**
   * Generate a unique salt for OTP generation.
   */
  static generateSalt(): string {
    return crypto.randomBytes(8).toString('hex');
  }
}