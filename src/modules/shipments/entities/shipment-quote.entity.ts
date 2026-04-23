import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { Shipment } from './shipment.entity';

@Entity({ name: 'shipment_quotes' })
@Index('idx_quotes_shipment', ['shipmentId'])
export class ShipmentQuote {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'shipment_id', type: 'uuid', nullable: true })
  shipmentId!: string | null;

  @ManyToOne(() => Shipment, (shipment) => shipment.quotes, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'shipment_id' })
  shipment?: Shipment;

  @Column({ type: 'varchar', length: 32 })
  carrier!: CarrierCode;

  @Column({ name: 'service_code', type: 'varchar', length: 64 })
  serviceCode!: string;

  @Column({ name: 'rate_amount', type: 'numeric', precision: 12, scale: 4 })
  rateAmount!: string;

  @Column({ type: 'varchar', length: 8, default: 'USD' })
  currency!: string;

  @Column({ name: 'delivery_days', type: 'int', nullable: true })
  deliveryDays!: number | null;

  @Column({ name: 'raw_payload', type: 'jsonb', nullable: true })
  rawPayload!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'quoted_at' })
  quotedAt!: Date;
}
