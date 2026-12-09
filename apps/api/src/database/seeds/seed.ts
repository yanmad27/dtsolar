import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { PermissionCode, ROLE_LABELS, ROLE_PERMISSIONS, RoleCode } from '@dt/shared';
import { buildDataSourceOptions } from '../data-source';
import { Organization } from '../entities/organization.entity';
import { Role } from '../entities/role.entity';
import { User } from '../entities/user.entity';

const ORGS = [
  {
    code: 'DTSOLAR', name: 'Công ty DTSOLAR',
    users: [
      { email: 'admin@dtsolar.vn', fullName: 'Nguyễn Minh Quân', role: RoleCode.OWNER },
      { email: 'manager@dtsolar.vn', fullName: 'Trần Thu Trang', role: RoleCode.MANAGER },
      { email: 'tech@dtsolar.vn', fullName: 'Phạm Văn Đức', role: RoleCode.TECHNICIAN },
      { email: 'viewer@dtsolar.vn', fullName: 'Lê Văn Xem', role: RoleCode.VIEWER },
    ],
  },
  { code: 'DEMO2', name: 'Công ty Demo 2', users: [{ email: 'admin@demo2.vn', fullName: 'Admin Demo 2', role: RoleCode.OWNER }] },
];
// Demo password (documented in docs/api-contract.md, not a secret). Seed only.
const DEMO_PASSWORD = 'demo123';

/** Idempotent: safe to run repeatedly. Existing password hashes are left untouched. */
export async function runSeed(ds: DataSource): Promise<void> {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const o of ORGS) {
    await ds.transaction(async (m) => {
      let org = await m.findOne(Organization, { where: { code: o.code }, withDeleted: true });
      if (!org) org = await m.save(m.create(Organization, { code: o.code, name: o.name, isDemo: true }));
      // A public signup (or anything else) already owns this code: never add demo users into it.
      else if (!org.isDemo) throw new Error(`Seed refused: organization ${o.code} exists but is not a demo org (is_demo=0). Remove or rename it first.`);
      const roles = new Map<RoleCode, Role>();
      for (const code of Object.values(RoleCode)) {
        let r = await m.findOne(Role, { where: { organizationId: org.id, code } });
        if (!r) r = m.create(Role, { organizationId: org.id, code, createdBy: null, updatedBy: null });
        r.name = ROLE_LABELS[code];
        r.permissions = [...ROLE_PERMISSIONS[code]] as PermissionCode[];
        roles.set(code, await m.save(r));
      }
      for (const u of o.users) {
        const exists = await m.findOne(User, { where: { organizationId: org.id, email: u.email } });
        if (exists) {
          await m.update(User, exists.id, { roleId: roles.get(u.role)!.id, fullName: u.fullName });
        } else {
          await m.save(m.create(User, {
            organizationId: org.id, email: u.email, fullName: u.fullName, passwordHash: hash,
            roleId: roles.get(u.role)!.id, isActive: true, createdBy: null, updatedBy: null,
          }));
        }
      }
    });
  }
}

async function main() {
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await runSeed(ds);
    const [o, u, r] = await Promise.all([ds.getRepository(Organization).count(), ds.getRepository(User).count(), ds.getRepository(Role).count()]);
    console.log(`Seed OK: organizations=${o} roles=${r} users=${u}`);
  } finally {
    await ds.destroy();
  }
}
if (require.main === module) void main();
