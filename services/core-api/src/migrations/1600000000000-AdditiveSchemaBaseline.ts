import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fresh-install baseline generated from the frozen entity metadata.
 * Existing enterprise installations are left untouched and continue through
 * the forward-only additive migrations that follow this one.
 */
export class AdditiveSchemaBaseline1600000000000 implements MigrationInterface {
  name = 'AdditiveSchemaBaseline1600000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('users')) return;
    const applicationTables: Array<{ name: string }> = await queryRunner.query(`
      SELECT table_name AS name
      FROM information_schema.tables
      WHERE table_schema = current_schema()
        AND table_type = 'BASE TABLE'
    `);
    const unexpected = applicationTables.filter((table) => table.name !== 'migrations');
    if (unexpected.length > 0) {
      throw new Error(`Refusing baseline against a partial schema: ${unexpected.map((table) => table.name).join(', ')}`);
    }
    const schema = await queryRunner.connection.driver.createSchemaBuilder().log();
    for (const query of schema.upQueries) {
      await queryRunner.query(query.query, query.parameters);
    }
  }

  public async down(): Promise<void> {
    throw new Error('The additive enterprise baseline is forward-only; restore a pre-migration backup to roll back.');
  }
}
