import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type CarrierCode = 'fedex' | 'ups' | 'usps' | 'easypost';
export type ProviderType = 'direct' | 'easypost';

@Entity({ name: 'carrier_accounts' })
@Index('idx_carrier_accounts_carrier_active', ['carrier', 'isActive'])
export class CarrierAccount {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 32 })
  carrier!: CarrierCode;

  @Column({ name: 'account_no', type: 'varchar', length: 128, nullable: true })
  accountNo!: string | null;

  @Column({ name: 'display_name', type: 'varchar', length: 128 })
  displayName!: string;

  @Column({ name: 'api_key_encrypted', type: 'text', nullable: true })
  apiKeyEncrypted!: string | null;

  @Column({
    name: 'provider_type',
    type: 'varchar',
    length: 16,
    default: 'direct',
  })
  providerType!: ProviderType;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
