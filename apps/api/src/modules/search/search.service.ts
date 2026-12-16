import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CustomerPermission, DevicePermission, SitePermission, TicketPermission, SEARCH_LIMIT_PER_SECTION as N, type SearchHit, type SearchResponse } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { ciLike, likeContains } from '../../core/pagination';
import { Customer } from '../../database/entities/customer.entity';
import { Device } from '../../database/entities/device.entity';
import { Site } from '../../database/entities/site.entity';
import { Ticket } from '../../database/entities/ticket.entity';

const join = (...p: Array<string | null | undefined>): string | null => p.filter(Boolean).join(' · ') || null;

@Injectable()
export class SearchService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async search(u: AuthUser, q: string): Promise<SearchResponse> {
    const like = likeContains(q);
    const has = (p: string) => u.permissions.includes(p);
    const org = u.organizationId;
    const [customers, sites, devices, tickets] = await Promise.all([
      has(CustomerPermission.READ) ? this.customers(org, like) : [],
      has(SitePermission.READ) ? this.sites(org, like) : [],
      has(DevicePermission.READ) ? this.devices(org, like) : [],
      has(TicketPermission.READ) ? this.tickets(org, like) : [],
    ]);
    return { customers, sites, devices, tickets };
  }

  private async customers(org: string, like: string): Promise<SearchHit[]> {
    const rows = await this.ds.getRepository(Customer).createQueryBuilder('c')
      .where('c.organizationId = :org', { org })
      .andWhere(`(${ciLike('c.name', ':like')} OR ${ciLike('c.code', ':like')})`, { like })
      .orderBy('c.name', 'ASC').addOrderBy('c.id', 'ASC').limit(N).getMany();
    return rows.map((c) => ({ id: c.id, label: c.name, sublabel: join(c.code, c.province), href: `/customers/${c.id}`, draft: false }));
  }

  private async sites(org: string, like: string): Promise<SearchHit[]> {
    const rows = await this.ds.getRepository(Site).createQueryBuilder('s')
      .where('s.organizationId = :org', { org })
      .andWhere(`(${ciLike('s.name', ':like')} OR ${ciLike('s.code', ':like')})`, { like })
      .orderBy('s.name', 'ASC').addOrderBy('s.id', 'ASC').limit(N).getMany();
    return rows.map((s) => ({ id: s.id, label: s.name, sublabel: join(s.code, s.province), href: `/sites/${s.id}/monitoring`, draft: s.status === 'ban_nhap' }));
  }

  private async devices(org: string, like: string): Promise<SearchHit[]> {
    const rows = await this.ds.getRepository(Device).createQueryBuilder('d')
      .innerJoin(Site, 's', 's.id = d.siteId AND s.organizationId = d.organizationId AND s.deletedAt IS NULL')
      .select(['d.id AS id', 'd.serial AS serial', 'd.model AS model', 'd.vendor AS vendor', 'd.siteId AS "siteId"', 's.name AS "siteName"', 's.status AS "siteStatus"'])
      .where('d.organizationId = :org', { org })
      .andWhere(`(${ciLike('d.serial', ':like')} OR ${ciLike('d.model', ':like')})`, { like })
      .orderBy('d.serial', 'ASC').addOrderBy('d.id', 'ASC').limit(N).getRawMany<{ id: string; serial: string; model: string | null; vendor: string; siteId: string; siteName: string; siteStatus: string }>();
    return rows.map((d) => ({ id: String(d.id), label: d.serial, sublabel: join(d.model ?? d.vendor, d.siteName), href: `/sites/${d.siteId}/monitoring`, draft: d.siteStatus === 'ban_nhap' }));
  }

  private async tickets(org: string, like: string): Promise<SearchHit[]> {
    const rows = await this.ds.getRepository(Ticket).createQueryBuilder('t')
      .where('t.organizationId = :org', { org })
      .andWhere(`(${ciLike('t.code', ':like')} OR ${ciLike('t.title', ':like')})`, { like })
      .orderBy('t.createdAt', 'DESC').addOrderBy('t.id', 'DESC').limit(N).getMany();
    return rows.map((t) => ({ id: t.id, label: t.code, sublabel: t.title, href: `/maintenance?ticket=${t.id}`, draft: false }));
  }
}
