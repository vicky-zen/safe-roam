/**
 * src/entities/ZoneVote.ts
 *
 * Community upvote/downvote on an UnsafeZone.
 * Unique constraint: one vote per (user × zone).
 * The composite unique index prevents duplicate voting.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import type { UnsafeZone } from './UnsafeZone.js';
import type { User } from './User.js';

@Entity('zone_votes')
@Unique(['userId', 'zoneId'])
export class ZoneVote {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('UnsafeZone', (z: UnsafeZone) => z.votes, { onDelete: 'CASCADE' })
  @JoinColumn()
  zone: UnsafeZone;

  @Index()
  @Column({ type: 'uuid' })
  zoneId: string;

  @ManyToOne('User', (u: User) => u.zoneVotes, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  /** true = upvote (confirms zone is unsafe), false = downvote */
  @Column({ type: 'boolean' })
  isUpvote: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
