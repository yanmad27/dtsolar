import { definePermissions } from '../core/permissions';
import type { ListResponse } from '../core/pagination';

/** Customers contract (docs/api-contract.md). IDs are decimal strings. */
export const CustomerPermission = definePermissions(
  { READ: 'customers:read', WRITE: 'customers:write' },
  { MANAGER: ['customers:read', 'customers:write'], TECHNICIAN: ['customers:read'], VIEWER: ['customers:read'] },
);

export const CUSTOMER_TYPES = ['doanh_nghiep', 'ho_san_xuat', 'ho_gia_dinh'] as const;
export type CustomerType = (typeof CUSTOMER_TYPES)[number];
export const CUSTOMER_STATUSES = ['active', 'inactive'] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  doanh_nghiep: 'Doanh nghiệp', ho_san_xuat: 'Hộ sản xuất', ho_gia_dinh: 'Hộ gia đình',
};
export const CUSTOMER_STATUS_LABELS: Record<CustomerStatus, string> = { active: 'Đang hoạt động', inactive: 'Tạm ngừng' };

export interface CustomerDto {
  id: string;
  code: string;
  name: string;
  type: CustomerType;
  status: CustomerStatus;
  taxCode: string | null;
  contactName: string | null;
  /** Form of address, e.g. "Anh"; `contactTitle` is the role. */
  contactSalutation: string | null;
  contactTitle: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  province: string | null;
  notes: string | null;
  /** Sites/capacity arrive with D3; until then 0 / null. */
  siteCount: number;
  capacityMwp: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerInput {
  code?: string;
  name: string;
  type?: CustomerType;
  status?: CustomerStatus;
  taxCode?: string | null;
  contactName?: string | null;
  contactSalutation?: string | null;
  contactTitle?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  province?: string | null;
  notes?: string | null;
}

export interface CustomerSummary {
  total: number;
  enterprise: number;
  active: number;
  /** Customers created in the last 7 days, per card. */
  newLast7Days: { total: number; enterprise: number; active: number };
}

export type CustomerListResponse = ListResponse<CustomerDto, CustomerSummary> & { summary: CustomerSummary };
