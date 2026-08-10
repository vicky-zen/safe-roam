import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
  VersionColumn,
} from 'typeorm';

@Entity('incidents')
export class Incident {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 10 })
  severity: string; // 'P1', 'P2', 'P3', 'P4'

  @Index()
  @Column({ type: 'varchar', length: 30, default: 'open' })
  status: string; // 'open', 'investigating', 'mitigated', 'resolved', 'closed'

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'text', nullable: true })
  rootCause: string | null;

  @Column({ type: 'text', nullable: true })
  postmortem: string | null;

  @Column({ type: 'jsonb', nullable: true })
  responders: string[] | null; // Array of responder names or admin user IDs

  @Column({ type: 'jsonb', nullable: true })
  timeline: Array<{ timestamp: string; event: string; author: string }> | null;

  @VersionColumn()
  version: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
