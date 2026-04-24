import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitPhase1Schema1713830400000 implements MigrationInterface {
  name = 'InitPhase1Schema1713830400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "pgcrypto"`);

    // carrier_accounts
    await queryRunner.query(`
      CREATE TABLE "carrier_accounts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "carrier" varchar(32) NOT NULL,
        "account_no" varchar(128),
        "display_name" varchar(128) NOT NULL,
        "api_key_encrypted" text,
        "provider_type" varchar(16) NOT NULL DEFAULT 'direct',
        "is_active" boolean NOT NULL DEFAULT true,
        "metadata" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_carrier_accounts" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_carrier_accounts_carrier_active" ON "carrier_accounts" ("carrier", "is_active")`,
    );

    // carrier_services
    await queryRunner.query(`
      CREATE TABLE "carrier_services" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "carrier" varchar(32) NOT NULL,
        "service_code" varchar(64) NOT NULL,
        "service_name" varchar(128) NOT NULL,
        "max_weight_lbs" numeric(8,2),
        "supported_countries" text[] NOT NULL DEFAULT ARRAY['US']::text[],
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_carrier_services" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "idx_services_carrier_code" ON "carrier_services" ("carrier", "service_code")`,
    );

    // shipments
    await queryRunner.query(`
      CREATE TABLE "shipments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "external_order_id" varchar(128),
        "external_system" varchar(32) NOT NULL DEFAULT 'external',
        "carrier" varchar(32) NOT NULL,
        "service_code" varchar(64) NOT NULL,
        "carrier_account_id" uuid,
        "tracking_no" varchar(128),
        "label_format" varchar(8) NOT NULL DEFAULT 'ZPL',
        "label_data" bytea,
        "label_url" text,
        "parcel" jsonb NOT NULL,
        "from_address" jsonb NOT NULL,
        "to_address" jsonb NOT NULL,
        "rate_amount" numeric(12,4),
        "currency" varchar(8) NOT NULL DEFAULT 'USD',
        "status" varchar(32) NOT NULL DEFAULT 'created',
        "carrier_response" jsonb,
        "voided_at" TIMESTAMPTZ,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shipments_account" FOREIGN KEY ("carrier_account_id") REFERENCES "carrier_accounts"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "idx_shipments_tracking_no" ON "shipments" ("tracking_no") WHERE tracking_no IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_shipments_external_order" ON "shipments" ("external_order_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_shipments_status" ON "shipments" ("status")`,
    );

    // shipment_quotes
    await queryRunner.query(`
      CREATE TABLE "shipment_quotes" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "shipment_id" uuid,
        "carrier" varchar(32) NOT NULL,
        "service_code" varchar(64) NOT NULL,
        "rate_amount" numeric(12,4) NOT NULL,
        "currency" varchar(8) NOT NULL DEFAULT 'USD',
        "delivery_days" int,
        "raw_payload" jsonb,
        "quoted_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shipment_quotes" PRIMARY KEY ("id"),
        CONSTRAINT "FK_quotes_shipment" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_quotes_shipment" ON "shipment_quotes" ("shipment_id")`,
    );

    // tracking_events
    await queryRunner.query(`
      CREATE TABLE "tracking_events" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "shipment_id" uuid NOT NULL,
        "event_code" varchar(32) NOT NULL,
        "description" varchar(512) NOT NULL,
        "location" varchar(255),
        "event_at" TIMESTAMPTZ NOT NULL,
        "raw_payload" jsonb,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_tracking_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_tracking_shipment" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "idx_tracking_shipment" ON "tracking_events" ("shipment_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_tracking_event_at" ON "tracking_events" ("event_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "tracking_events"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shipment_quotes"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "shipments"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "carrier_services"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "carrier_accounts"`);
  }
}
