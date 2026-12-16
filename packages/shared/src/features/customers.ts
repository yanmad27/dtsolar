import { definePermissions } from '../core/permissions';
import type { ListResponse } from '../core/pagination';
import type { SiteLifecycleStage } from './sites';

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
  /** Only in the `GET /customers?deleted=true` listing (soft-deleted customers). */
  deletedAt?: string;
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

/** One KPI card: `delta = current - previous`, `deltaPct = delta / previous * 100` rounded to 1 decimal (null when previous is 0). */
export interface CustomerKpi {
  current: number;
  previous: number;
  delta: number;
  deltaPct: number | null;
  /** true when `previous` is an authored demo figure (R2) instead of computed from domain data. */
  authored?: boolean;
}

export interface CustomerSummary {
  total: number;
  enterprise: number;
  active: number;
  /** Customers CREATED in the last 7 days, still not deleted, per card. Counts creations only: a status change of an older customer is not included (unlike the KPI deltas). */
  newLast7Days: { total: number; enterprise: number; active: number };
  /** Cards "so với 7 ngày trước": previous = state at the start of the 7 VN-day window ending today (org clock). */
  kpis: { total: CustomerKpi; enterprise: CustomerKpi; active: CustomerKpi };
}

export const CUSTOMER_SORT_KEYS = ['name', 'type', 'province', 'siteCount', 'capacity', 'createdAt'] as const;
export type CustomerSortKey = (typeof CUSTOMER_SORT_KEYS)[number];

export interface CustomerSiteSummaryItem {
  id: string;
  name: string;
  capacityKwp: number;
  connectorVendor: string | null;
  status: string;
  lifecycleStage: SiteLifecycleStage;
}

/** `GET /customers/:id`: the customer plus its non-draft sites. */
export interface CustomerDetailDto extends CustomerDto {
  sites: { total: number; capacityMwp: number; items: CustomerSiteSummaryItem[] };
}

export type CustomerListResponse = ListResponse<CustomerDto, CustomerSummary> & { summary: CustomerSummary };
