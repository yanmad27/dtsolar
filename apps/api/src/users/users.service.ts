import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RoleCode, type UserDto } from '@dt/shared';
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
  ) {}

  async me(a: AuthUser): Promise<UserDto> {
    return this.get(a.organizationId, a.userId);
  }

  async list(organizationId: string): Promise<UserDto[]> {
    const org = await this.orgs.findOneByOrFail({ id: organizationId });
    const rows = await this.users.find({ where: { organizationId }, relations: { role: true }, order: { id: 'ASC' } });
    // Users whose role was soft-deleted have no effective role: omitted rather than crashing.
    return rows.filter((u) => u.role).map((u) => toUserDto(u, org));
  }

  /** Always filtered by organization_id; cross-tenant ids look like missing rows (404). */
  async get(organizationId: string, id: string): Promise<UserDto> {
    if (!/^\d+$/.test(id)) throw new NotFoundException('Không tìm thấy người dùng');
    const u = await this.users.findOne({ where: { organizationId, id }, relations: { role: true } });
    const org = u && (await this.orgs.findOne({ where: { id: organizationId } }));
    if (!u || !u.role || !org) throw new NotFoundException('Không tìm thấy người dùng');
    return toUserDto(u, org);
  }
}
