import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RoleCode, type MeDto, type UserDto } from '@dt/shared';
import { Clock } from '../core/clock';
import { isDecimalId } from '../core/validators';
import type { AuthUser } from '../common/decorators';
import { Organization } from '../database/entities/organization.entity';
import { User } from '../database/entities/user.entity';

export function toUserDto(u: User, org: Organization): UserDto {
  return {
    id: u.id, organizationId: org.id, organizationCode: org.code, organizationName: org.name,
    email: u.email, fullName: u.fullName, role: u.role!.code as RoleCode, permissions: u.role!.permissions,
  };
}

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(Organization) private readonly orgs: Repository<Organization>,
    private readonly clock: Clock,
  ) {}

  async me(a: AuthUser): Promise<MeDto> {
    const { dto: user, org } = await this.load(a.organizationId, a.userId);
    const demo = await this.clock.demoNow(a.organizationId);
    const now = demo ?? (await this.clock.now(a.organizationId));
    return { ...user, orgNow: now.toISOString(), demoNow: demo ? demo.toISOString() : null, allowRealConnections: org.allowRealConnections };
  }

  async list(organizationId: string): Promise<UserDto[]> {
    const org = await this.orgs.findOneByOrFail({ id: organizationId });
    const rows = await this.users.find({ where: { organizationId }, relations: { role: true }, order: { id: 'ASC' } });
    // Users whose role was soft-deleted have no effective role: omitted rather than crashing.
    return rows.filter((u) => u.role).map((u) => toUserDto(u, org));
  }

  /** Always filtered by organization_id; cross-tenant ids look like missing rows (404). */
  async get(organizationId: string, id: string): Promise<UserDto> {
    return (await this.load(organizationId, id)).dto;
  }

  private async load(organizationId: string, id: string): Promise<{ dto: UserDto; org: Organization }> {
    if (!isDecimalId(id)) throw new NotFoundException('Không tìm thấy người dùng');
    const u = await this.users.findOne({ where: { organizationId, id }, relations: { role: true } });
    const org = u && (await this.orgs.findOne({ where: { id: organizationId } }));
    if (!u || !u.role || !org) throw new NotFoundException('Không tìm thấy người dùng');
    return { dto: toUserDto(u, org), org };
  }
}
