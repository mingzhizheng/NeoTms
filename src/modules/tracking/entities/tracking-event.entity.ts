import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Shipment } from '../../shipments/entities/shipment.entity';

@Entity({ name: 'tracking_events' })
@Index('idx_tracking_shipment', ['shipmentId'])
@Index('idx_tracking_event_at', ['eventAt'])
export class TrackingEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'shipment_id', type: 'uuid' })
  shipmentId!: string;

  @ManyToOne(() => Shipment, (shipment) => shipment.trackingEvents, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'shipment_id' })
  shipment?: Shipment;

  @Column({ name: 'event_code', type: 'varchar', length: 32 })
  eventCode!: string;

  @Column({ type: 'varchar', length: 512 })
  description!: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  location!: string | null;

  @Column({ name: 'event_at', type: 'timestamptz' })
  eventAt!: Date;

  @Column({ name: 'raw_payload', type: 'jsonb', nullable: true })
  rawPayload!: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
