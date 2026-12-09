import { Controller, Get, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthOnly, CurrentUser, type AuthUser } from '../common/decorators';
import { Organization } from '../database/entities/organization.entity';

@Controller('organizations')
export class OrganizationsController {
  constructor(@InjectRepository(Organization) private readonly orgs: Repository<Organization>) {}

  /** The caller's own organization (id comes from the JWT only). */
  @AuthOnly()
  @Get('current')
  async current(@CurrentUser() u: AuthUser) {
    const o = await this.orgs.findOne({ where: { id: u.organizationId } });
    if (!o) throw new NotFoundException('Không tìm thấy tổ chức');
    return { id: o.id, code: o.code, name: o.name };
  }
}
