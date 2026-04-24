import { MigrationInterface, QueryRunner, TableColumn, TableIndex } from 'typeorm';

/**
 * Phase 2 Week 7 — tracking poller bookkeeping.
 *
 * Adds last_polled_at + last_poll_status to shipments so the poller can
 * cheaply pick its next batch without reprocessing the same shipment in a
 * tight loop. Indexed on (status, last_polled_at) so the poll query stays
 * O(batch).
 */
export class Phase2Week7TrackingPoller1777700000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumns('shipments', [
      new TableColumn({
        name: 'last_polled_at',
        type: 'timestamptz',
        isNullable: true,
      }),
      new TableColumn({
        name: 'last_poll_status',
        type: 'varchar',
        length: '16',
        isNullable: true,
        comment: 'ok | error | skipped',
      }),
      new TableColumn({
        name: 'last_poll_error',
        type: 'text',
        isNullable: true,
      }),
    ]);
    await queryRunner.createIndex(
      'shipments',
      new TableIndex({
        name: 'idx_shipments_poll_picker',
        columnNames: ['status', 'last_polled_at'],
      }),
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropIndex('shipments', 'idx_shipments_poll_picker');
    await queryRunner.dropColumn('shipments', 'last_poll_error');
    await queryRunner.dropColumn('shipments', 'last_poll_status');
    await queryRunner.dropColumn('shipments', 'last_polled_at');
  }
}
