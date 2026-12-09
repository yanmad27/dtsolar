# Backend core (issue #1)

Core = `apps/api/src/core/**`, `apps/api/src/common/**`, `apps/api/src/database/migrations/helpers/**`, `packages/shared/src/core/**`
(CODEOWNERS-protected, `core-guard` needs the `core` label). Feature code **uses** core and never edits it. Need something? Open a `core` issue first.
Reference implementation: `apps/api/src/modules/customers`.

## What core gives you
| Need | Use |
|---|---|
| Tenant/audit/soft-delete columns | `TenantEntity` (`core/tenant.entity.ts`): `organizationId, createdBy, updatedBy, createdAt, updatedAt, deletedAt` |
| Org-scoped service | `extends TenantCrudService<E>` (`core/tenant-crud.service.ts`): `queryOwned(u, qb => …)` → `OwnedQuery` (`getMany/getOne/getCount/getManyAndCount/getRawOne/getRawMany/getPage`): inside `build` add any conditions/joins/order (any where form, `where`/`orWhere` allowed); core wraps ALL caller wheres in one bracket group and ANDs `<alias>.organization_id = :__tenant_<random>` at execution time on its own clone; non-SELECT queries or a changed main alias are rejected. Never keep/return the builder. Joined tenant tables must be constrained in the join condition, `findOwned(u, id)` (404 for missing/other tenant/malformed id), `assertOwned(Entity, id, u)` for foreign ids in bodies (404), `createOwned` (insert-only; id/org/audit stripped from caller data), `updateOwned(u, id, patch)` (404 if not owned; protected fields ignored), `softDeleteOwned`, `getPage(q, opts)` on the query; unique-key violations → 409 with `duplicateMessage` |
| Tenant source | only `@CurrentUser()` / `@CurrentOrg()` (verified JWT). Never read an org id from body/query/params |
| Errors | `appError('NOT_FOUND' \| 'CONFLICT' \| 'VALIDATION' \| 'FORBIDDEN' …, message?)` from `core/errors.ts` (central Vietnamese catalogue `ERRORS`). Wire shape stays `{statusCode, error, message, details?}` (filter in `common/`) |
| List envelope | `{ items, total, page, pageSize, summary? }` = `ListResponse<T,S>` (`@dt/shared`), build with `envelope()` |
| Pagination/sort DTO | `PageQuery` (`q, page ≤ 100000, pageSize ≤ 100, sort, order`); extend with your filters. `paginate()`/`this.page()` applies a **sort whitelist** (`{ publicKey: 'alias.column' }`, unknown keys → default) and a stable `id` tiebreak |
| LIKE | `likeContains(term)` / `escapeLike` – always escape user input |
| Validators | `trim`, `blankToNull`, `notNull` (NOT NULL columns: explicit `null` → 400), `IsDecimalId`, `isDecimalId` (IDs are decimal strings) |
| Default-deny | A route needs `@Public()`, `@AuthOnly()` (any authenticated user) or `@RequirePermissions(...)`; otherwise **403**. Class + handler permissions are merged (all required). |
| Decorators/guards (`common/`) | `@Public`, `@RequirePermissions(...)` (throws at boot on no args / unregistered codes), `@CurrentUser`, `@CurrentOrg`; global JwtAuthGuard → TenantGuard → PermissionsGuard |
| Permission grants in migrations | `grantPermissions(q, {ROLE: [codes]})` / `revokePermissions` (`database/migrations/helpers/permissions.ts`) – idempotent, all orgs; revoke matches codes exactly (no JSON_SEARCH wildcards) |

## Shared package layout (`@dt/shared`)
- `src/core/**` (protected): `ErrorBody`, `ListResponse`, page bounds consts, `LabelMap`/`labelOf`, roles + the permission registry (`definePermissions`, `ROLE_PERMISSIONS`).
- `src/features/<feature>.ts` (free): DTOs, enums, Vietnamese labels, **and the feature's permissions**. Append one `export * from './<feature>'` line to `src/features/index.ts`.
- Legacy base permissions (`PermissionCode` enum: dashboard/alerts/tickets/users/files/system) live in `features/base-permissions.ts`.

### Permissions without editing core
```ts
// packages/shared/src/features/sites.ts
export const SitePermission = definePermissions(
  { READ: 'sites:read', WRITE: 'sites:write' },
  { MANAGER: ['sites:read', 'sites:write'], TECHNICIAN: ['sites:read'], VIEWER: ['sites:read'] }, // OWNER always gets everything
);
```
`ROLE_PERMISSIONS` is a live view over the registry (used by seed + signup, so new orgs get your codes). **Existing orgs** need a grant migration (below).

## How to add a feature module (step by step)
1. **Shared** – `packages/shared/src/features/<feature>.ts`: enums (`as const` arrays + labels), `XxxDto`, `XxxInput`, `XxxListResponse = ListResponse<XxxDto, Summary>`, `XxxPermission`; add the export line to `features/index.ts`.
2. **Entity** – `apps/api/src/database/entities/<x>.entity.ts`: `extends TenantEntity` (from `../../core/tenant.entity`); tenant indexes start with `organizationId`; unique codes are `(organizationId, code)`.
3. **Migration** – `npm run migration:generate -w @dt/api -- src/database/migrations/<Name>` (migrations are the only schema truth; `synchronize: false`; never edit an applied one).
4. **Grant migration** – new file, e.g.
   ```ts
   import { grantPermissions, revokePermissions } from './helpers/permissions';
   const G = { OWNER: ['sites:read','sites:write'], MANAGER: ['sites:read','sites:write'], TECHNICIAN: ['sites:read'], VIEWER: ['sites:read'] };
   export class SitesPermissions<ts> implements MigrationInterface {
     name = 'SitesPermissions<ts>';
     up = (q: QueryRunner) => grantPermissions(q, G);
     down = (q: QueryRunner) => revokePermissions(q, G);
   }
   ```
5. **DTOs** – `modules/<x>/<x>.dto.ts`: validators from `core/validators`, list query `extends PageQuery`; messages in Vietnamese; required columns use `@notNull()` on update DTOs.
6. **Service**
   ```ts
   @Injectable()
   export class SitesService extends TenantCrudService<Site> {
     protected readonly notFoundMessage = 'Không tìm thấy công trình';
     protected readonly duplicateMessage = 'Mã công trình đã tồn tại';
     protected readonly alias = 's';
     constructor(@InjectRepository(Site) repo: Repository<Site>, ) { super(repo); }
     async create(u: AuthUser, dto: CreateSiteDto) {
       await this.assertOwned(Customer, dto.customerId, u, 'Không tìm thấy khách hàng'); // cross-entity refs → 404
       return toDto(await this.createOwned(u, dto));
     }
     async list(u: AuthUser, q: ListSitesQuery) {
       const { rows, total, page, pageSize } = await this.queryOwned(u, (qb) => {
         if (q.q) qb.andWhere('s.name LIKE :l', { l: likeContains(q.q) });
       }).getPage(q, { sortable: { name: 's.name' }, defaultSort: 'name' });
       return envelope(rows.map(toDto), total, page, pageSize);
     }
   }
   ```
7. **Controller** – `@Controller('sites')`, every handler `@RequirePermissions(SitePermission.READ|WRITE)`, take `@CurrentUser() u`, delegate to the service; `DELETE` → `204`.
8. **Module** – register in `app.module.ts` (and the entity in `database.module`/data-source entity list as customers does).
9. **e2e test checklist** (`apps/api/test/<x>.e2e-spec.ts`, model on `customers.e2e-spec.ts`): 401 without token; 403 per role lacking permission; CRUD happy path; validation 400 (null on required, bad ids, page bounds); **cross-tenant read/update/delete → 404 and foreign-id reference in a body → 404**; list envelope + LIKE with `%`/`_`; soft delete hides the row; audit fields set; grant migration idempotent and equal to `ROLE_PERMISSIONS`.
10. **Web** follows `docs/ui-core.md`; docs: add endpoints to `docs/api-contract.md`.

## Decisions (Lead, issue #1)
1. Shared core is `packages/shared/src/core/**` only; features live in `src/features/**` (CODEOWNERS, `core-guard` regex and CLAUDE.md updated).
2. Permissions are extended from the feature's own file through the registry; grants for existing orgs via migration helper. The applied `CustomersPermissions` migration is left untouched.
3. Tenant base is `TenantCrudService` + `assertOwned`; errors/pagination/validators under `core/`.
4. `apps/api/test/env.ts` **forces** `AUTH_THROTTLE_LIMIT=1000` (a copied `.env.example` sets 10 and would break e2e); `throttle.e2e-spec.ts` sets its own low value.
5. Unit tests: `apps/api/src/core/*.spec.ts` (jest picks up `src/**/*.spec.ts` as well as `test/*.e2e-spec.ts`).

## Notes
- `stripProtected` in `createOwned`/`updateOwned` is a **denylist** of server-controlled columns only. FK/relation ids from a body (e.g. `customerId`) are NOT checked by it: call `assertOwned(Entity, id, u)` for each.
- `OwnedQuery` relies on TypeORM 0.3.x `expressionMap` (wheres/queryType/aliases); `test/core.e2e-spec.ts` pins the behaviour (bypass cases: parameter override, clone, function conditions, delete/update/from).

## Known limits
- `PermissionCode` (enum) now covers only legacy base codes; feature codes come from their `XxxPermission` objects. Permission types are `string`.
- Error catalogue keeps the wire body unchanged (no machine `code` field).
- Registry is populated by importing the feature file (via `@dt/shared` barrel) – always import from `@dt/shared`.
