import { MigrationInterface, QueryRunner, Table, TableForeignKey, TableIndex } from 'typeorm';

/**
 * Phase 1 Week 4 — standalone product tables:
 *   api_keys               — non-JWT auth for 3rd-party WMS integrations
 *   webhook_subscriptions  — 3rd-party systems register callback URLs
 *   webhook_deliveries     — audit log of outbound webhook attempts
 */
export class Week4StandaloneSchema1777000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'api_keys',
        columns: [
          { name: 'id', type: 'uuid', isPrimary: true, default: 'gen_random_uuid()' },
          { name: 'name', type: 'varchar', length: '128', isNullable: false },
          { name: 'key_prefix', type: 'varchar', length: '12', isNullable: false },
          { name: 'key_hash', type: 'varchar', length: '128', isNullable: false, isUnique: true },
          { name: 'scopes', type: 'text', isArray: true, default: "'{}'" },
          { name: 'is_active', type: 'boolean', default: true },
          { name: 'last_used_at', type: 'timestamptz', isNullable: true },
          { name: 'expires_at', type: 'timestamptz', isNullable: true },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
          { name: 'updated_at', type: 'timestamptz', default: 'now()' },
        ],
      }),
    );
    await queryRunner.createIndex(
      'api_keys',
      new TableIndex({ name: 'idx_api_keys_prefix', columnNames: ['key_prefix'] }),
    );

    await queryRunner.createTable(
      new Table({
        name: 'webhook_subscriptions',
        columns: [
          { name: 'id', type: 'uuid', isPrimary: true, default: 'gen_random_uuid()' },
          { name: 'url', type: 'varchar', length: '1024', isNullable: false },
          { name: 'secret', type: 'varchar', length: '128', isNullable: false },
          {
            name: 'event_types',
            type: 'text',
            isArray: true,
            default: "'{}'",
            comment: 'e.g. tracking.updated, shipment.voided',
          },
          { name: 'is_active', type: 'boolean', default: true },
          { name: 'last_success_at', type: 'timestamptz', isNullable: true },
          { name: 'last_failure_at', type: 'timestamptz', isNullable: true },
          { name: 'failure_count', type: 'integer', default: 0 },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
          { name: 'updated_at', type: 'timestamptz', default: 'now()' },
        ],
      }),
    );

    await queryRunner.createTable(
      new Table({
        name: 'webhook_deliveries',
        columns: [
          { name: 'id', type: 'uuid', isPrimary: true, default: 'gen_random_uuid()' },
          { name: 'subscription_id', type: 'uuid', isNullable: false },
          { name: 'event_type', type: 'varchar', length: '64', isNullable: false },
          { name: 'payload', type: 'jsonb', isNullable: false },
          {
            name: 'status',
            type: 'varchar',
            length: '16',
            comment: 'pending | delivered | failed',
            default: "'pending'",
          },
          { name: 'http_status', type: 'integer', isNullable: true },
          { name: 'error_message', type: 'text', isNullable: true },
          { name: 'attempts', type: 'integer', default: 0 },
          { name: 'next_attempt_at', type: 'timestamptz', isNullable: true },
          { name: 'delivered_at', type: 'timestamptz', isNullable: true },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
        ],
      }),
    );
    await queryRunner.createForeignKey(
      'webhook_deliveries',
      new TableForeignKey({
        name: 'fk_webhook_deliveries_subscription',
        columnNames: ['subscription_id'],
        referencedTableName: 'webhook_subscriptions',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
    );
    await queryRunner.createIndex(
      'webhook_deliveries',
      new TableIndex({
        name: 'idx_webhook_deliveries_status_next',
        columnNames: ['status', 'next_attempt_at'],
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropIndex('webhook_deliveries', 'idx_webhook_deliveries_status_next');
    await queryRunner.dropForeignKey('webhook_deliveries', 'fk_webhook_deliveries_subscription');
    await queryRunner.dropTable('webhook_deliveries');
    await queryRunner.dropTable('webhook_subscriptions');
    await queryRunner.dropIndex('api_keys', 'idx_api_keys_prefix');
    await queryRunner.dropTable('api_keys');
  }
}
