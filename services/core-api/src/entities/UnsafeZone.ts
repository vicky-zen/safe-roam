/**
 * src/entities/UnsafeZone.ts
 *
 * Community-reported danger zone. Live if:
 *   verificationStatus = 'verified' OR voteCount >= VOTE_THRESHOLD
 *
 * isActive  — denormalized flag; the Java engine uses this column
 *             to avoid a GROUP BY on zone_votes every evaluation cycle.
 * expiresAt — zones expire automatically; Java engine clears isActive.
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
import type { ZoneVote } from './ZoneVote.js';

export type ZoneVerificationStatus = 'pending' | 'verified' | 'rejected';
export type ZoneCategory =
  | 'theft'
  | 'assault'
  | 'harassment'
  | 'poor_lighting'
  | 'isolated_area'
  | 'other';

@Entity('unsafe_zones')
export class UnsafeZone {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.reportedZones, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn()
  reportedBy: User | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  reportedById: string | null;

  @Index()
  @Column({ type: 'decimal', precision: 10, scale: 8 })
  lat: string;

  @Index()
  @Column({ type: 'decimal', precision: 11, scale: 8 })
  lng: string;

  /** Danger area radius in metres */
  @Column({ type: 'int', default: 100 })
  radiusMeters: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  title: string | null;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 30, default: 'other' })
  category: ZoneCategory;

  @Column({ type: 'int', default: 0 })
  voteCount: number;

  @Column({ type: 'int', default: 0 })
  negativeVoteCount: number;

  @Index()
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'varchar', length: 20, default: 'pending' })
  verificationStatus: ZoneVerificationStatus;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  verifiedByAdminId: string | null;

  /** When the incident occurred — may differ from report time */
  @Column({ type: 'timestamptz', nullable: true })
  incidentTime: Date | null;

  /** If true, reportedById is never exposed in public API responses */
  @Column({ type: 'boolean', default: true })
  isAnonymous: boolean;

  /** Photo evidence URL (Firebase Storage) */
  @Column({ type: 'text', nullable: true })
  photoUrl: string | null;

  /** Moderation flag count — admin reviews when flagCount >= threshold */
  @Column({ type: 'int', default: 0 })
  flagCount: number;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @OneToMany('ZoneVote', (v: ZoneVote) => v.zone)
  votes: ZoneVote[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
