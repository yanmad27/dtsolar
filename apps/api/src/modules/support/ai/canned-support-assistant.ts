import { Injectable } from '@nestjs/common';
import type { SupportChatResponse } from '@dt/shared';
import { looksLikeMalfunction } from '../knowledge/app-guide';
import { SupportAssistant, type SupportAssistantInput } from './support-assistant';

const TOPICS: { re: RegExp; text: string }[] = [
  { re: /(đăng nhập|login|mật khẩu|quên)/i, text: 'Vào trang Đăng nhập, nhập mã tổ chức, email và mật khẩu. Nếu quên mật khẩu hoặc bị khóa, hãy liên hệ quản trị viên của tổ chức.' },
  { re: /(đăng ký|tạo (công ty|tổ chức)|signup)/i, text: 'Từ trang chủ, chọn Đăng ký để tạo tổ chức mới: nhập tên công ty, mã tổ chức, họ tên, email và mật khẩu.' },
  { re: /(thêm|tạo).{0,15}khách hàng|khách hàng/i, text: 'Vào Khách hàng ở thanh bên trái, bấm "Thêm khách hàng" rồi nhập thông tin liên hệ. Khách hàng là bước đầu tiên trước khi thêm công trình.' },
  { re: /(thêm|tạo).{0,15}(công trình|trạm|site)|công trình/i, text: 'Vào Công trình → "Thêm công trình": chọn khách hàng, nhập công suất (kWp), hãng inverter, số serial và chọn kết nối (connector) theo hãng.' },
  { re: /inverter|connector|kết nối|huawei|sungrow|growatt/i, text: 'Mỗi công trình chọn hãng inverter và connector tương ứng khi thêm công trình. Hệ thống hỗ trợ nhiều hãng, hãng được hiển thị trên màn hình công trình.' },
  { re: /(giám sát|biểu đồ|sản lượng|theo (ngày|tháng|năm))/i, text: 'Vào Giám sát, chọn công trình để xem biểu đồ sản lượng theo ngày, tháng hoặc năm. Dữ liệu mô phỏng được ghi chú "mô phỏng".' },
  { re: /(phân tích|nguyên nhân|ai\b|độ tin cậy|bằng chứng)/i, text: 'Mở một cảnh báo trong Cảnh báo để xem phân tích nguyên nhân bằng AI, gồm bằng chứng và độ tin cậy, kèm gợi ý bước xử lý.' },
  { re: /cảnh báo|alert/i, text: 'Màn hình Cảnh báo liệt kê cảnh báo theo mức Cao, Trung bình, Thấp. Bấm vào một cảnh báo để xem chi tiết và phân tích AI.' },
  { re: /(phiếu|bảo trì|kỹ thuật viên|ticket)/i, text: 'Vào Bảo trì để xem bảng phiếu. Phiếu đi qua 4 trạng thái: Mới tạo → Đang xử lý → Chờ khách xác nhận → Hoàn thành. Có thể gán kỹ thuật viên cho từng phiếu.' },
  { re: /(trạng thái|hoàn thành|chờ khách)/i, text: 'Trạng thái phiếu bảo trì: Mới tạo, Đang xử lý, Chờ khách xác nhận, Hoàn thành. Kéo thả hoặc đổi trạng thái trong phiếu để cập nhật.' },
  { re: /(báo cáo|report|xuất)/i, text: 'Vào Báo cáo để xem các báo cáo tổng hợp về công trình, sản lượng và bảo trì.' },
  { re: /(quyền|phân quyền|vai trò|không thấy (nút|màn hình|menu))/i, text: 'Mỗi vai trò có quyền khác nhau. Nếu không thấy một nút hoặc màn hình, tài khoản có thể chưa được cấp quyền; hãy liên hệ quản trị viên tổ chức.' },
  { re: /(mô phỏng|dữ liệu giả|demo)/i, text: 'Những số liệu có nhãn "mô phỏng" là dữ liệu minh họa, chưa lấy từ thiết bị thật.' },
  { re: /(tổng quan|dashboard|trang chủ)/i, text: 'Tổng quan hiển thị số công trình, cảnh báo, phiếu bảo trì và các chỉ số tác động của tổ chức bạn.' },
  { re: /(báo lỗi|gửi lỗi)/i, text: 'Bấm nút "Báo lỗi" trong ứng dụng, mô tả sự cố và chọn gửi kèm thông tin chẩn đoán. Đội kỹ thuật sẽ nhận được báo cáo.' },
];

export const CANNED_DEFAULT = 'Mình chưa có câu trả lời cho câu hỏi này. Bạn có thể bấm "Báo lỗi" để gửi mô tả cho đội kỹ thuật.';
export const CANNED_MALFUNCTION_HINT = '\n\nNếu bạn gặp sự cố, hãy bấm "Báo lỗi" để đội kỹ thuật nhận thông tin và hỗ trợ bạn.';

@Injectable()
export class CannedSupportAssistant extends SupportAssistant {
  async reply(input: SupportAssistantInput): Promise<SupportChatResponse> {
    return cannedReply(input);
  }
}

export function cannedReply(input: SupportAssistantInput): SupportChatResponse {
  const last = [...input.messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const malfunction = looksLikeMalfunction(last);
  const hit = TOPICS.find((t) => t.re.test(last));
  if (!hit) return { reply: CANNED_DEFAULT, mode: 'canned', suggestReport: true };
  return { reply: malfunction ? hit.text + CANNED_MALFUNCTION_HINT : hit.text, mode: 'canned', suggestReport: malfunction };
}
