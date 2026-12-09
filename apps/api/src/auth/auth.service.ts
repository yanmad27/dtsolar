import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { IsNull, Repository } from 'typeorm';
import type { AuthResponse, UserDto } from '@dt/shared';
import { APP_ENV } from '../config/config.module';
import type { AppEnv } from '../config/env';
import { Organization } from '../database/entities/organization.entity';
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
    @InjectRepository(Organization) private readonly orgs: Repository<Organization>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RefreshToken) private readonly tokens: Repository<RefreshToken>,
  ) {}

  async login(organizationCode: string, email: string, password: string): Promise<AuthResult> {
    const org = await this.orgs.findOne({ where: { code: organizationCode.trim().toUpperCase() } });
    const user = org
      ? await this.users.findOne({ where: { organizationId: org.id, email: email.trim().toLowerCase() }, relations: { role: true } })
      : null;
    const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
    if (!org || !user || !ok || !user.isActive) throw new UnauthorizedException(BAD_LOGIN);
    return this.issue(user, org, randomUUID());
  }

  async refresh(raw: string | undefined): Promise<AuthResult> {
    if (!raw) throw new UnauthorizedException(BAD_REFRESH);
    const row = await this.tokens.findOne({ where: { tokenHash: sha256(raw) } });
    if (!row) throw new UnauthorizedException(BAD_REFRESH);
    // Atomic rotation: only one caller can flip revoked_at from NULL.
    const res = await this.tokens.update({ id: row.id, revokedAt: IsNull() }, { revokedAt: new Date() });
    if (!res.affected) {
      // Replay of an already-rotated/revoked token: burn the whole family.
      await this.revokeFamily(row.familyId);
      throw new UnauthorizedException(BAD_REFRESH);
    }
    if (row.expiresAt.getTime() < Date.now()) throw new UnauthorizedException(BAD_REFRESH);
    const user = await this.users.findOne({ where: { id: row.userId, organizationId: row.organizationId }, relations: { role: true } });
    const org = user && (await this.orgs.findOne({ where: { id: user.organizationId } }));
    if (!user || !org || !user.isActive) throw new UnauthorizedException(BAD_REFRESH);
    return this.issue(user, org, row.familyId);
  }

  async logout(raw: string | undefined): Promise<void> {
    if (!raw) return;
    const row = await this.tokens.findOne({ where: { tokenHash: sha256(raw) } });
    if (row) await this.revokeFamily(row.familyId);
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.tokens.update({ familyId, revokedAt: IsNull() }, { revokedAt: new Date() });
  }

  private async issue(user: User, org: Organization, familyId: string): Promise<AuthResult> {
    const dto: UserDto = toUserDto(user, org);
    const accessToken = await this.jwt.signAsync({
      sub: user.id, org: org.id, orgCode: org.code, role: dto.role, perms: dto.permissions,
    });
    const refreshToken = randomBytes(48).toString('base64url');
    await this.tokens.save(this.tokens.create({
      organizationId: org.id, userId: user.id, familyId, tokenHash: sha256(refreshToken),
      expiresAt: new Date(Date.now() + this.env.refreshTtlDays * 86_400_000), revokedAt: null,
    }));
    return { body: { accessToken, expiresIn: this.env.accessTtlSeconds, user: dto }, refreshToken };
  }
}
