import { NotFoundException } from '@nestjs/common';
import { PAGE_MAX, PAGE_SIZE_MAX, ROLE_PERMISSIONS, RoleCode, definePermissions } from '@dt/shared';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { appError, isDupKey } from './errors';
import { PageQuery, escapeLike, likeContains, paginate, resolvePage } from './pagination';
import { TenantCrudService, assertOwned } from './tenant-crud.service';
import { isDecimalId } from './validators';
import { AuthOnly, Public, RequirePermissions } from '../common/decorators';
import { PermissionsGuard } from '../common/guards';
import { Reflector } from '@nestjs/core';
import { grantPermissions, revokePermissions } from '../database/migrations/helpers/permissions';

describe('LIKE escape', () => {
  it('escapes %, _ and backslash', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
    expect(likeContains('a%')).toBe('%a\\%%');
  });
});

describe('pagination bounds', () => {
  it('clamps page and pageSize', () => {
    expect(resolvePage({})).toEqual({ page: 1, pageSize: 10 });
    expect(resolvePage({ page: -5, pageSize: -1 })).toEqual({ page: 1, pageSize: 1 });
    expect(resolvePage({ page: 10 ** 9, pageSize: 10 ** 6 })).toEqual({ page: PAGE_MAX, pageSize: PAGE_SIZE_MAX });
  });
  it('rejects out-of-range values in the DTO', async () => {
    const bad = plainToInstance(PageQuery, { page: String(PAGE_MAX + 1), pageSize: '101', order: 'sideways' });
    expect((await validate(bad)).map((e) => e.property).sort()).toEqual(['order', 'page', 'pageSize']);
    expect(await validate(plainToInstance(PageQuery, { page: '2', pageSize: '100', sort: 'name', order: 'desc' }))).toHaveLength(0);
  });
  it('sorts only by whitelisted keys, always with an id tiebreak', async () => {
    const calls: unknown[][] = [];
    const qb: Record<string, unknown> = { alias: 'c' };
    for (const m of ['orderBy', 'addOrderBy', 'skip', 'take']) qb[m] = (...a: unknown[]) => { calls.push([m, ...a]); return qb; };
    qb.getManyAndCount = async () => [[], 0];
    await paginate(qb as never, { sort: 'password; DROP', order: 'desc', page: 3, pageSize: 5 }, { sortable: { name: 'c.name' }, defaultSort: 'name' });
    expect(calls).toEqual([['orderBy', 'c.name', 'ASC'], ['addOrderBy', 'c.id', 'ASC'], ['skip', 10], ['take', 5]]);
  });
});

describe('validators / errors', () => {
  it('decimal ids', () => {
    for (const v of ['0', '12', '007', '9223372036854775807', '9223372036854775806', '1000000000000000000', '09223372036854775807']) expect(isDecimalId(v)).toBe(true);
    for (const v of ['9223372036854775808', '9223372036854775810', '9999999999999999999', '10000000000000000000', '18446744073709551615', '1'.repeat(20)]) expect(isDecimalId(v)).toBe(false);
    for (const v of ['-1', '1.5', '', 'abc', '1'.repeat(21), 12, null]) expect(isDecimalId(v)).toBe(false);
  });
  it('catalogue errors use Vietnamese text and right status', () => {
    expect(appError('NOT_FOUND').getStatus()).toBe(404);
    expect(appError('NOT_FOUND', 'Không tìm thấy khách hàng').message).toBe('Không tìm thấy khách hàng');
    expect(isDupKey({ code: '23505' })).toBe(true);
  });
});

describe('tenant scoping', () => {
  const makeRepo = (found: unknown) => {
    const where: unknown[][] = [];
    const qb = { where: (...a: unknown[]) => { where.push(a); return qb; }, andWhere: () => qb };
    const findOne = jest.fn().mockResolvedValue(found);
    return { where, findOne, repo: { createQueryBuilder: () => qb, findOne, manager: { getRepository: () => ({ findOne }) } } };
  };
  class Svc extends TenantCrudService<never> {
    protected readonly notFoundMessage = 'Không tìm thấy X';
    constructor(r: unknown) { super(r as never); }
    f = (org: string, id: string) => this.findOwned({ organizationId: org }, id);
    a = (org: string, id: unknown) => this.assertOwned(class {} as never, id, { organizationId: org });
  }

  it('findOwned queries with the caller org and 404s when missing or malformed', async () => {
    const { repo, findOne } = makeRepo(null);
    const svc = new Svc(repo);
    await expect(svc.f('7', '5')).rejects.toBeInstanceOf(NotFoundException);
    expect(findOne).toHaveBeenCalledWith({ where: { id: '5', organizationId: '7' } });
    await expect(svc.f('7', '5 OR 1=1')).rejects.toThrow('Không tìm thấy X');
    expect(findOne).toHaveBeenCalledTimes(1);
  });
  it('assertOwned returns the row for the same org and 404s otherwise', async () => {
    const ok = makeRepo({ id: '9' });
    await expect(new Svc(ok.repo).a('7', '9')).resolves.toEqual({ id: '9' });
    expect(ok.findOne).toHaveBeenCalledWith({ where: { id: '9', organizationId: '7' } });
    const none = makeRepo(null);
    await expect(assertOwned(none.repo.manager as never, class {} as never, '9', '8')).rejects.toBeInstanceOf(NotFoundException);
    await expect(new Svc(none.repo).a('7', undefined)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('revokePermissions NULL', () => {
  it('treats NULL permissions as empty', async () => {
    const q = { query: jest.fn().mockResolvedValueOnce([{ id: '1', permissions: null }]) };
    await expect(revokePermissions(q as never, { VIEWER: ['a:b'] })).resolves.toBeUndefined();
    expect(q.query).toHaveBeenCalledTimes(1);
  });
});

describe('write protection', () => {
  class T extends TenantCrudService<never> {
    protected readonly notFoundMessage = 'x';
    constructor(r: unknown) { super(r as never); }
    c = (d: object) => this.createOwned({ userId: '1', organizationId: '7' } as never, d as never);
    u = (id: string, d: object) => this.updateOwned({ userId: '1', organizationId: '7' } as never, id, d as never);
  }
  it('createOwned strips id/org/audit from caller data', async () => {
    const create = jest.fn((x) => x); const save = jest.fn(async (x) => x);
    await new T({ create, save }).c({ id: '99', organizationId: '8', createdBy: '5', name: 'n' });
    expect(create).toHaveBeenCalledWith({ name: 'n', organizationId: '7', createdBy: '1', updatedBy: '1' });
  });
  it('updateOwned 404s for foreign ids without saving, and ignores protected fields', async () => {
    const save = jest.fn(async (x) => x);
    const findOne = jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: '5', organizationId: '7', name: 'a' });
    const t = new T({ findOne, save });
    await expect(t.u('5', { name: 'b' })).rejects.toBeInstanceOf(NotFoundException);
    expect(save).not.toHaveBeenCalled();
    await t.u('5', { name: 'b', organizationId: '8', id: '6' });
    expect(save).toHaveBeenCalledWith({ id: '5', organizationId: '7', name: 'b', updatedBy: '1' });
  });
});

describe('permission registry', () => {
  it('features extend ROLE_PERMISSIONS without touching core; OWNER gets all', () => {
    definePermissions({ X: 'spec-feature:x' }, { VIEWER: ['spec-feature:x'] });
    expect(ROLE_PERMISSIONS[RoleCode.OWNER]).toContain('spec-feature:x');
    expect(ROLE_PERMISSIONS[RoleCode.VIEWER]).toContain('spec-feature:x');
    expect(ROLE_PERMISSIONS[RoleCode.TECHNICIAN]).not.toContain('spec-feature:x');
  });
  it('rejects grants of undeclared codes', () => {
    expect(() => definePermissions({ A: 'a:a' }, { VIEWER: ['b:b'] })).toThrow();
  });
});

describe('grant/revoke migration helpers', () => {
  it('grant appends only missing codes (read-modify-write on jsonb) and skips untouched rows', async () => {
    const q = { query: jest.fn() };
    q.query.mockResolvedValueOnce([{ id: '1', permissions: ['a:read'] }, { id: '2', permissions: JSON.stringify(['a:read', 'a:write']) }]).mockResolvedValue(undefined);
    await grantPermissions(q as never, { OWNER: ['a:read', 'a:write', 'a:write'] });
    const [sel] = q.query.mock.calls[0];
    expect(sel).toMatch(/WHERE "code" = \$1/);
    expect(sel).not.toMatch(/organization_id/);
    expect(q.query).toHaveBeenCalledTimes(2);
    expect(q.query.mock.calls[1][0]).toMatch(/\$1::jsonb WHERE "id" = \$2/);
    expect(q.query.mock.calls[1][1]).toEqual([JSON.stringify(['a:read', 'a:write']), '1']);
  });
  it('revoke removes only exact matches (wildcard look-alikes survive) and skips untouched rows', async () => {
    const q = { query: jest.fn() };
    q.query.mockResolvedValueOnce([
      { id: '1', permissions: JSON.stringify(['site_a:read', 'siteXa:read', 'x:y']) },
      { id: '2', permissions: ['other:read'] },
    ]).mockResolvedValue(undefined);
    await revokePermissions(q as never, { VIEWER: ['site_a:read'] });
    expect(q.query).toHaveBeenCalledTimes(2);
    expect(q.query.mock.calls[1][1]).toEqual([JSON.stringify(['siteXa:read', 'x:y']), '1']);
  });
});

describe('RequirePermissions validation', () => {
  it('rejects empty and unregistered codes, accepts registered ones', () => {
    expect(() => RequirePermissions()).toThrow(/Public/);
    expect(() => RequirePermissions('nope:read')).toThrow(/unregistered/);
    expect(() => RequirePermissions('customers:read')).not.toThrow();
  });
});

describe('default-deny PermissionsGuard', () => {
  @RequirePermissions('customers:write')
  class Strict {
    @RequirePermissions('customers:read') both() { return 1; }
    @AuthOnly() authOnly() { return 1; }
    @Public() open() { return 1; }
  }
  class Bare {
    unannotated() { return 1; }
    @AuthOnly() me() { return 1; }
    @RequirePermissions('customers:read') read() { return 1; }
    @Public() open() { return 1; }
  }
  const guard = new PermissionsGuard(new Reflector());
  const run = (cls: new () => object, h: string, perms: string[]) => guard.canActivate({
    getType: () => 'http', getClass: () => cls, getHandler: () => (cls.prototype as Record<string, never>)[h],
    switchToHttp: () => ({ getRequest: () => ({ user: { permissions: perms } }) }),
  } as never);
  it('denies un-annotated handlers, allows @AuthOnly / @Public / satisfied permissions', () => {
    expect(() => run(Bare, 'unannotated', ['customers:read'])).toThrow(/quyền/);
    expect(run(Bare, 'me', [])).toBe(true);
    expect(run(Bare, 'open', [])).toBe(true);
    expect(run(Bare, 'read', ['customers:read'])).toBe(true);
    expect(() => run(Bare, 'read', [])).toThrow();
  });
  it('handler-level permissions never weaken a class-level requirement (both required)', () => {
    expect(() => run(Strict, 'both', ['customers:read'])).toThrow();
    expect(run(Strict, 'both', ['customers:read', 'customers:write'])).toBe(true);
  });
  it('class-level requirement still applies to @AuthOnly handlers (non-empty need wins)', () => {
    expect(() => run(Strict, 'authOnly', [])).toThrow();
  });
  it('skips only non-http/non-ws contexts (ws is enforced since F2, see test/guards.e2e-spec.ts)', () => {
    expect(guard.canActivate({ getType: () => 'rpc' } as never)).toBe(true);
  });
});
