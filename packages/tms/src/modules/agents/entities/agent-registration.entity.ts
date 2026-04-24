import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'agent_registrations' })
export class AgentRegistration {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('idx_agent_registrations_warehouse')
  @Column({ type: 'varchar', length: 64, name: 'warehouse_id' })
  warehouseId!: string;

  @Column({ type: 'varchar', length: 128 })
  name!: string;

  /** First 12 chars of the raw key, for human-friendly admin listings. */
  @Index('idx_agent_registrations_key_prefix')
  @Column({ type: 'varchar', length: 12, name: 'key_prefix' })
  keyPrefix!: string;

  /** SHA-256 hex of the full key. Raw key shown exactly once at mint time. */
  @Column({ type: 'varchar', length: 128, name: 'key_hash', unique: true })
  keyHash!: string;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive!: boolean;

  @Column({ type: 'timestamptz', nullable: true, name: 'last_connected_at' })
  lastConnectedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'last_disconnected_at' })
  lastDisconnectedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'last_heartbeat_at' })
  lastHeartbeatAt!: Date | null;

  @Column({ type: 'integer', default: 0, name: 'connection_count' })
  connectionCount!: number;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
