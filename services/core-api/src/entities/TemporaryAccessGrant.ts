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
  VersionColumn,
} from 'typeorm';
import { AdminUser } from './AdminUser.js';
import { Role } from './Role.js';
import { Permission } from './Permission.js';

@Entity('temporary_access_grants')
export class TemporaryAccessGrant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => AdminUser, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'admin_user_id' })
  adminUser: AdminUser;

  @Index()
  @Column({ type: 'uuid' })
  adminUserId: string;

  @ManyToOne(() => Role, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'role_id' })
  role: Role | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  roleId: string | null;

  @ManyToOne(() => Permission, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'permission_id' })
  permission: Permission | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  permissionId: string | null;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @Index()
  @Column({ type: 'varchar', length: 20, default: 'pending' })
  status: string; // 'pending', 'approved', 'rejected', 'expired'

  @ManyToOne(() => AdminUser, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'approved_by_admin_id' })
  approvedByAdmin: AdminUser | null;

  @Column({ type: 'uuid', nullable: true })
  approvedByAdminId: string | null;

  @Column({ type: 'text' })
  reason: string;

  @VersionColumn()
  version: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
