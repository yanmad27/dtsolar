import type { ConnectorVendor, CustomerStatus, CustomerType, SiteConnectionStatus, SiteLifecycleStage, SiteStatus, SiteSystemType } from '@dt/shared';

/**
 * Pure, deterministic DTSOLAR fixture of docs/demo-fixture-spec.md (sections 2, 3). No DB access: the seed steps
 * diff these rows against the database. Vietnam time = UTC+7, so UTC = VN - 7 h.
 */
export const DEMO_NOW = new Date(Date.UTC(2025, 0, 20, 5, 45, 0)); // 20/01/2025 12:45 Asia/Ho_Chi_Minh

/** VN wall clock -> UTC instant. */
export const vn = (y: number, mo: number, d: number, h = 0, mi = 0): Date => new Date(Date.UTC(y, mo - 1, d, h - 7, mi));
const HOUR = 3_600_000;

export interface CustomerFx {
  code: string; name: string; type: CustomerType; status: CustomerStatus; province: string; createdAt: Date;
  contactName: string | null; contactSalutation: string | null; contactTitle: string | null; phone: string | null; email: string | null;
  /** KH-0001..KH-0008 predate this fixture: only name and createdAt converge, their other fields are kept. */
  legacy: boolean;
}

const LEGACY: [string, string, string, string, string, CustomerType][] = [
  ['Công ty CP Năng Lượng Long An', 'Trần Văn Hùng', 'Giám đốc', 'Long An', '', 'doanh_nghiep'],
  ['Công ty TNHH Kho lạnh Bình Dương', 'Lê Thị Mai', 'Giám đốc vận hành', 'Bình Dương', '', 'doanh_nghiep'],
  ['Nhà máy Chế biến Thủy sản Cần Thơ', 'Phạm Quốc Bảo', 'Quản đốc', 'Cần Thơ', '', 'doanh_nghiep'],
  ['Trang trại Tây Ninh', 'Võ Thanh Tùng', 'Chủ trang trại', 'Tây Ninh', '', 'ho_san_xuat'],
  ['Công ty CP Dệt may Đồng Nai', 'Đặng Thu Hà', 'Trưởng phòng kỹ thuật', 'Đồng Nai', '', 'doanh_nghiep'],
  ['Tập đoàn Vật liệu Xây dựng Bình Thuận', 'Huỳnh Minh Khoa', 'Giám đốc kỹ thuật', 'Bình Thuận', '', 'doanh_nghiep'],
  ['Công ty TNHH Gốm sứ Bà Rịa', 'Ngô Hoài Nam', 'Giám đốc', 'Bà Rịa - Vũng Tàu', '', 'doanh_nghiep'],
  ['Khu công nghiệp Đà Nẵng', 'Bùi Ngọc Lan', 'Trưởng ban quản lý', 'Đà Nẵng', '', 'doanh_nghiep'],
];

/** Page-1 customers by code (spec 2.2): [name, type, province, status, created_at]. KH-0004 is legacy row 6. */
const PAGE1: Record<string, [string, CustomerType, string, CustomerStatus, Date]> = {
  'KH-0010': ['Công ty CP ABC Solar', 'doanh_nghiep', 'TP. Hồ Chí Minh', 'active', vn(2025, 1, 19, 10, 0)],
  'KH-0011': ['Nhà máy Gỗ An Phát', 'doanh_nghiep', 'Bình Dương', 'active', vn(2025, 1, 19, 9, 59)],
  'KH-0012': ['Trang trại Bình Minh', 'ho_san_xuat', 'Tây Ninh', 'active', vn(2025, 1, 19, 9, 58)],
  'KH-0013': ['Kho lạnh Bình Dương', 'doanh_nghiep', 'Bình Dương', 'inactive', vn(2025, 1, 19, 9, 57)],
  'KH-0014': ['Nhà máy Cần Thơ', 'doanh_nghiep', 'Cần Thơ', 'active', vn(2025, 1, 19, 9, 56)],
  'KH-0004': ['Trang trại Tây Ninh', 'ho_san_xuat', 'Tây Ninh', 'active', vn(2025, 1, 12, 11, 0)],
  'KH-0015': ['Công ty TNHH Minh Long', 'doanh_nghiep', 'Đồng Nai', 'active', vn(2025, 1, 12, 10, 59)],
  'KH-0016': ['Nhà máy Việt Phát', 'doanh_nghiep', 'Long An', 'active', vn(2025, 1, 12, 10, 58)],
  'KH-0017': ['Công ty CP Nam Việt', 'doanh_nghiep', 'TP. Hồ Chí Minh', 'active', vn(2025, 1, 12, 10, 57)],
  'KH-0018': ['Hợp tác xã Nông nghiệp Hòa Phú', 'ho_san_xuat', 'Đồng Nai', 'inactive', vn(2025, 1, 12, 10, 56)],
};

const PROVINCES = ['Long An', 'Bình Dương', 'Cần Thơ', 'Tây Ninh', 'Đồng Nai', 'Bình Thuận', 'Bà Rịa - Vũng Tàu', 'Đà Nẵng'];
const DN_PREFIX = ['Công ty TNHH', 'Công ty CP', 'Nhà máy', 'Xưởng'];
const HO_PREFIX = ['Trang trại', 'Hợp tác xã', 'Hộ kinh doanh'];
const BASES = ['Hòa Bình', 'Phú Mỹ', 'Thành Công', 'Tân Phát', 'Đại Lợi', 'An Khang', 'Hưng Thịnh', 'Phước Lộc', 'Thái Dương', 'Sao Mai',
  'Việt Tiến', 'Minh Khang', 'Bảo Long', 'Kim Thành', 'Quang Minh', 'Nam Hải', 'Trường Sơn', 'Hoàng Gia', 'Phương Nam', 'Gia Phú', 'Tín Nghĩa'];
const SURNAMES = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Huỳnh', 'Võ', 'Đặng'];
const GIVEN = ['Văn Hải', 'Thị Lan', 'Quốc Việt', 'Minh Tuấn', 'Thu Hà', 'Ngọc Anh', 'Đức Thịnh', 'Thanh Mai'];

/** Bresenham-style quota: exactly `quota` hits among `n` slots, spread evenly. */
const hit = (k: number, n: number, quota: number) => Math.floor(((k + 1) * quota) / n) !== Math.floor((k * quota) / n);

export function buildCustomers(): CustomerFx[] {
  const out: CustomerFx[] = [];
  const others: string[] = []; // customers on the 2-day created_at schedule (all but the page-1 ten)
  LEGACY.forEach(([name, contactName, contactTitle, province, , type], i) => {
    const code = `KH-${String(i + 1).padStart(4, '0')}`;
    const p1 = PAGE1[code];
    out.push({
      code, name: p1?.[0] ?? name, type, status: 'active', province, createdAt: p1?.[4] ?? new Date(0), contactName, contactSalutation: null, contactTitle,
      phone: `090${(1234560 + i * 1111).toString().slice(0, 7)}`, email: null, legacy: true,
    });
    if (!p1) others.push(code);
  });
  out.push({ code: 'KH-0009', name: 'Công ty CP DT Solar Long An', type: 'doanh_nghiep', status: 'active', province: 'Long An', createdAt: vn(2024, 10, 20, 9, 0),
    contactName: 'Trần Quốc Bảo', contactSalutation: 'Anh', contactTitle: null, phone: '0912 345 678', email: 'bao.tran@dtsolar.com.vn', legacy: false });
  others.push('KH-0009');
  for (let n = 10; n <= 18; n++) {
    const code = `KH-${String(n).padStart(4, '0')}`;
    const [name, type, province, status, createdAt] = PAGE1[code];
    const abc = code === 'KH-0010';
    out.push({ code, name, type, status, province, createdAt, legacy: false,
      contactName: abc ? 'Nguyễn Văn Minh' : `${SURNAMES[n % 8]} ${GIVEN[n % 8]}`, contactSalutation: abc ? 'Anh' : n % 2 ? 'Anh' : 'Chị',
      contactTitle: abc ? 'Giám đốc kỹ thuật' : 'Quản lý vận hành', phone: abc ? '0903 123 456' : `0903 ${String(100 + n)} ${String(200 + n)}`,
      email: abc ? 'minh.nguyen@abcsolar.vn' : `lienhe${n}@demo.dtsolar.vn` });
  }
  let dn = 0; let ho = 0;
  for (let k = 0; k < 108; k++) {
    const code = `KH-${String(19 + k).padStart(4, '0')}`;
    const isHo = hit(k, 108, 25);
    const name = isHo ? `${HO_PREFIX[ho % 3]} ${BASES[Math.floor(ho++ / 3)]}` : `${DN_PREFIX[dn % 4]} ${BASES[Math.floor(dn++ / 4)]}`;
    out.push({ code, name, type: isHo ? 'ho_san_xuat' : 'doanh_nghiep', status: hit(k, 108, 11) ? 'inactive' : 'active', province: PROVINCES[(k * 3) % 8],
      createdAt: new Date(0), legacy: false, contactName: `${SURNAMES[k % 8]} ${GIVEN[(k * 5) % 8]}`, contactSalutation: k % 3 ? 'Anh' : 'Chị', contactTitle: 'Đại diện khách hàng',
      phone: `09${String(10 + (k % 80)).padStart(2, '0')} ${String(100 + k)} ${String(300 + k)}`, email: `kh${19 + k}@demo.dtsolar.vn` });
    others.push(code);
  }
  // created_at of the 116 non-page-1 customers: 15/04/2024 09:00 VN + 2 days x i (KH-0009 keeps its explicit 20/10/2024).
  others.forEach((code, i) => {
    const c = out.find((x) => x.code === code)!;
    if (code !== 'KH-0009') c.createdAt = vn(2024, 4, 15 + 2 * i, 9, 0);
  });
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

export interface SiteFx {
  slug: string; code: string; name: string; customerCode: string; capacityKwp: number; status: SiteStatus; vendor: ConnectorVendor; province: string;
  lat: number; lng: number; stage: SiteLifecycleStage; station: string; systemType: SiteSystemType; connectionStatus: SiteConnectionStatus;
  inverterCount: number; createdAt: Date; named: boolean; devices: string[];
}

type Named = [slug: string, name: string, customer: string, kwp: number, status: SiteStatus, vendor: ConnectorVendor, province: string, lat: number, lng: number, stage: SiteLifecycleStage, station: string];
// The 11 named sites. First 10 keep their historical seed order (it drives the creation schedule).
const NAMED: Named[] = [
  ['long-an-1', 'NM ĐMT Long An 1', 'KH-0009', 5200, 'giam_hieu_suat', 'sungrow', 'Long An', 10.6956, 106.2431, 'bao_tri', 'PS-1000'],
  ['long-an-2', 'NM ĐMT Long An 3', 'KH-0001', 3800, 'dang_hoat_dong', 'huawei_fusionsolar', 'Long An', 10.5352, 106.4134, 'van_hanh', 'NE=33554433'],
  ['binh-duong-kho-lanh', 'Kho lạnh Bình Dương', 'KH-0013', 1200, 'giam_hieu_suat', 'sungrow', 'Bình Dương', 10.9804, 106.6519, 'van_hanh', 'PS-1001'],
  ['can-tho', 'Nhà máy Cần Thơ', 'KH-0014', 2400, 'giam_hieu_suat', 'huawei_fusionsolar', 'Cần Thơ', 10.0452, 105.7469, 'van_hanh', 'NE=33554434'],
  ['tay-ninh', 'Trang trại Tây Ninh', 'KH-0004', 600, 'dang_hoat_dong', 'deye', 'Tây Ninh', 11.31, 106.0983, 'van_hanh', 'DY-2001'],
  ['dong-nai-det-may', 'Nhà xưởng Dệt may Đồng Nai', 'KH-0015', 2100, 'dang_hoat_dong', 'sungrow', 'Đồng Nai', 10.9447, 106.8243, 'van_hanh', 'PS-1002'],
  ['binh-thuan-vlxd', 'Nhà máy VLXD Bình Thuận', 'KH-0015', 6400, 'dang_hoat_dong', 'huawei_fusionsolar', 'Bình Thuận', 10.9289, 108.1021, 'van_hanh', 'NE=33554435'],
  ['ba-ria-gom-su', 'Xưởng Gốm sứ Bà Rịa', 'KH-0007', 950, 'su_co', 'growatt', 'Bà Rịa - Vũng Tàu', 10.4963, 107.1684, 'bao_tri', 'GW-3001'],
  ['kcn-da-nang', 'KCN Đà Nẵng - Giai đoạn 1', 'KH-0008', 3100, 'dang_hoat_dong', 'growatt', 'Đà Nẵng', 16.0544, 108.2022, 'van_hanh', 'GW-3002'],
  ['tay-ninh-2', 'Trang trại Tây Ninh 2', 'KH-0004', 600, 'dang_hoat_dong', 'deye', 'Tây Ninh', 11.3254, 106.1097, 'van_hanh', 'DY-2002'],
  ['tram-mai-can-tho', 'Trạm mái Cần Thơ', 'KH-0014', 600, 'dang_hoat_dong', 'huawei_fusionsolar', 'Cần Thơ', 10.0301, 105.7712, 'van_hanh', 'NE=33554436'],
];
export const NAMED_SITE_SLUGS = NAMED.map((n) => n[0]);
const DEVICE_COUNT: Record<string, number> = { 'long-an-1': 7, 'binh-duong-kho-lanh': 3, 'can-tho': 2, 'tay-ninh': 1, 'tram-mai-can-tho': 1 };
/** Seeded device status other than online (insert only): the Kho lạnh INV-03 is the offline inverter of the fixture alert. */
export const DEVICE_STATUS: Record<string, 'online' | 'offline' | 'warning'> = { 'LONG-AN-1-INV-02': 'warning', 'BINH-DUONG-KHO-LANH-INV-03': 'offline' };

/** Filler plan per customer: [count, total kWp] (spec 3.2). */
const PAGE1_FILLER: Record<string, [number, number]> = {
  'KH-0010': [12, 18500], 'KH-0011': [5, 8200], 'KH-0012': [3, 2400], 'KH-0013': [3, 4400], 'KH-0014': [4, 4800],
  'KH-0015': [5, 1500], 'KH-0016': [4, 6400], 'KH-0017': [5, 4900], 'KH-0018': [3, 2100],
};
const VIET_PHAT_KWP = [2600, 1600, 1400, 800]; // n = 3, 4 are created inside the window (spec 3.3)
const WINDOW_SITES: Record<string, Date> = { 'kh0016-3': vn(2025, 1, 16, 9, 30), 'kh0016-4': vn(2025, 1, 17, 10, 15), 'tram-mai-can-tho': vn(2025, 1, 15, 14, 0) };
const VENDORS: ConnectorVendor[] = ['huawei_fusionsolar', 'sungrow', 'growatt', 'deye'];
const CENTROID: Record<string, [number, number]> = {
  'Long An': [10.6956, 106.2431], 'Bình Dương': [10.9804, 106.6519], 'Cần Thơ': [10.0452, 105.7469], 'Tây Ninh': [11.31, 106.0983], 'Đồng Nai': [10.9447, 106.8243],
  'Bình Thuận': [10.9289, 108.1021], 'Bà Rịa - Vũng Tàu': [10.4963, 107.1684], 'Đà Nẵng': [16.0544, 108.2022], 'TP. Hồ Chí Minh': [10.7769, 106.7009],
};

const split = (total: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));

export function buildSites(customers: CustomerFx[]): SiteFx[] {
  const byCode = new Map(customers.map((c) => [c.code, c]));
  const fillers: { customerCode: string; n: number; kwp: number }[] = [];
  for (const [code, [count, total]] of Object.entries(PAGE1_FILLER)) {
    const caps = code === 'KH-0016' ? VIET_PHAT_KWP : split(total, count);
    caps.forEach((kwp, i) => fillers.push({ customerCode: code, n: i + 1, kwp }));
  }
  const others = customers.map((c) => c.code).filter((c) => !PAGE1_FILLER[c] && c !== 'KH-0004');
  split(6090, 103).forEach((kwp, i) => fillers.push({ customerCode: others[i], n: 1, kwp }));
  fillers.sort((a, b) => a.customerCode.localeCompare(b.customerCode) || a.n - b.n);

  const out: SiteFx[] = [];
  const mk = (p: Omit<SiteFx, 'code' | 'inverterCount' | 'connectionStatus'> & { inverterCount?: number }): SiteFx => ({
    ...p, code: `CT-${p.slug.toUpperCase()}`.slice(0, 30),
    inverterCount: p.inverterCount ?? Math.max(1, Math.min(10, Math.round(p.capacityKwp / 100))),
    connectionStatus: p.status === 'su_co' ? 'mat_ket_noi' : 'da_ket_noi',
  });
  NAMED.forEach(([slug, name, customerCode, capacityKwp, status, vendor, province, lat, lng, stage, station], i) => {
    const count = DEVICE_COUNT[slug] ?? Math.max(2, Math.min(4, Math.round(capacityKwp / 1500)));
    out.push(mk({ slug, name, customerCode, capacityKwp, status, vendor, province, lat, lng, stage, station, named: true,
      systemType: slug === 'long-an-1' ? 'mat_dat' : 'ap_mai', inverterCount: count, devices: [...Array.from({ length: count }, (_, k) => `INV-0${k + 1}`), 'DL-01'],
      createdAt: WINDOW_SITES[slug] ?? new Date(Date.UTC(2024, 4, 1, 2, 0) + 38 * HOUR * i) }));
  });
  let seq = 10; // schedule index continues after the 10 historical named sites; the 3 window sites are excluded
  fillers.forEach((f, j) => {
    const cust = byCode.get(f.customerCode)!;
    const slug = `kh${f.customerCode.slice(3)}-${f.n}`;
    const status: SiteStatus = j % 21 === 10 ? 'su_co' : j % 8 === 3 && j !== 115 ? 'giam_hieu_suat' : 'dang_hoat_dong';
    const [lat, lng] = CENTROID[cust.province] ?? CENTROID['Long An'];
    const createdAt = WINDOW_SITES[slug] ?? new Date(Date.UTC(2024, 4, 1, 2, 0) + 38 * HOUR * seq++);
    out.push(mk({ slug, name: `${f.customerCode === 'KH-0016' ? 'NM ĐMT Việt Phát' : `Công trình ${cust.name}`} ${f.n}`, customerCode: f.customerCode, capacityKwp: f.kwp,
      status, vendor: VENDORS[j % 4], province: cust.province, lat: Math.round((lat + ((j * 37) % 100) / 1000) * 1e7) / 1e7, lng: Math.round((lng + ((j * 53) % 100) / 1000) * 1e7) / 1e7,
      stage: 'van_hanh', station: `ST-${String(j + 1).padStart(4, '0')}`, systemType: j % 3 ? 'ap_mai' : 'mat_dat', named: false, devices: [], createdAt }));
  });
  return out;
}
