import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import { InjectDataSource } from '@nestjs/typeorm';
import type { AuthResponse, UserDto } from '@dt/shared';
import { APP_ENV } from '../config/config.module';
import type { AppEnv } from '../config/env';
import { Organization } from '../database/entities/organization.entity';
import { RefreshTokenFamily } from '../database/entities/refresh-token-family.entity';
import { RefreshToken } from '../database/entities/refresh-token.entity';
import { User } from '../database/entities/user.entity';
import { toUserDto } from '../users/users.service';

const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const BAD_LOGIN = 'Thông tin đăng nhập không đúng';
const BAD_REFRESH = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại';

export interface AuthResult { body: AuthResponse; refreshToken: string }

@Injectable()
export class AuthService {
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
      if (row.revokedAt) {
        await this.revokeFamily(m, family); // replay
        return null;
      }
      const user = await m.findOne(User, { where: { id: row.userId, organizationId: row.organizationId }, relations: { role: true } });
      const org = user && (await m.findOne(Organization, { where: { id: user.organizationId } }));
      if (row.expiresAt.getTime() < Date.now() || !user || !org || !user.isActive || !user.role) {
        await this.revokeFamily(m, family);
        return null;
      }
      await m.update(RefreshToken, { id: row.id }, { revokedAt: new Date() });
      return this.issue(m, user, org, family.id);
    });
    if (!out) throw new UnauthorizedException(BAD_REFRESH);
    return out;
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
      sub: user.id, org: org.id, orgCode: org.code, role: dto.role, perms: dto.permissions,
    });
    const refreshToken = randomBytes(48).toString('base64url');
    await m.save(m.create(RefreshToken, {
      organizationId: org.id, userId: user.id, familyId, tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + this.env.refreshTtlDays * 86_400_000), revokedAt: null,
    }));
    return { body: { accessToken, expiresIn: this.env.accessTtlSeconds, user: dto }, refreshToken };
  }
}
