import 'reflect-metadata';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { ROLE_LABELS, ROLE_PERMISSIONS, RoleCode } from '@dt/shared';
import { buildDataSourceOptions } from '../data-source';
import { Customer } from '../entities/customer.entity';
import { Organization } from '../entities/organization.entity';
import { Role } from '../entities/role.entity';
import { User } from '../entities/user.entity';
import { seedDtsolarAlerts } from './dtsolar-alerts';
import { seedDtsolarSites, seedDtsolarTelemetry } from './dtsolar-sites';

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
// DTSOLAR's demo customers (ported from the former in-memory demo seed). Inserted once by (org, code); later edits are kept.
const DTSOLAR_CUSTOMERS = [
  ['Công ty CP Năng lượng Long An', 'Trần Văn Hùng', 'Giám đốc', 'Long An', 'doanh_nghiep'],
  ['Công ty TNHH Kho lạnh Bình Dương', 'Lê Thị Mai', 'Giám đốc vận hành', 'Bình Dương', 'doanh_nghiep'],
  ['Nhà máy Chế biến Thủy sản Cần Thơ', 'Phạm Quốc Bảo', 'Quản đốc', 'Cần Thơ', 'doanh_nghiep'],
  ['Trang trại Tây Ninh', 'Võ Thanh Tùng', 'Chủ trang trại', 'Tây Ninh', 'ho_san_xuat'],
  ['Công ty CP Dệt may Đồng Nai', 'Đặng Thu Hà', 'Trưởng phòng kỹ thuật', 'Đồng Nai', 'doanh_nghiep'],
  ['Tập đoàn Vật liệu Xây dựng Bình Thuận', 'Huỳnh Minh Khoa', 'Giám đốc kỹ thuật', 'Bình Thuận', 'doanh_nghiep'],
  ['Công ty TNHH Gốm sứ Bà Rịa', 'Ngô Hoài Nam', 'Giám đốc', 'Bà Rịa - Vũng Tàu', 'doanh_nghiep'],
  ['Khu công nghiệp Đà Nẵng', 'Bùi Ngọc Lan', 'Trưởng ban quản lý', 'Đà Nẵng', 'doanh_nghiep'],
] as const;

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
  const customers = ds.getRepository(Customer);
  for (const [i, [name, contactName, contactTitle, province, type]] of DTSOLAR_CUSTOMERS.entries()) {
    const code = `KH-${String(i + 1).padStart(4, '0')}`;
    if (await customers.findOne({ where: { organizationId: dt.id, code }, withDeleted: true })) continue;
    await customers.save(customers.create({
      organizationId: dt.id, code, name, type, status: 'active', contactName, contactTitle, province,
      phone: `090${(1234560 + i * 1111).toString().slice(0, 7)}`, createdBy: null, updatedBy: null,
    }));
  }
  await seedDtsolarSites(ds, dt.id);
  await seedDtsolarTelemetry(ds, dt.id);
  await seedDtsolarAlerts(ds, dt.id);
}

async function main() {
  const ds = await new DataSource(buildDataSourceOptions()).initialize();
  try {
    await runSeed(ds);
    const [o, u, r] = await Promise.all([ds.getRepository(Organization).count(), ds.getRepository(User).count(), ds.getRepository(Role).count()]);
    const [[smp], [dly], [wx]] = await Promise.all(['telemetry_samples', 'telemetry_daily', 'site_weather_samples'].map((t) => ds.query(`SELECT COUNT(*) AS n FROM \`${t}\``) as Promise<{ n: string }[]>));
    console.log(`Seed OK: organizations=${o} roles=${r} users=${u} telemetry_samples=${smp.n} telemetry_daily=${dly.n} weather_samples=${wx.n}`);
  } finally {
    await ds.destroy();
  }
}
if (require.main === module) void main();
