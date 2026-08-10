import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export enum DeliveryStatus {
  SUCCESS = 'success',
  FAILED = 'failed',
  TIMEOUT = 'timeout',
  RETRYING = 'retrying',
}

@Entity('webhook_deliveries')
@Index(['webhookId', 'createdAt'])
@Index(['status'])
@Index(['createdAt'])
export class WebhookDelivery {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  webhookId!: string;

  @Column({ type: 'varchar', length: 2048 })
  url!: string;

  @Column({ type: 'varchar', length: 10 })
  method!: string;

  @Column({ type: 'simple-json' })
  requestHeaders!: Record<string, string>;

  @Column({ type: 'simple-json' })
  requestBody!: any;

  @Column({ type: 'int', default: 200 })
  responseStatus!: number;

  @Column({ type: 'simple-json', nullable: true })
  responseHeaders?: Record<string, string>;

  @Column({ type: 'text', nullable: true })
  responseBody!: string | null;

  @Column({ type: 'int', default: 0 })
  durationMs!: number;

  @Column({
    type: 'enum',
    enum: DeliveryStatus,
    default: DeliveryStatus.SUCCESS,
  })
  status!: DeliveryStatus;

  @Column({ type: 'int', default: 1 })
  attemptNumber!: number;

  @Column({ type: 'text', nullable: true })
  errorMessage!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  signature!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}