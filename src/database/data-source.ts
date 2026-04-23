import 'dotenv/config';
import { DataSource } from 'typeorm';
import { CarrierAccount } from '../modules/accounts/entities/carrier-account.entity';
import { CarrierService } from '../modules/carriers/entities/carrier-service.entity';
import { Shipment } from '../modules/shipments/entities/shipment.entity';
import { ShipmentQuote } from '../modules/shipments/entities/shipment-quote.entity';
import { TrackingEvent } from '../modules/tracking/entities/tracking-event.entity';

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: parseInt(process.env.DB_PORT ?? '5432', 10),
  username: process.env.DB_USERNAME ?? 'neotms',
  password: process.env.DB_PASSWORD ?? 'neotms_dev',
  database: process.env.DB_DATABASE ?? 'neotms_db',
  entities: [CarrierAccount, CarrierService, Shipment, ShipmentQuote, TrackingEvent],
  migrations: [__dirname + '/migrations/*.{ts,js}'],
  migrationsTableName: 'typeorm_migrations',
  synchronize: false,
  logging: process.env.DB_LOGGING === 'true',
});
