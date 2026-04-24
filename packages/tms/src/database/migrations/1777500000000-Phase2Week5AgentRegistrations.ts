import { MigrationInterface, QueryRunner, Table, TableIndex } from 'typeorm';

/**
 * Phase 2 Week 5 — agent_registrations.
 *
 * Each row is one NeoPrint Agent instance that has been authorized to
 * connect to TMS via the reverse-tunnel WebSocket (`/api/agent-ws`).
 * Credentials are a minted key (SHA-256 hashed) the same way api_keys works.
 */
export class Phase2Week5AgentRegistrations1777500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: 'agent_registrations',
        columns: [
          { name: 'id', type: 'uuid', isPrimary: true, default: 'gen_random_uuid()' },
          { name: 'warehouse_id', type: 'varchar', length: '64', isNullable: false },
          { name: 'name', type: 'varchar', length: '128', isNullable: false },
          { name: 'key_prefix', type: 'varchar', length: '12', isNullable: false },
          { name: 'key_hash', type: 'varchar', length: '128', isNullable: false, isUnique: true },
          { name: 'is_active', type: 'boolean', default: true },
          { name: 'last_connected_at', type: 'timestamptz', isNullable: true },
          { name: 'last_disconnected_at', type: 'timestamptz', isNullable: true },
          { name: 'last_heartbeat_at', type: 'timestamptz', isNullable: true },
          { name: 'connection_count', type: 'integer', default: 0 },
          { name: 'metadata', type: 'jsonb', isNullable: true },
          { name: 'created_at', type: 'timestamptz', default: 'now()' },
          { name: 'updated_at', type: 'timestamptz', default: 'now()' },
        ],
      }),
    );
    await queryRunner.createIndex(
      'agent_registrations',
      new TableIndex({ name: 'idx_agent_registrations_warehouse', columnNames: ['warehouse_id'] }),
    );
    await queryRunner.createIndex(
      'agent_registrations',
      new TableIndex({ name: 'idx_agent_registrations_key_prefix', columnNames: ['key_prefix'] }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropIndex('agent_registrations', 'idx_agent_registrations_key_prefix');
    await queryRunner.dropIndex('agent_registrations', 'idx_agent_registrations_warehouse');
    await queryRunner.dropTable('agent_registrations');
  }
}
