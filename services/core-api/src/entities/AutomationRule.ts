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

@Entity('automation_rules')
export class AutomationRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Index()
  @Column({ type: 'varchar', length: 50 })
  triggerType: string; // e.g. 'anomaly_critical', 'sos_triggered', 'failed_login_limit'

  @Column({ type: 'jsonb' })
  conditions: Record<string, any>; // e.g. { severity: "critical", ageDays: 30 }

  @Column({ type: 'jsonb' })
  actions: Array<Record<string, any>>; // e.g. [{ type: "create_incident", severity: "P1" }]

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @VersionColumn()
  version: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
