import type { DataSource, EntityManager } from 'typeorm';
import { Organization } from '../../database/entities/organization.entity';

export const DEMO_CAP_MESSAGE = 'Tổ chức demo chỉ được có một kết nối dữ liệu thật';
export const DEMO_LOCK_MESSAGE = 'Kết nối thật trong tổ chức demo đã được khóa; liên hệ quản trị viên để thay đổi';
export const DEMO_NATIVE_ONLY_MESSAGE = 'Tổ chức demo chỉ nhận kết nối API trực tiếp, không dùng bridge';
export const DEMO_SITE_LOCKED_MESSAGE = 'Công trình đang dùng kết nối dữ liệu thật của tổ chức demo nên không thể xóa';
export const DEMO_OAUTH_DONE_MESSAGE = 'Kết nối thật trong tổ chức demo đã hoàn tất ủy quyền OAuth; không thể ủy quyền lại';

export const DEMO_OAUTH_DISABLED_MESSAGE = 'Đăng nhập SolaX (OAuth) đang tắt cho tổ chức demo; liên hệ quản trị viên để bật lại';

/** A demo org that carries the migration/seed-set allowance for ONE real connection. Reads the org row (not the JWT). */
export async function isFlaggedDemoOrg(db: DataSource | EntityManager, organizationId: string): Promise<boolean> {
  const org = await db.getRepository(Organization).findOneBy({ id: organizationId });
  return !!org && org.isDemo && org.allowRealConnections;
}

/** Off-switch for the SolaX OAuth sign-in: applies to flagged demo orgs only, and only until an operator sets `organizations.solax_oauth_enabled = 1`. */
export async function isSolaxOauthDisabled(db: DataSource | EntityManager, organizationId: string): Promise<boolean> {
  const org = await db.getRepository(Organization).findOneBy({ id: organizationId });
  return !!org && org.isDemo && org.allowRealConnections && !org.solaxOauthEnabled;
}
