import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CarrierCode } from '../../accounts/entities/carrier-account.entity';
import { TrackingEvent } from '../../tracking/entities/tracking-event.entity';
import { ShipmentQuote } from './shipment-quote.entity';

export type ShipmentStatus =
  | 'created'
  | 'printed'
  | 'in_transit'
  | 'delivered'
  | 'voided'
  | 'exception';

export type LabelFormat = 'ZPL' | 'PDF' | 'PNG';

export interface Address {
  name: string;
  /** USPS Labels v3 splits person name into first/last; FedEx/UPS use `name`. */
  firstName?: string;
  lastName?: string;
  street1: string;
  street2?: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
  phone?: string;
  email?: string;
}

export interface ParcelDimensions {
  weightLb: number;
  lengthIn: number;
  widthIn: number;
  heightIn: number;
}

@Entity({ name: 'shipments' })
@Index('idx_shipments_tracking_no', ['trackingNo'], { unique: true, where: 'tracking_no IS NOT NULL' })
@Index('idx_shipments_external_order', ['externalOrderId'])
@Index('idx_shipments_status', ['status'])
export class Shipment {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'external_order_id', type: 'varchar', length: 128, nullable: true })
  externalOrderId!: string | null;

  @Column({ name: 'external_system', type: 'varchar', length: 32, default: 'external' })
  externalSystem!: string;

  @Column({ type: 'varchar', length: 32 })
  carrier!: CarrierCode;

  @Column({ name: 'service_code', type: 'varchar', length: 64 })
  serviceCode!: string;

  @Column({ name: 'carrier_account_id', type: 'uuid', nullable: true })
  carrierAccountId!: string | null;

  @Column({ name: 'tracking_no', type: 'varchar', length: 128, nullable: true })
  trackingNo!: string | null;

  @Column({ name: 'label_format', type: 'varchar', length: 8, default: 'ZPL' })
  labelFormat!: LabelFormat;

  @Column({ name: 'label_data', type: 'bytea', nullable: true })
  labelData!: Buffer | null;

  @Column({ name: 'label_url', type: 'text', nullable: true })
  labelUrl!: string | null;

  @Column({ type: 'jsonb' })
  parcel!: ParcelDimensions;

  @Column({ name: 'from_address', type: 'jsonb' })
  fromAddress!: Address;

  @Column({ name: 'to_address', type: 'jsonb' })
  toAddress!: Address;

  @Column({ name: 'rate_amount', type: 'numeric', precision: 12, scale: 4, nullable: true })
  rateAmount!: string | null;

  @Column({ type: 'varchar', length: 8, default: 'USD' })
  currency!: string;

  @Column({ type: 'varchar', length: 32, default: 'created' })
  status!: ShipmentStatus;

  @Column({ name: 'carrier_response', type: 'jsonb', nullable: true })
  carrierResponse!: Record<string, unknown> | null;

  @Column({ name: 'voided_at', type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;

  @Column({ name: 'last_polled_at', type: 'timestamptz', nullable: true })
  lastPolledAt!: Date | null;

  @Column({ name: 'last_poll_status', type: 'varchar', length: 16, nullable: true })
  lastPollStatus!: 'ok' | 'error' | 'skipped' | null;

  @Column({ name: 'last_poll_error', type: 'text', nullable: true })
  lastPollError!: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany(() => TrackingEvent, (event) => event.shipment)
  trackingEvents?: TrackingEvent[];

  @OneToMany(() => ShipmentQuote, (quote) => quote.shipment)
  quotes?: ShipmentQuote[];
}
