import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds customers:read/write to every existing org's roles (idempotent). Mirrors ROLE_PERMISSIONS in @dt/shared. */
const GRANTS: [string, string[]][] = [
  ['OWNER', ['customers:read', 'customers:write']],
  ['MANAGER', ['customers:read', 'customers:write']],
  ['TECHNICIAN', ['customers:read']],
  ['VIEWER', ['customers:read']],
];

export class CustomersPermissions1796800000001 implements MigrationInterface {
  name = 'CustomersPermissions1796800000001';

  public async up(q: QueryRunner): Promise<void> {
    for (const [role, perms] of GRANTS) {
      for (const p of perms) {
        await q.query(
          'UPDATE `roles` SET `permissions` = JSON_ARRAY_APPEND(`permissions`, \'$\', ?) WHERE `code` = ? AND NOT JSON_CONTAINS(`permissions`, JSON_QUOTE(?))',
          [p, role, p],
        );
      }
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const p of ['customers:read', 'customers:write']) {
      await q.query(
        'UPDATE `roles` SET `permissions` = JSON_REMOVE(`permissions`, JSON_UNQUOTE(JSON_SEARCH(`permissions`, \'one\', ?))) WHERE JSON_SEARCH(`permissions`, \'one\', ?) IS NOT NULL',
        [p, p],
      );
    }
  }
}
