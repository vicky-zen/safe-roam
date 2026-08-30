/**
 * src/entities/LocationPing.ts
 *
 * High-frequency append-only time-series table.
 * Uses increment (BIGINT) PK — not UUID — for fast sequential inserts
 * and efficient range scans by the Java anomaly engine.
 *
 * This is an append-only table: rows are NEVER updated.
 * GDPR purge: hard-DELETE WHERE pingedAt < NOW() - INTERVAL '90 days'
 * via scheduled job. No soft-delete column needed.
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  Index,
  CreateDateColumn,
} from 'typeorm';
import type { TravelSession } from './TravelSession.js';
import type { EncryptedLocationEnvelope } from '@saferoam/shared';

@Entity('location_pings')
export class LocationPing {
  /** BIGINT increment PK — optimized for sequential time-series inserts */
  @PrimaryGeneratedColumn('increment')
  id: number;

  @ManyToOne('TravelSession', (s: TravelSession) => s.pings, { onDelete: 'CASCADE' })
  @JoinColumn()
  session: TravelSession;

  @Index()
  @Column({ type: 'uuid' })
  sessionId: string;

  /** Latitude — precision: 10, scale: 8 (8 decimal places = ~1.1mm accuracy) */
  @Column({ type: 'decimal', precision: 10, scale: 8, nullable: true, select: false })
  lat: string | null;

  /** Longitude — precision: 11, scale: 8 */
  @Column({ type: 'decimal', precision: 11, scale: 8, nullable: true, select: false })
  lng: string | null;

  /** m/s — NULL if GPS cannot determine speed */
  @Column({ type: 'decimal', precision: 6, scale: 2, nullable: true, select: false })
  speed: string | null;

  /** GPS accuracy radius in metres */
  @Column({ type: 'decimal', precision: 6, scale: 2, nullable: true, select: false })
  accuracy: string | null;

  /** Degrees 0–360; NULL if stationary */
  @Column({ type: 'decimal', precision: 5, scale: 2, nullable: true, select: false })
  heading: string | null;

  /** Per-ping context: battery_pct, network_type, gps_provider */
  @Column({ type: 'jsonb', nullable: true, select: false })
  metadata: Record<string, unknown> | null;

  /** Versioned AES-256-GCM envelope; plaintext columns are migration-only. */
  @Column({ type: 'jsonb', nullable: true })
  encryptedLocation: EncryptedLocationEnvelope | null;

  @Index({ unique: true })
  @Column({ type: 'text', nullable: true, unique: true })
  idempotencyKey: string | null;

  @Index()
  @CreateDateColumn({ type: 'timestamptz', name: 'pinged_at' })
  pingedAt: Date;
}
