import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { RoleCode, type CreateTechnicianResponse, type TechnicianDto } from '@dt/shared';
import type { AuthUser } from '../../common/decorators';
import { appError, isDupKey } from '../../core/errors';
import { Role } from '../../database/entities/role.entity';
import { User } from '../../database/entities/user.entity';
import type { CreateTechnicianDto } from './technicians.dto';

/** No look-alike characters (0/O, 1/l/I): the password is read off a screen and typed once. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const generateTemporaryPassword = (length = 12): string => Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

interface Row { id: string; fullName: string; email: string; isActive: number; openTickets: string }
const toDto = (r: Row): TechnicianDto => ({ id: String(r.id), fullName: r.fullName, email: r.email, isActive: !!Number(r.isActive), openTickets: Number(r.openTickets) });

@Injectable()
export class TechniciansService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  /** Users of the caller's org whose role is TECHNICIAN (active or not), with their open ticket count. */
  async list(u: AuthUser): Promise<TechnicianDto[]> {
    const rows: Row[] = await this.ds.query(
      "SELECT u.`id` AS id, u.`full_name` AS fullName, u.`email` AS email, u.`is_active` AS isActive, (SELECT COUNT(*) FROM `tickets` t WHERE t.`organization_id` = u.`organization_id` AND t.`assignee_id` = u.`id` AND t.`deleted_at` IS NULL AND t.`status` <> 'hoan_thanh') AS openTickets FROM `users` u JOIN `roles` r ON r.`id` = u.`role_id` AND r.`organization_id` = u.`organization_id` AND r.`deleted_at` IS NULL WHERE u.`organization_id` = ? AND u.`deleted_at` IS NULL AND r.`code` = ? ORDER BY u.`full_name` ASC, u.`id` ASC",
      [u.organizationId, RoleCode.TECHNICIAN],
    );
    return rows.map(toDto);
  }

  /** Creates a TECHNICIAN inside the caller's org only. The temporary password is returned once and never stored in clear or logged. */
  async create(u: AuthUser, dto: CreateTechnicianDto): Promise<CreateTechnicianResponse> {
    const email = dto.email.trim().toLowerCase();
    const role = await this.ds.getRepository(Role).findOne({ where: { organizationId: u.organizationId, code: RoleCode.TECHNICIAN } });
    if (!role) throw appError('CONFLICT', 'Tổ chức chưa có vai trò Kỹ thuật viên');
    const temporaryPassword = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(temporaryPassword, 10);
    try {
      const user = await this.ds.getRepository(User).save(this.ds.getRepository(User).create({
        organizationId: u.organizationId, email, fullName: dto.fullName.trim(), passwordHash, roleId: role.id, isActive: true, createdBy: u.userId, updatedBy: u.userId,
      }));
      return { technician: { id: user.id, fullName: user.fullName, email: user.email, isActive: true, openTickets: 0 }, temporaryPassword };
    } catch (e) {
      if (isDupKey(e)) throw appError('CONFLICT', 'Email đã được sử dụng trong tổ chức');
      throw e;
    }
  }
}
