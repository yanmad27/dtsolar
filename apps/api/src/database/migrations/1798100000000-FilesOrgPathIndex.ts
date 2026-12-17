import { MigrationInterface, QueryRunner } from 'typeorm';

/** #376: lookups of files by (organization, relative_path), e.g. the reclaim live-row re-check and path ownership checks. */
export class FilesOrgPathIndex1798100000000 implements MigrationInterface {
  name = 'FilesOrgPathIndex1798100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE INDEX IF NOT EXISTS "idx_files_org_path" ON "files" ("organization_id", "relative_path")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "public"."idx_files_org_path"`);
  }
}
