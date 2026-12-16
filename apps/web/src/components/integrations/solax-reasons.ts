/** Vietnamese copy for every `reason` the SolaX OAuth callback can redirect with (`/settings?solax=error&reason=…`). */
export const SOLAX_REASON_COPY: Record<string, string> = {
  invalid_request: 'Yêu cầu ủy quyền SolaX không hợp lệ. Vui lòng thử lại.',
  invalid_state: 'Phiên ủy quyền SolaX không hợp lệ hoặc đã hết hạn. Vui lòng bắt đầu lại.',
  denied: 'Ủy quyền SolaX đã bị từ chối hoặc bị hủy.',
  connection_busy: 'Kết nối SolaX đang đồng bộ dữ liệu. Vui lòng thử lại sau ít phút.',
  connection_unavailable: 'Kết nối SolaX không còn khả dụng hoặc đã bị thay đổi.',
  oauth_completed: 'Kết nối SolaX đã hoàn tất ủy quyền OAuth; không thể ủy quyền lại.',
  oauth_disabled: 'Đăng nhập SolaX (OAuth) đang tắt cho tổ chức demo. Liên hệ quản trị viên để bật lại.',
  exchange_failed: 'SolaX từ chối hoặc không phản hồi khi đổi mã ủy quyền. Vui lòng thử lại.',
  unavailable: 'Dịch vụ tạm thời không khả dụng. Vui lòng thử lại sau.',
};
export const SOLAX_REASON_FALLBACK = 'Không thể hoàn tất ủy quyền SolaX. Vui lòng thử lại.';
export function solaxReasonCopy(reason: string | null): string | null {
  if (!reason) return null;
  return Object.prototype.hasOwnProperty.call(SOLAX_REASON_COPY, reason) ? SOLAX_REASON_COPY[reason]! : SOLAX_REASON_FALLBACK;
}
