import { MigrationInterface, QueryRunner, Table, TableForeignKey, TableIndex } from 'typeorm';

/**
 * Phase 2 Week 6 — rate_cache.
 *
 * Persistent cache of rate responses keyed by a deterministic SHA-256 hash
 * of the request shape (carrier account + origin + destination + parcel).
 * Default TTL 15 minutes; invalidated on carrier credential change.
 */
export class Phase2Week6RateCache1777600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'rate_cache',
        columns: [
          { name: 'cache_key', type: 'varchar', length: '64', isPrimary: true },
          { name: 'carrier', type: 'varchar', length: '16', isNullable: false },
          { name: 'carrier_account_id', type: 'uuid', isNullable: false },
          { name: 'rates_payload', type: 'jsonb', isNullable: false },
          { name: 'rate_count', type: 'integer', default: 0 },
          { name: 'expires_at', type: 'timestamptz', isNullable: false },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
          { name: 'hit_count', type: 'integer', default: 0 },
          { name: 'last_hit_at', type: 'timestamptz', isNullable: true },
        ],
      }),
    );
    await queryRunner.createForeignKey(
      'rate_cache',
      new TableForeignKey({
        name: 'fk_rate_cache_carrier_account',
        columnNames: ['carrier_account_id'],
        referencedTableName: 'carrier_accounts',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      }),
    );
    await queryRunner.createIndex(
      'rate_cache',
      new TableIndex({ name: 'idx_rate_cache_expires', columnNames: ['expires_at'] }),
    );
    await queryRunner.createIndex(
      'rate_cache',
      new TableIndex({
        name: 'idx_rate_cache_account',
        columnNames: ['carrier_account_id'],
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropIndex('rate_cache', 'idx_rate_cache_account');
    await queryRunner.dropIndex('rate_cache', 'idx_rate_cache_expires');
    await queryRunner.dropForeignKey('rate_cache', 'fk_rate_cache_carrier_account');
    await queryRunner.dropTable('rate_cache');
  }
}
