/**
 * src/entities/SystemSetting.ts
 *
 * Global platform configuration — key/value store loaded at startup
 * and cached in-memory.  Changes here trigger a cache invalidation
 * event via Firebase Realtime DB.
 *
 * Examples:
 *   ping_interval_seconds         = "30"
 *   escalation_level1_timeout_s   = "180"
 *   escalation_vote_threshold     = "5"
 *   location_retention_days       = "90"
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('system_settings')
export class SystemSetting {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 100, unique: true })
  key: string;

  @Column({ type: 'text' })
  value: string;

  @Column({ type: 'varchar', length: 30, default: 'string' })
  dataType: 'string' | 'int' | 'float' | 'boolean' | 'json';

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', default: false })
  isPublic: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
