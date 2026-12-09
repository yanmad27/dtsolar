import type { ChecklistItem, Severity, TicketEventType, TicketStatus } from '@dt/shared';
import { vn } from './dtsolar-fixture';

/**
 * Pure, deterministic DTSOLAR technicians and tickets (docs/demo-fixture-spec.md section 7): 94 rows = 2 old open (A) + 32 completed
 * 07-13/01 (P) + 19 started before 14/01 and completed in the window (K) + 19 created and completed in the window (M) + 22 open
 * created in the window (C). The event times reproduce the KPIs 24/12/4/38 (current) and 21/11/6/32 (previous) and the board 6/12/4/38.
 * Natural key: ticket `code`. Nothing is dated after demo_now (20/01/2025 12:45 VN).
 */
export const TECHNICIANS: { email: string; fullName: string }[] = [
  { email: 'hung.nguyen@dtsolar.vn', fullName: 'Nguyễn Văn Hưng' },
  { email: 'duy.pham@dtsolar.vn', fullName: 'Phạm Quốc Duy' },
  { email: 'hai.vo@dtsolar.vn', fullName: 'Võ Đức Hải' },
  { email: 'tam.tran@dtsolar.vn', fullName: 'Trần Minh Tâm' },
  { email: 'nam.do@dtsolar.vn', fullName: 'Đỗ Thành Nam' },
  { email: 'phuc.le@dtsolar.vn', fullName: 'Lê Hoàng Phúc' },
];
/** The ticket linked to alert #9 (spec 7.6). */
export const DRAWER_TICKET = 'BT-250116-0043';
export const DRAWER_ALERT_KEY = 'alert-fx-09';
export const DRAWER_NOTE = 'Đã kiểm tra log: lỗi mất truyền thông. Đang thay cáp mạng và kiểm tra lại kết nối với SCADA.';
export const DRAWER_ATTACHMENTS = [
  { name: 'BT-250116-0043-log-inverter-INV-02.txt', mime: 'text/plain' },
  { name: 'BT-250116-0043-anh-hien-truong.jpg', mime: 'image/jpeg' },
];

const SITES = ['long-an-1', 'binh-duong-kho-lanh', 'can-tho', 'tay-ninh', 'tram-mai-can-tho']; // the 5 named sites, cycled by row number
const POOL = ['Kiểm tra cảnh báo nhiệt độ inverter', 'Vệ sinh tấm pin định kỳ', 'Thay thế cầu chì DC string', 'Kiểm tra mất kết nối thiết bị giám sát', 'Siết lại đầu nối DC',
  'Cập nhật firmware inverter', 'Kiểm tra sụt giảm sản lượng theo chuỗi', 'Thay quạt tản nhiệt inverter', 'Kiểm tra hệ thống tiếp địa', 'Khảo sát bóng che khu vực mái'];
const PRIORITY: Record<string, Severity> = { ca: 'cao', tb: 'trung_binh', th: 'thap' };
const CHECKLIST = ['Kiểm tra cảnh báo và log inverter', 'Kiểm tra nguồn DC (điện áp, dòng)', 'Kiểm tra nguồn AC và CB', 'Xử lý nguyên nhân (khởi động lại / thay thế)', 'Kiểm tra vận hành sau xử lý (≥ 30 phút)'];
const DONE_BY_STATUS: Record<TicketStatus, number> = { moi_tao: 0, dang_xu_ly: 2, cho_khach_xac_nhan: 4, hoan_thanh: 5 };
const NOTE_BY_STATUS: Record<TicketStatus, string | null> = {
  moi_tao: null, dang_xu_ly: 'Đã tiếp nhận và đang xử lý tại hiện trường.', cho_khach_xac_nhan: 'Đã xử lý xong, chờ khách hàng xác nhận.', hoan_thanh: 'Khách hàng đã xác nhận hoàn tất.',
};

/** The 12 visible cards (spec 7.4): code -> [issue (also the title), site slug, assignee email]. */
const VISIBLE: Record<string, [string, string, string]> = {
  'BT-250120-0078': ['Cảnh báo giảm sản lượng bất thường (string 3)', 'long-an-1', 'hung.nguyen@dtsolar.vn'],
  'BT-250120-0076': ['Inverter IV-02 báo lỗi quá nhiệt', 'binh-duong-kho-lanh', 'tam.tran@dtsolar.vn'],
  'BT-250119-0075': ['Vệ sinh tấm pin định kỳ (khu B)', 'tram-mai-can-tho', 'phuc.le@dtsolar.vn'],
  'BT-250116-0043': ['Inverter INV-02 ngừng hoạt động (mất kết nối)', 'long-an-1', 'duy.pham@dtsolar.vn'],
  'BT-250118-0067': ['Sản lượng thấp hơn 15% so với dự báo (khu vực A)', 'can-tho', 'nam.do@dtsolar.vn'],
  'BT-250118-0065': ['Kiểm tra và siết lại đầu nối DC (dự phòng)', 'tay-ninh', 'hai.vo@dtsolar.vn'],
  'BT-250115-0038': ['Đã thay quạt tản nhiệt inverter IV-03', 'binh-duong-kho-lanh', 'hung.nguyen@dtsolar.vn'],
  'BT-250114-0032': ['Đã vệ sinh tấm pin và hoàn tất kiểm tra', 'can-tho', 'phuc.le@dtsolar.vn'],
  'BT-250114-0031': ['Đã thay cầu chì DC string 6', 'long-an-1', 'duy.pham@dtsolar.vn'],
  'BT-250113-0027': ['Đã xử lý lỗi chạm đất và hệ thống hoạt động ổn định', 'tay-ninh', 'hai.vo@dtsolar.vn'],
  'BT-250113-0026': ['Đã cập nhật firmware inverter (IV-01)', 'binh-duong-kho-lanh', 'nam.do@dtsolar.vn'],
  'BT-250112-0022': ['Hoàn tất bảo trì định kỳ Q1: vệ sinh, kiểm tra và siết nối', 'tram-mai-can-tho', 'hung.nguyen@dtsolar.vn'],
};

type Row = [n: number, code: string, group: 'A' | 'P' | 'K' | 'M' | 'C', prio: string, created: string, started: string | null, waiting: string | null, done: string | null, due: string, updated: string | null, visible?: 1];
// [row, code, group, priority, created, -> dang_xu_ly, -> cho_khach_xac_nhan, -> hoan_thanh, due, explicit updated_at, visible]; times "MM-DD HH:mm" VN (2025)
const ROWS: Row[] = [
  [1, 'BT-250108-0002', 'A', 'tb', '01-08 09:10', null, null, null, '01-11', null],
  [2, 'BT-250109-0003', 'A', 'th', '01-09 10:00', '01-09 11:00', '01-10 16:00', null, '01-12', null],
  [3, 'BT-250105-0001', 'P', 'tb', '01-05 08:00', '01-05 10:00', '01-06 15:05', '01-07 09:00', '01-07', null],
  [4, 'BT-250105-0002', 'P', 'th', '01-05 09:10', '01-05 11:10', '01-06 15:06', '01-07 09:07', '01-07', null],
  [5, 'BT-250105-0003', 'P', 'tb', '01-05 10:20', '01-05 12:20', '01-06 15:07', '01-07 09:14', '01-07', null],
  [6, 'BT-250105-0004', 'P', 'ca', '01-05 11:30', '01-05 13:30', '01-06 15:08', '01-07 09:21', '01-07', null],
  [7, 'BT-250105-0005', 'P', 'tb', '01-05 12:40', '01-05 14:40', '01-06 15:09', '01-07 09:28', '01-07', null],
  [8, 'BT-250106-0001', 'P', 'th', '01-06 08:00', '01-06 10:00', '01-07 15:05', '01-08 09:00', '01-08', null],
  [9, 'BT-250106-0002', 'P', 'tb', '01-06 09:10', '01-06 11:10', '01-07 15:06', '01-08 09:07', '01-08', null],
  [10, 'BT-250106-0003', 'P', 'ca', '01-06 10:20', '01-06 12:20', '01-07 15:07', '01-08 09:14', '01-08', null],
  [11, 'BT-250106-0004', 'P', 'tb', '01-06 11:30', '01-06 13:30', '01-07 15:08', '01-08 09:21', '01-08', null],
  [12, 'BT-250106-0005', 'P', 'th', '01-06 12:40', '01-06 14:40', '01-07 15:09', '01-08 09:28', '01-08', null],
  [13, 'BT-250107-0001', 'P', 'tb', '01-07 08:00', '01-07 10:00', '01-08 15:05', '01-09 09:00', '01-09', null],
  [14, 'BT-250107-0002', 'P', 'ca', '01-07 09:10', '01-07 11:10', '01-08 15:06', '01-09 09:07', '01-09', null],
  [15, 'BT-250107-0003', 'P', 'tb', '01-07 10:20', '01-07 12:20', '01-08 15:07', '01-09 09:14', '01-09', null],
  [16, 'BT-250107-0004', 'P', 'th', '01-07 11:30', '01-07 13:30', '01-08 15:08', '01-09 09:21', '01-09', null],
  [17, 'BT-250108-0001', 'P', 'tb', '01-08 08:00', '01-08 10:00', '01-09 15:05', '01-10 09:00', '01-10', null],
  [18, 'BT-250108-0003', 'P', 'ca', '01-08 09:10', '01-08 11:10', '01-09 15:06', '01-10 09:07', '01-10', null],
  [19, 'BT-250108-0004', 'P', 'tb', '01-08 10:20', '01-08 12:20', '01-09 15:07', '01-10 09:14', '01-10', null],
  [20, 'BT-250108-0005', 'P', 'th', '01-08 11:30', '01-08 13:30', '01-09 15:08', '01-10 09:21', '01-10', null],
  [21, 'BT-250108-0006', 'P', 'tb', '01-08 12:40', '01-08 14:40', '01-09 15:09', '01-10 09:28', '01-10', null],
  [22, 'BT-250109-0001', 'P', 'ca', '01-09 08:00', '01-09 10:00', '01-10 15:05', '01-11 09:00', '01-11', null],
  [23, 'BT-250109-0002', 'P', 'tb', '01-09 09:10', '01-09 11:10', '01-10 15:06', '01-11 09:07', '01-11', null],
  [24, 'BT-250109-0006', 'P', 'th', '01-09 10:20', '01-09 12:20', '01-10 15:07', '01-11 09:14', '01-11', null],
  [25, 'BT-250109-0009', 'P', 'tb', '01-09 11:30', '01-09 13:30', '01-10 15:08', '01-11 09:21', '01-11', null],
  [26, 'BT-250110-0001', 'P', 'ca', '01-10 08:00', '01-10 10:00', '01-11 15:05', '01-12 09:00', '01-12', null],
  [27, 'BT-250110-0005', 'P', 'tb', '01-10 09:10', '01-10 11:10', '01-11 15:06', '01-12 09:07', '01-12', null],
  [28, 'BT-250110-0007', 'P', 'th', '01-10 10:20', '01-10 12:20', '01-11 15:07', '01-12 09:14', '01-12', null],
  [29, 'BT-250110-0008', 'P', 'tb', '01-10 11:30', '01-10 13:30', '01-11 15:08', '01-12 09:21', '01-12', null],
  [30, 'BT-250110-0009', 'P', 'ca', '01-10 12:40', '01-10 14:40', '01-11 15:09', '01-12 09:28', '01-12', null],
  [31, 'BT-250111-0001', 'P', 'tb', '01-11 08:00', '01-11 10:00', '01-12 15:05', '01-13 09:00', '01-13', null],
  [32, 'BT-250111-0002', 'P', 'th', '01-11 09:10', '01-11 11:10', '01-12 15:06', '01-13 09:07', '01-13', null],
  [33, 'BT-250111-0005', 'P', 'tb', '01-11 10:20', '01-11 12:20', '01-12 15:07', '01-13 09:14', '01-13', null],
  [34, 'BT-250111-0008', 'P', 'ca', '01-11 11:30', '01-11 13:30', '01-12 15:08', '01-13 09:21', '01-13', null],
  [35, 'BT-250109-0004', 'K', 'tb', '01-09 10:11', '01-09 11:21', '01-16 09:21', '01-16 10:21', '01-14', null],
  [36, 'BT-250109-0005', 'K', 'tb', '01-09 10:19', '01-14 10:44', '01-20 11:29', '01-20 12:29', '01-16', null],
  [37, 'BT-250109-0007', 'K', 'ca', '01-09 11:12', '01-09 12:22', '01-16 10:22', '01-16 11:22', '01-15', null],
  [38, 'BT-250109-0008', 'K', 'ca', '01-09 11:20', '01-14 11:45', '01-20 09:30', '01-20 10:30', '01-17', null],
  [39, 'BT-250110-0002', 'K', 'tb', '01-10 08:09', '01-10 09:19', '01-15 10:19', '01-15 11:19', '01-18', null],
  [40, 'BT-250110-0003', 'K', 'tb', '01-10 08:17', '01-14 08:42', '01-19 09:27', '01-19 10:27', '01-14', null],
  [41, 'BT-250110-0004', 'K', 'th', '01-10 09:10', '01-10 10:20', '01-15 11:20', '01-15 12:20', '01-19', null],
  [42, 'BT-250110-0006', 'K', 'th', '01-10 09:18', '01-14 09:43', '01-19 10:28', '01-19 11:28', '01-15', null],
  [43, 'BT-250111-0003', 'K', 'tb', '01-11 10:07', '01-11 11:17', '01-14 08:00', '01-14 12:17', '01-16', null],
  [44, 'BT-250111-0004', 'K', 'tb', '01-11 10:15', '01-14 10:40', '01-18 10:25', '01-18 11:25', '01-18', null],
  [45, 'BT-250111-0006', 'K', 'ca', '01-11 11:08', '01-11 12:18', '01-15 09:18', '01-15 10:18', '01-17', null],
  [46, 'BT-250111-0007', 'K', 'ca', '01-11 11:16', '01-14 11:41', '01-18 11:26', '01-18 12:26', '01-19', null],
  [47, 'BT-250112-0001', 'K', 'tb', '01-12 08:05', '01-12 09:15', '01-14 08:00', '01-14 10:15', '01-12', null],
  [48, 'BT-250112-0002', 'K', 'tb', '01-12 08:13', '01-14 08:38', '01-17 11:23', '01-17 12:23', '01-16', null],
  [49, 'BT-250112-0003', 'K', 'th', '01-12 09:06', '01-12 10:16', '01-14 08:00', '01-14 11:16', '01-15', null],
  [50, 'BT-250112-0004', 'K', 'th', '01-12 09:14', '01-14 09:39', '01-17 09:24', '01-17 10:24', '01-17', null],
  [51, 'BT-250112-0022', 'K', 'th', '01-12 10:00', '01-12 11:00', '01-14 08:30', '01-14 09:40', '01-13', '01-20 12:40', 1],
  [52, 'BT-250113-0026', 'K', 'tb', '01-13 08:30', '01-13 09:30', '01-14 07:50', '01-14 09:00', '01-13', '01-20 12:41', 1],
  [53, 'BT-250113-0027', 'K', 'ca', '01-13 09:00', '01-13 10:00', '01-14 08:10', '01-14 09:20', '01-13', '01-20 12:42', 1],
  [54, 'BT-250114-0030', 'M', 'th', '01-14 09:20', '01-14 10:20', '01-14 12:05', '01-14 13:05', '01-15', null],
  [55, 'BT-250114-0033', 'M', 'tb', '01-14 10:21', '01-14 11:21', '01-14 12:06', '01-14 13:06', '01-15', null],
  [56, 'BT-250114-0034', 'M', 'ca', '01-14 11:22', '01-14 12:22', '01-15 10:17', '01-15 11:17', '01-16', null],
  [57, 'BT-250115-0039', 'M', 'tb', '01-15 09:23', '01-15 10:23', '01-15 12:08', '01-15 13:08', '01-16', null],
  [58, 'BT-250115-0041', 'M', 'th', '01-15 10:24', '01-15 11:24', '01-16 09:19', '01-16 10:19', '01-17', null],
  [59, 'BT-250116-0045', 'M', 'ca', '01-16 09:26', '01-16 10:26', '01-16 12:11', '01-16 13:11', '01-17', null],
  [60, 'BT-250116-0047', 'M', 'tb', '01-16 10:27', '01-16 11:27', '01-17 09:22', '01-17 10:22', '01-18', null],
  [61, 'BT-250116-0048', 'M', 'tb', '01-16 11:25', '01-16 12:25', '01-16 13:10', '01-16 14:10', '01-17', null],
  [62, 'BT-250116-0049', 'M', 'th', '01-16 11:28', '01-16 12:28', '01-17 10:23', '01-17 11:23', '01-18', null],
  [63, 'BT-250117-0052', 'M', 'tb', '01-17 09:29', '01-17 10:29', '01-17 12:14', '01-17 13:14', '01-18', null],
  [64, 'BT-250117-0053', 'M', 'th', '01-17 09:32', '01-17 10:32', '01-18 08:27', '01-18 09:27', '01-19', null],
  [65, 'BT-250117-0055', 'M', 'ca', '01-17 10:30', '01-17 11:30', '01-18 09:25', '01-18 10:25', '01-19', null],
  [66, 'BT-250117-0056', 'M', 'tb', '01-17 11:31', '01-17 12:31', '01-18 10:26', '01-18 11:26', '01-19', null],
  [67, 'BT-250118-0062', 'M', 'tb', '01-18 09:35', '01-18 10:35', '01-19 08:30', '01-19 09:30', '01-20', null],
  [68, 'BT-250118-0063', 'M', 'tb', '01-18 10:33', '01-18 11:33', '01-18 12:18', '01-18 13:18', '01-19', null],
  [69, 'BT-250118-0064', 'M', 'th', '01-18 10:36', '01-18 11:36', '01-20 09:31', '01-20 10:31', '01-21', null],
  [70, 'BT-250118-0066', 'M', 'ca', '01-18 11:34', '01-18 12:34', '01-19 10:29', '01-19 11:29', '01-20', null],
  [71, 'BT-250119-0072', 'M', 'ca', '01-19 09:38', '01-19 10:38', '01-20 08:33', '01-20 09:33', '01-21', null],
  [72, 'BT-250119-0074', 'M', 'tb', '01-19 11:37', '01-19 12:37', '01-19 13:22', '01-19 14:22', '01-20', null],
  [73, 'BT-250114-0028', 'C', 'tb', '01-14 08:10', '01-14 09:30', null, null, '01-22', null],
  [74, 'BT-250114-0031', 'C', 'tb', '01-14 08:15', '01-14 09:00', '01-17 16:00', null, '01-18', '01-20 10:00', 1],
  [75, 'BT-250114-0032', 'C', 'th', '01-14 08:45', '01-14 10:00', '01-18 15:20', null, '01-19', '01-20 11:00', 1],
  [76, 'BT-250114-0029', 'C', 'th', '01-14 09:11', '01-14 10:31', '01-16 15:05', null, '01-22', null],
  [77, 'BT-250115-0037', 'C', 'ca', '01-15 08:13', '01-15 09:33', null, null, '01-25', null],
  [78, 'BT-250115-0038', 'C', 'tb', '01-15 08:30', '01-15 09:45', '01-19 16:30', null, '01-20', '01-20 12:00', 1],
  [79, 'BT-250115-0040', 'C', 'tb', '01-15 10:12', '01-15 11:32', null, null, '01-24', null],
  [80, 'BT-250116-0044', 'C', 'tb', '01-16 09:14', '01-16 10:34', null, null, '01-22', null],
  [81, 'BT-250116-0043', 'C', 'ca', '01-16 09:24', '01-16 10:15', null, null, '01-20', '01-20 12:10', 1],
  [82, 'BT-250116-0046', 'C', 'th', '01-16 10:15', '01-16 11:35', null, null, '01-23', null],
  [83, 'BT-250117-0050', 'C', 'tb', '01-17 08:16', '01-17 09:36', null, null, '01-24', null],
  [84, 'BT-250117-0051', 'C', 'ca', '01-17 09:17', null, null, null, '01-26', null],
  [85, 'BT-250117-0054', 'C', 'tb', '01-17 10:18', null, null, null, '01-27', null],
  [86, 'BT-250118-0065', 'C', 'tb', '01-18 08:05', '01-18 09:30', null, null, '01-22', '01-20 09:15', 1],
  [87, 'BT-250118-0060', 'C', 'th', '01-18 08:19', '01-18 09:39', null, null, '01-23', null],
  [88, 'BT-250118-0061', 'C', 'tb', '01-18 09:20', '01-18 10:40', null, null, '01-24', null],
  [89, 'BT-250118-0067', 'C', 'tb', '01-18 09:40', '01-18 11:00', null, null, '01-21', '01-20 10:30', 1],
  [90, 'BT-250119-0071', 'C', 'tb', '01-19 08:22', null, null, null, '01-25', null],
  [91, 'BT-250119-0073', 'C', 'ca', '01-19 10:21', '01-19 11:41', null, null, '01-25', null],
  [92, 'BT-250119-0075', 'C', 'th', '01-19 15:10', null, null, null, '01-24', '01-19 16:00', 1],
  [93, 'BT-250120-0076', 'C', 'tb', '01-20 07:50', null, null, null, '01-23', '01-20 11:20', 1],
  [94, 'BT-250120-0078', 'C', 'ca', '01-20 08:20', null, null, null, '01-22', '01-20 11:50', 1],
];

const when = (s: string): Date => { const m = /^(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(s)!; return vn(2025, Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])); };

export interface TicketEventFx { type: TicketEventType; from: TicketStatus | null; to: TicketStatus | null; assignee: boolean; at: Date }
export interface TicketFx {
  n: number; code: string; group: Row[2]; priority: Severity; status: TicketStatus; title: string; issue: string; siteSlug: string; assigneeEmail: string;
  dueDate: string; createdAt: Date; updatedAt: Date; completedAt: Date | null; notes: string | null; checklist: ChecklistItem[]; alertKey: string | null; events: TicketEventFx[];
}

export function buildTickets(): TicketFx[] {
  return ROWS.map(([n, code, group, prio, created, started, waiting, done, due, updated]) => {
    const v = VISIBLE[code];
    const siteSlug = v ? v[1] : SITES[(n - 1) % 5];
    const assigneeEmail = v ? v[2] : TECHNICIANS[(n - 1) % 6].email;
    const issue = v ? v[0] : POOL[n % 10];
    const createdAt = when(created);
    const events: TicketEventFx[] = [{ type: 'created', from: null, to: 'moi_tao', assignee: false, at: createdAt }, { type: 'assigned', from: null, to: null, assignee: true, at: createdAt }];
    const steps: [string | null, TicketStatus][] = [[started, 'dang_xu_ly'], [waiting, 'cho_khach_xac_nhan'], [done, 'hoan_thanh']];
    let status: TicketStatus = 'moi_tao';
    for (const [t, to] of steps) { if (!t) continue; events.push({ type: 'status_changed', from: status, to, assignee: false, at: when(t) }); status = to; }
    const last = events[events.length - 1].at;
    const drawer = code === DRAWER_TICKET;
    const doneCount = drawer ? 3 : DONE_BY_STATUS[status];
    return {
      n, code, group, priority: PRIORITY[prio], status, title: issue, issue, siteSlug, assigneeEmail, dueDate: `2025-${due}`, createdAt, updatedAt: updated ? when(updated) : last,
      completedAt: status === 'hoan_thanh' ? last : null, notes: drawer ? DRAWER_NOTE : NOTE_BY_STATUS[status],
      checklist: CHECKLIST.map((text, i) => ({ text, done: i < doneCount })), alertKey: drawer ? DRAWER_ALERT_KEY : null, events,
    };
  });
}
