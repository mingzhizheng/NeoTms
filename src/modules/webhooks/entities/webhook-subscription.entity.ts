import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type WebhookEventType =
  | 'tracking.updated'
  | 'shipment.created'
  | 'shipment.voided'
  | 'rate.requested';

@Entity({ name: 'webhook_subscriptions' })
export class WebhookSubscription {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 1024 })
  url!: string;

  /** HMAC signing secret. Sent by caller on creation; opaque after. */
  @Column({ type: 'varchar', length: 128 })
  secret!: string;

  @Column({ type: 'text', array: true, default: () => "'{}'", name: 'event_types' })
  eventTypes!: WebhookEventType[];

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;

  @Column({ type: 'timestamptz', nullable: true, name: 'last_success_at' })
  lastSuccessAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'last_failure_at' })
  lastFailureAt!: Date | null;

  @Column({ type: 'integer', default: 0, name: 'failure_count' })
  failureCount!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
