/**
 * src/entities/ZoneFlag.ts
 *
 * Tracks individual user moderation flags on reported unsafe zones to prevent double flagging.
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
import type { UnsafeZone } from './UnsafeZone.js';

@Entity('zone_flags')
export class ZoneFlag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne('UnsafeZone', { onDelete: 'CASCADE' })
  @JoinColumn()
  zone: UnsafeZone;

  @Index()
  @Column({ type: 'uuid' })
  zoneId: string;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
