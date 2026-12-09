import { ConflictException, Inject, Logger, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { InjectDataSource } from '@nestjs/typeorm';
import { ROLE_LABELS, ROLE_PERMISSIONS, RoleCode, type AuthResponse, type SignupRequest, type UserDto } from '@dt/shared';
import { APP_ENV } from '../config/config.module';
import type { AppEnv } from '../config/env';
import { Organization } from '../database/entities/organization.entity';
import { RefreshTokenFamily } from '../database/entities/refresh-token-family.entity';
import { RefreshToken } from '../database/entities/refresh-token.entity';
import { Role } from '../database/entities/role.entity';
import { User } from '../database/entities/user.entity';
import { toUserDto } from '../users/users.service';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const BAD_LOGIN = 'Thông tin đăng nhập không đúng';
const DUP_ORG = 'Mã doanh nghiệp đã tồn tại, vui lòng chọn mã khác';
const BAD_REFRESH = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại';

export interface AuthResult { body: AuthResponse; refreshToken: string }

@Injectable()
export class AuthService {
  private readonly log = new Logger(AuthService.name);

  constructor(
    @Inject(APP_ENV) private readonly env: AppEnv,
    private readonly jwt: JwtService,
    @InjectDataSource() private readonly ds: DataSource,
    @InjectRepository(Organization) private readonly orgs: Repository<Organization>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async login(organizationCode: string, email: string, password: string): Promise<AuthResult> {
    const org = await this.orgs.findOne({ where: { code: organizationCode.trim().toUpperCase() } });
    const user = org
      ? await this.users.findOne({ where: { organizationId: org.id, email: email.trim().toLowerCase() }, relations: { role: true } })
      : null;
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    // A user whose role was soft-deleted has no active role: same uniform 401.
    if (!org || !user || !ok || !user.isActive || !user.role) throw new UnauthorizedException(BAD_LOGIN);
    return this.ds.transaction(async (m) => {
      const family = await m.save(m.create(RefreshTokenFamily, { organizationId: org.id, userId: user.id, revokedAt: null }));
      return this.issue(m, user, org, family.id);
    });
  }

  /** Creates a tenant (org, default roles, OWNER, first session) in one transaction. Input is pre-normalised by SignupDto. */
  async signup(b: SignupRequest): Promise<AuthResult> {
    const code = b.organizationCode.trim().toUpperCase();
    const email = b.email.trim().toLowerCase();
    if (this.env.signupReservedCodes.includes(code)) throw new ConflictException(DUP_ORG);
    // withDeleted: the unique index also covers soft-deleted organizations.
    if (await this.orgs.findOne({ where: { code }, withDeleted: true })) throw new ConflictException(DUP_ORG);
    const passwordHash = await bcrypt.hash(b.password, 10);
    try {
      return await this.ds.transaction(async (m) => {
        const org = await m.save(m.create(Organization, { code, name: b.organizationName.trim() }));
        const roles = new Map<RoleCode, Role>();
        for (const rc of Object.values(RoleCode)) {
          roles.set(rc, await m.save(m.create(Role, {
            organizationId: org.id, code: rc, name: ROLE_LABELS[rc], permissions: [...ROLE_PERMISSIONS[rc]] ,
            createdBy: null, updatedBy: null,
          })));
        }
        const owner = roles.get(RoleCode.OWNER)!;
        const user = await m.save(m.create(User, {
          organizationId: org.id, email, fullName: b.fullName.trim(), passwordHash, roleId: owner.id, isActive: true,
          createdBy: null, updatedBy: null,
        }));
        user.role = owner;
        const family = await m.save(m.create(RefreshTokenFamily, { organizationId: org.id, userId: user.id, revokedAt: null }));
        return await this.issue(m, user, org, family.id);
      });
    } catch (e) {
      // Lost a race on the unique org code.
      if ((e as { code?: string }).code === 'ER_DUP_ENTRY') throw new ConflictException(DUP_ORG);
      throw e;
    }
  }

  /**
   * Rotation, replay detection and logout all take the same row lock on the family
   * (SELECT ... FOR UPDATE), so a revoked family can never receive a new live token.
   */
  async refresh(raw: string | undefined): Promise<AuthResult> {
    if (!raw) throw new UnauthorizedException(BAD_REFRESH);
    const hash = sha256(raw);
    const probe = await this.ds.getRepository(RefreshToken).findOne({ where: { tokenHash: hash } });
    if (!probe) throw new UnauthorizedException(BAD_REFRESH);

    const out = await this.ds.transaction(async (m): Promise<AuthResult | null> => {
      const family = await this.lockFamily(m, probe.familyId);
      if (!family || family.revokedAt) return null;
      // Re-read under the lock: a concurrent rotation may have consumed it meanwhile.
      const row = await m.findOne(RefreshToken, { where: { tokenHash: hash } });
      if (!row) return null;
      let graceHit = false;
      if (row.revokedAt) {
        // Only the immediately-previous token, inside the grace window, is forgiven (lost-response reload).
        if (!(await this.isGraceHit(m, row))) {
          await this.revokeFamily(m, family); // replay
          return null;
        }
        graceHit = true;
      }
      const user = await m.findOne(User, { where: { id: row.userId, organizationId: row.organizationId }, relations: { role: true } });
      const org = user && (await m.findOne(Organization, { where: { id: user.organizationId } }));
      if (row.expiresAt.getTime() < Date.now() || !user || !org || !user.isActive || !user.role) {
        await this.revokeFamily(m, family);
        return null;
      }
      if (graceHit) {
        // The live successor was never delivered to the browser: retire it and rotate forward.
        await m.update(RefreshToken, { familyId: family.id, revokedAt: IsNull() }, { revokedAt: new Date() });
        this.log.log(JSON.stringify({ event: 'auth.refresh.grace', familyId: family.id, userId: user.id }));
      } else {
        await m.update(RefreshToken, { id: row.id }, { revokedAt: new Date() });
      }
      return this.issue(m, user, org, family.id);
    });
    if (!out) throw new UnauthorizedException(BAD_REFRESH);
    return out;
  }

  /** `row` is revoked: true if it was rotated within the grace window and is the family's immediate predecessor. */
  private async isGraceHit(m: EntityManager, row: RefreshToken): Promise<boolean> {
    const grace = this.env.refreshGraceSeconds;
    if (grace <= 0 || !row.revokedAt || Date.now() - row.revokedAt.getTime() > grace * 1000) return false;
    const live = await m.findOne(RefreshToken, { where: { familyId: row.familyId, revokedAt: IsNull() }, order: { id: 'DESC' } });
    if (!live) return false;
    const prev = await m.createQueryBuilder(RefreshToken, 't')
      .where('t.familyId = :f AND t.id < :id', { f: row.familyId, id: live.id }).orderBy('t.id', 'DESC').getOne();
    return prev?.id === row.id;
  }

  async logout(raw: string | undefined): Promise<void> {
    if (!raw) return;
    const probe = await this.ds.getRepository(RefreshToken).findOne({ where: { tokenHash: sha256(raw) } });
    if (!probe) return;
    await this.ds.transaction(async (m) => {
      const family = await this.lockFamily(m, probe.familyId);
      if (family) await this.revokeFamily(m, family);
    });
  }

  private lockFamily(m: EntityManager, id: string): Promise<RefreshTokenFamily | null> {
    return m.findOne(RefreshTokenFamily, { where: { id }, lock: { mode: 'pessimistic_write' } });
  }

  private async revokeFamily(m: EntityManager, family: RefreshTokenFamily): Promise<void> {
    const now = new Date();
    if (!family.revokedAt) await m.update(RefreshTokenFamily, { id: family.id }, { revokedAt: now });
    await m.update(RefreshToken, { familyId: family.id, revokedAt: IsNull() }, { revokedAt: now });
  }

  private async issue(m: EntityManager, user: User, org: Organization, familyId: string): Promise<AuthResult> {
    const dto: UserDto = toUserDto(user, org);
    const accessToken = await this.jwt.signAsync({
      sub: user.id, org: org.id, orgCode: org.code, demo: org.isDemo, role: dto.role, perms: dto.permissions,
    });
    const refreshToken = randomBytes(48).toString('base64url');
    await m.save(m.create(RefreshToken, {
      organizationId: org.id, userId: user.id, familyId, tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + this.env.refreshTtlDays * 86_400_000), revokedAt: null,
    }));
    return { body: { accessToken, expiresIn: this.env.accessTtlSeconds, user: dto }, refreshToken };
  }
}
