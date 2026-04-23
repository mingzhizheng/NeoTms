import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CarrierCode } from '../../accounts/entities/carrier-account.entity';

@Entity({ name: 'carrier_services' })
@Index('idx_services_carrier_code', ['carrier', 'serviceCode'], { unique: true })
export class CarrierService {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 32 })
  carrier!: CarrierCode;

  @Column({ name: 'service_code', type: 'varchar', length: 64 })
  serviceCode!: string;

  @Column({ name: 'service_name', type: 'varchar', length: 128 })
  serviceName!: string;

  @Column({ name: 'max_weight_lbs', type: 'numeric', precision: 8, scale: 2, nullable: true })
  maxWeightLbs!: string | null;

  @Column({ name: 'supported_countries', type: 'text', array: true, default: () => "ARRAY['US']::text[]" })
  supportedCountries!: string[];

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
