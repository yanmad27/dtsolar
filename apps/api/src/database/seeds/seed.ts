import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { ROLE_LABELS, ROLE_PERMISSIONS, RoleCode } from '@dt/shared';
import { buildDataSourceOptions } from '../data-source';
import { Organization } from '../entities/organization.entity';
import { Role } from '../entities/role.entity';
import { User } from '../entities/user.entity';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { SeedStep } from './seed-step';
import { asDemoProfile } from './demo-profile';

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

/** Idempotent: safe to run repeatedly. Existing password hashes are left untouched. Orgs/users first, then the ordered steps. */
export async function runSeed(ds: DataSource): Promise<void> {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const o of ORGS) {
    await ds.transaction(async (m) => {
      let org = await m.findOne(Organization, { where: { code: o.code }, withDeleted: true });
      if (!org) org = await m.save(m.create(Organization, { code: o.code, name: o.name, isDemo: true, allowRealConnections: o.code === 'DTSOLAR' }));
      // A public signup (or anything else) already owns this code: never add demo users into it.
      else if (!org.isDemo) throw new Error(`Seed refused: organization ${o.code} exists but is not a demo org (is_demo=0). Remove or rename it first.`);
      // Fresh DBs: the migration ran before DTSOLAR existed, so the seed (demo org + code DTSOLAR only) sets the PoC allowance too.
      if (o.code === 'DTSOLAR' && org.isDemo && !org.allowRealConnections) { org.allowRealConnections = true; await m.save(org); }
      const roles = new Map<RoleCode, Role>();
      for (const code of Object.values(RoleCode)) {
        let r = await m.findOne(Role, { where: { organizationId: org.id, code } });
        if (!r) r = m.create(Role, { organizationId: org.id, code, createdBy: null, updatedBy: null });
        r.name = ROLE_LABELS[code];
        r.permissions = [...ROLE_PERMISSIONS[code]] ;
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
  const dt = await ds.getRepository(Organization).findOneByOrFail({ code: 'DTSOLAR' });
  // ctx.now is the REAL time of the run. DTSOLAR's data is anchored on its own frozen clock (organizations.demo_now, set by steps/10-org-clock),
  // which the steps read from the org row; ctx.now only feeds an org WITHOUT demo_now (real-clock behaviour). See docs/api-contract.md "Demo clock".
  const now = new Date();
  for (const step of await loadSeedSteps()) await step.run({ ds, organizationId: dt.id, now, profile: asDemoProfile(dt.demoProfile) });
}

/** Every `steps/<NN>-<name>.(ts|js)` default export, in filename order. Adding a step never edits this runner. */
export async function loadSeedSteps(): Promise<SeedStep[]> {
  const dir = join(__dirname, 'steps');
  const files = readdirSync(dir).filter((f) => /^\d+-.+\.(ts|js)$/.test(f) && !f.endsWith('.d.ts')).sort();
  return Promise.all(files.map(async (f) => ((await import(join(dir, f))) as { default: SeedStep }).default));
}

async function main() {
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await runSeed(ds);
    const [o, u, r] = await Promise.all([ds.getRepository(Organization).count(), ds.getRepository(User).count(), ds.getRepository(Role).count()]);
    const [[smp], [dly], [wx]] = await Promise.all(['telemetry_samples', 'telemetry_daily', 'site_weather_samples'].map((t) => ds.query(`SELECT COUNT(*) AS n FROM "${t}"`) as Promise<{ n: string }[]>));
    console.log(`Seed OK: organizations=${o} roles=${r} users=${u} telemetry_samples=${smp.n} telemetry_daily=${dly.n} weather_samples=${wx.n}`);
  } finally {
    await ds.destroy();
  }
}
if (require.main === module) void main();
