import 'reflect-metadata';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { InjectRepository, TypeOrmModule } from '@nestjs/typeorm';
import { Brackets, DataSource, Repository, type SelectQueryBuilder } from 'typeorm';
import { AppModule } from '../src/app.module';
import { loadEnv } from '../src/config/env';
import { ciLike, likeContains } from '../src/core/pagination';
import { TenantCrudService } from '../src/core/tenant-crud.service';
import { Organization } from '../src/database/entities/organization.entity';
import { Customer } from '../src/database/entities/customer.entity';
import { revokePermissions } from '../src/database/migrations/helpers/permissions';

loadEnv();

@Injectable()
class Svc extends TenantCrudService<Customer> {
  protected readonly notFoundMessage = 'x';
  constructor(@InjectRepository(Customer) r: Repository<Customer>) { super(r); }
  q = (u: object, build: (qb: SelectQueryBuilder<Customer>) => void) => this.queryOwned(u as never, build);
  create = (u: object, d: object) => this.createOwned(u as never, d as never);
  update = (u: object, id: string, d: object) => this.updateOwned(u as never, id, d as never);
}

describe('core write helpers (DB)', () => {
  let app: { close(): Promise<void> };
  let ds: DataSource; let svc: Svc; let orgA: string; let orgB: string;
  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule, TypeOrmModule.forFeature([Customer])], providers: [Svc] }).compile();
    const a = await mod.init(); app = a; ds = a.get(DataSource); svc = a.get(Svc);
    const mk = async (n: string) => {
      const code = `CORE${n}${Date.now().toString(36)}`.toUpperCase();
      return (await ds.getRepository(Organization).save({ code, name: code })).id;
    };
    orgA = await mk('A'); orgB = await mk('B');
  });

  afterAll(async () => { await app?.close(); });

  it('createOwned with a foreign id inserts a new row and leaves the foreign row alone; update of foreign id → 404', async () => {
    const foreign = await svc.create({ userId: '1', organizationId: orgB }, { code: 'F1', name: 'Foreign' });
    const mine = await svc.create({ userId: '1', organizationId: orgA }, { id: foreign.id, organizationId: orgB, code: 'M1', name: 'Mine' });
    expect(mine.id).not.toBe(foreign.id);
    expect(mine.organizationId).toBe(orgA);
    const f = await ds.getRepository(Customer).findOneByOrFail({ id: foreign.id });
    expect([f.name, f.organizationId]).toEqual(['Foreign', orgB]);
    await expect(svc.update({ userId: '1', organizationId: orgA }, foreign.id, { name: 'Hacked' })).rejects.toBeInstanceOf(NotFoundException);
    expect((await ds.getRepository(Customer).findOneByOrFail({ id: foreign.id })).name).toBe('Foreign');
  });

  describe('queryOwned cannot be widened (SQL + DB)', () => {
    const only = async (build: (qb: SelectQueryBuilder<Customer>) => void, nonEmpty = true) => {
      const rows = await svc.q({ organizationId: orgA }, build).getMany();
      if (nonEmpty) expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.organizationId === orgA)).toBe(true);
    };
    beforeAll(async () => {
      await svc.create({ userId: '1', organizationId: orgA }, { code: 'OWN1', name: 'Own' });
      await svc.create({ userId: '1', organizationId: orgB }, { code: 'LEAK1', name: 'Leak' });
    });
    it('orWhere / where with OR stay inside the tenant group', async () => {
      await only((qb) => qb.where('1=1').orWhere('1=1'));
      await only((qb) => qb.where('1=1 OR 2=2'));
      const [sql] = svc.q({ organizationId: orgA }, (qb) => qb.where('a = 1').orWhere('b = 2')).getQueryAndParameters();
      expect(sql).toContain('WHERE ( (a = 1 OR b = 2) AND "e"."organization_id" = $1 )');
    });
    it('a) setParameter / setParameters / andWhere with :org cannot override the tenant parameter', async () => {
      await only((qb) => qb.andWhere('e.organization_id = :org', { org: orgB }), false);
      await only((qb) => qb.setParameters({ org: orgB, __tenant: orgB }).orWhere('1=1'));
      await only((qb) => qb.setParameter('org', orgB).orWhere('1=1'));
    });
    it('b) clone().orWhere() on a retained builder cannot widen', async () => {
      let kept!: SelectQueryBuilder<Customer>;
      const q = svc.q({ organizationId: orgA }, (qb) => { kept = qb; });
      kept.orWhere('1=1'); // mutating after build (before execution) is still wrapped
      const rows = await q.getMany();
      expect(rows.every((r) => r.organizationId === orgA)).toBe(true);
      await only((qb) => { qb.clone().orWhere('1=1'); qb.where('1=1').orWhere('1=1'); });
    });
    it('c) function / Brackets conditions are wrapped', async () => {
      await only((qb) => qb.andWhere(() => '1=1 OR 2=2'));
      await only((qb) => qb.where(new Brackets((w) => w.where('1=1').orWhere('2=2'))).orWhere('3=3'));
    });
    it('d) delete/update/from/expressionMap tampering is rejected or ineffective', async () => {
      await expect(svc.q({ organizationId: orgA }, (qb) => { qb.delete(); }).getMany()).rejects.toThrow(/SELECT/);
      await expect(svc.q({ organizationId: orgA }, (qb) => { qb.update({ name: 'x' } as never); }).getMany()).rejects.toThrow(/SELECT/);
      await expect(svc.q({ organizationId: orgA }, (qb) => { qb.from(Customer, 'z'); }).getMany()).rejects.toThrow(/./);
      await only((qb) => { qb.expressionMap.wheres = []; });
      expect(await ds.getRepository(Customer).countBy({ organizationId: orgB })).toBeGreaterThan(0);
    });
  });

  describe('queryOwned: object conditions and soft-deleted fixtures', () => {
    const uA = () => ({ userId: '1', organizationId: orgA });
    beforeAll(async () => {
      await svc.create(uA(), { code: 'OBJ-A', name: 'Obj shared' });
      await svc.create({ userId: '1', organizationId: orgB }, { code: 'OBJ-B', name: 'Obj shared' });
    });
    it('object where/andWhere/orWhere cannot reach another tenant (even naming organizationId)', async () => {
      const mine = await svc.q(uA(), (qb) => qb.where({ name: 'Obj shared' })).getMany();
      expect(mine.map((r) => r.code)).toEqual(['OBJ-A']);
      expect(await svc.q(uA(), (qb) => qb.where({ organizationId: orgB } as never)).getMany()).toEqual([]);
      expect(await svc.q(uA(), (qb) => qb.where({ code: 'OBJ-B' }).orWhere({ name: 'Obj shared' })).getMany().then((r) => r.map((x) => x.code))).toEqual(['OBJ-A']);
      expect(await svc.q(uA(), (qb) => qb.where({ code: 'OBJ-A' }).orWhere({ organizationId: orgB } as never)).getMany().then((r) => r.every((x) => x.organizationId === orgA))).toBe(true);
      const [sql] = svc.q(uA(), (qb) => qb.where({ code: 'OBJ-A' }).orWhere({ name: 'z' })).getQueryAndParameters();
      expect(sql).toMatch(/AND "e"."organization_id" = \$\d+/);
    });
    it('soft-deleted rows stay hidden; withDeleted() shows only the caller org\'s own deleted rows', async () => {
      const a = await svc.create(uA(), { code: 'SD-A', name: 'Soft A' });
      const b = await svc.create({ userId: '1', organizationId: orgB }, { code: 'SD-B', name: 'Soft B' });
      await ds.getRepository(Customer).softDelete([a.id, b.id]);
      expect(await svc.q(uA(), (qb) => qb.where({ code: 'SD-A' })).getMany()).toEqual([]);
      expect(await svc.q(uA(), (qb) => qb.where({ code: 'SD-B' })).getMany()).toEqual([]);
      const withDel = await svc.q(uA(), (qb) => qb.withDeleted().where('e.code IN (:...c)', { c: ['SD-A', 'SD-B'] })).getMany();
      expect(withDel.map((r) => r.code)).toEqual(['SD-A']); // never SD-B of the other tenant
      expect(await svc.q(uA(), (qb) => qb.withDeleted().where({ code: 'SD-B' }).orWhere('1=1')).getMany().then((r) => r.every((x) => x.organizationId === orgA))).toBe(true);
      expect(await svc.q(uA(), (qb) => qb.where(ciLike('e.code', ':p'), { p: likeContains('SD-') })).getCount()).toBe(0);
    });
  });

  it('revokePermissions uses exact matching in the DB', async () => {
    const qr = ds.createQueryRunner();
    const [role] = await ds.query("SELECT id, permissions FROM roles WHERE code = 'VIEWER' LIMIT 1");
    const orig = typeof role.permissions === 'string' ? JSON.parse(role.permissions) : role.permissions;
    await ds.query('UPDATE roles SET permissions = $1 WHERE id = $2', [JSON.stringify([...orig, 'site_a:read', 'siteXa:read']), role.id]);
    await revokePermissions(qr, { VIEWER: ['site_a:read'] });
    const [after] = await ds.query('SELECT permissions FROM roles WHERE id = $1', [role.id]);
    const perms: string[] = typeof after.permissions === 'string' ? JSON.parse(after.permissions) : after.permissions;
    expect(perms).toContain('siteXa:read');
    expect(perms).not.toContain('site_a:read');
    await ds.query('UPDATE roles SET permissions = $1 WHERE id = $2', [JSON.stringify(orig), role.id]);
    await qr.release();
  });
});
