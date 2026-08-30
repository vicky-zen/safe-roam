/**
 * src/entities/Route.ts
 *
 * Planned journey route with encoded polyline for Haversine deviation checks.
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
import type { TravelSession } from './TravelSession.js';
import type { EncryptedLocationEnvelope } from '@saferoam/shared';

export type TransportMode = 'car' | 'walking' | 'public_transit' | 'cycling' | 'rideshare';

@Entity('routes')
export class Route {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.routes, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'text', nullable: true, select: false })
  originAddress: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 8, nullable: true, select: false })
  originLat: string | null;

  @Column({ type: 'decimal', precision: 11, scale: 8, nullable: true, select: false })
  originLng: string | null;

  @Column({ type: 'text', nullable: true, select: false })
  destAddress: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 8, nullable: true, select: false })
  destLat: string | null;

  @Column({ type: 'decimal', precision: 11, scale: 8, nullable: true, select: false })
  destLng: string | null;

  @Column({ type: 'varchar', length: 20, default: 'car' })
  transportMode: TransportMode;

  @Column({ type: 'int', nullable: true })
  distanceMeters: number | null;

  @Column({ type: 'int', nullable: true })
  expectedDurationS: number | null;

  /** Encoded polyline string (Google Polyline Algorithm) */
  @Column({ type: 'text', nullable: true, select: false })
  routePolyline: string | null;

  @Column({ type: 'jsonb', nullable: true })
  encryptedEndpoints: EncryptedLocationEnvelope | null;

  @OneToMany('TravelSession', (ts: TravelSession) => ts.route)
  sessions: TravelSession[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
