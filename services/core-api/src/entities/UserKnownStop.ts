/**
 * src/entities/UserKnownStop.ts
 *
 * Auto-learned frequent locations.
 * After visitCount >= 3, isSuppressed = true and the Java SpeedRule
 * skips anomaly alerts for pings within the geofence radius.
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

@Entity('user_known_stops')
export class UserKnownStop {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.knownStops, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'decimal', precision: 10, scale: 8 })
  lat: string;

  @Column({ type: 'decimal', precision: 11, scale: 8 })
  lng: string;

  /** Geofence radius in metres. Java checks if ping is within this radius. */
  @Column({ type: 'int', default: 50 })
  radiusMeters: number;

  /** Optional user-assigned label (Home, Office, Gym) */
  @Column({ type: 'varchar', length: 100, nullable: true })
  label: string | null;

  @Column({ type: 'int', default: 1 })
  visitCount: number;

  @Column({ type: 'timestamptz', default: () => 'NOW()' })
  lastVisited: Date;

  /** Suppression active when visitCount >= configured threshold (default 3) */
  @Index()
  @Column({ type: 'boolean', default: false })
  isSuppressed: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
