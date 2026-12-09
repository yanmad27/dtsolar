import type {
  Alert, Customer, Inverter, IntradayPoint, MaintenanceTicket, Plant, PlantStatus,
  ProductionPoint, SeedData, Technician, Tenant, User,
} from '@dt/shared';

export const TODAY = '2026-12-09';

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const round = (n: number, p = 1) => Math.round(n * 10 ** p) / 10 ** p;

export function buildSeed(): SeedData {
  const rnd = mulberry32(20261209);
  const tenant: Tenant = { id: 'tenant-dtsolar', code: 'DTSOLAR', name: 'DT Solar' };
  const users: User[] = [
    { id: 'user-admin', tenantId: tenant.id, email: 'admin@dtsolar.vn', name: 'Nguyễn Minh Quân', role: 'admin' },
  ];
  const customers: Customer[] = [
    ['Công ty CP Năng lượng Long An', 'Trần Văn Hùng', 'Long An'],
    ['Công ty TNHH Kho lạnh Bình Dương', 'Lê Thị Mai', 'Bình Dương'],
    ['Nhà máy Chế biến Thủy sản Cần Thơ', 'Phạm Quốc Bảo', 'Cần Thơ'],
    ['Trang trại Tây Ninh', 'Võ Thanh Tùng', 'Tây Ninh'],
    ['Công ty CP Dệt may Đồng Nai', 'Đặng Thu Hà', 'Đồng Nai'],
    ['Tập đoàn Vật liệu Xây dựng Bình Thuận', 'Huỳnh Minh Khoa', 'Bình Thuận'],
    ['Công ty TNHH Gốm sứ Bà Rịa', 'Ngô Hoài Nam', 'Bà Rịa - Vũng Tàu'],
    ['Khu công nghiệp Đà Nẵng', 'Bùi Ngọc Lan', 'Đà Nẵng'],
  ].map(([name, contact, province], i) => ({
    id: `cus-${i + 1}`, tenantId: tenant.id, name, contact, province,
    phone: `090${(1234560 + i * 1111).toString().slice(0, 7)}`,
  }));

  const plantDefs: [string, string, number, number, PlantStatus, number, string][] = [
    ['long-an-1', 'NM ĐMT Long An 1', 1, 5200, 'giam_hieu_suat', 78.4, 'Huawei FusionSolar'],
    ['long-an-2', 'NM ĐMT Long An 2', 1, 3800, 'hoat_dong', 85.9, 'Huawei FusionSolar'],
    ['binh-duong-kho-lanh', 'Kho lạnh Bình Dương', 2, 1200, 'giam_hieu_suat', 80.2, 'Sungrow iSolarCloud'],
    ['can-tho', 'Nhà máy Cần Thơ', 3, 2400, 'giam_hieu_suat', 79.5, 'Huawei FusionSolar'],
    ['tay-ninh', 'Trang trại Tây Ninh', 4, 1800, 'hoat_dong', 86.7, 'SolarEdge'],
    ['dong-nai-det-may', 'Nhà xưởng Dệt may Đồng Nai', 5, 2100, 'hoat_dong', 87.3, 'Sungrow iSolarCloud'],
    ['binh-thuan-vlxd', 'Nhà máy VLXD Bình Thuận', 6, 6400, 'hoat_dong', 88.1, 'Huawei FusionSolar'],
    ['ba-ria-gom-su', 'Xưởng Gốm sứ Bà Rịa', 7, 950, 'su_co', 0, 'Growatt'],
    ['kcn-da-nang', 'KCN Đà Nẵng - Giai đoạn 1', 8, 3100, 'hoat_dong', 85.2, 'SMA Sunny Portal'],
    ['tay-ninh-2', 'Trang trại Tây Ninh 2', 4, 1500, 'hoat_dong', 86.0, 'SolarEdge'],
  ];
  const plants: Plant[] = plantDefs.map(([slug, name, ci, kwp, status, pr, adapter], i) => ({
    id: `plant-${i + 1}`, slug, name, customerId: `cus-${ci}`,
    province: customers[ci - 1].province, capacityKwp: kwp, status, adapter, prPercent: pr,
    weather: { condition: status === 'su_co' ? 'Mưa rào' : 'Nắng nhẹ', temperatureC: round(31 + rnd() * 4), irradianceWm2: round(700 + rnd() * 250, 0), cloudPct: Math.round(rnd() * 30) },
  }));

  const inverters: Inverter[] = [];
  plants.forEach((p) => {
    const n = Math.max(2, Math.min(4, Math.round(p.capacityKwp / 1500)));
    for (let k = 1; k <= n; k++) {
      const warn = p.slug === 'long-an-1' && k === 2;
      const off = p.status === 'su_co';
      inverters.push({
        id: `${p.id}-inv-${k}`, plantId: p.id, code: `INV-0${k}`,
        model: p.adapter.startsWith('Huawei') ? 'SUN2000-100KTL' : 'Generic-100K',
        status: off ? 'offline' : warn ? 'warning' : 'online',
        temperatureC: warn ? 78 : round(48 + rnd() * 10),
        powerKw: off ? 0 : round((p.capacityKwp / n) * (0.6 + rnd() * 0.2)),
      });
    }
  });

  const production: ProductionPoint[] = [];
  for (const p of plants) {
    for (let d = 6; d >= 0; d--) {
      const date = addDays(TODAY, -d);
      const base = (p.capacityKwp / 1000) * 4.2;
      const down = p.status === 'su_co' ? 0 : p.slug === 'long-an-1' && d === 0 ? 0.81 : 1;
      production.push({
        date, plantId: p.id,
        energyMwh: round(base * (0.92 + rnd() * 0.16) * down, 2),
        prPercent: p.status === 'su_co' ? 0 : round(Math.min(92, p.prPercent + (rnd() - 0.5) * 3 - (down < 1 ? 4 : 0))),
      });
    }
  }

  const intraday: Record<string, IntradayPoint[]> = {};
  for (const p of plants) {
    const pts: IntradayPoint[] = [];
    for (let h = 6; h <= 18; h++) {
      const bell = Math.max(0, Math.sin(((h - 6) / 12) * Math.PI));
      const expected = p.capacityKwp * 0.85 * bell;
      let actual = p.status === 'su_co' ? 0 : expected * (0.95 + rnd() * 0.05);
      if (p.slug === 'long-an-1' && h >= 9) actual *= 0.8;
      pts.push({ time: `${String(h).padStart(2, '0')}:00`, powerKw: round(actual, 0), expectedKw: round(expected, 0) });
    }
    intraday[p.slug] = pts;
  }

  const t = (h: string) => `${TODAY}T${h}:00+07:00`;
  const y = (h: string) => `${addDays(TODAY, -1)}T${h}:00+07:00`;
  const la1 = plants[0].id;
  const alerts: Alert[] = [
    { id: 'alert-la1-output-drop', plantId: la1, severity: 'cao', title: 'Sản lượng giảm bất thường', description: 'Sản lượng giảm bất thường (-18,7%) so với mức trung bình 7 ngày.', occurredAt: t('09:24'), status: 'mo', inverterCode: 'INV-02' },
    { id: 'alert-bd-offline', plantId: plants[2].id, severity: 'trung_binh', title: 'Mất kết nối inverter', description: 'Mất kết nối inverter INV-03.', occurredAt: t('08:57'), status: 'mo', inverterCode: 'INV-03' },
    { id: 'alert-ct-temp', plantId: plants[3].id, severity: 'trung_binh', title: 'Nhiệt độ inverter cao', description: 'Nhiệt độ inverter cao (78°C), vượt ngưỡng khuyến nghị.', occurredAt: y('16:12'), status: 'mo', inverterCode: 'INV-01' },
    { id: 'alert-tn-maint', plantId: plants[4].id, severity: 'thap', title: 'Bảo trì định kỳ', description: 'Cần bảo trì định kỳ (còn 3 ngày).', occurredAt: y('10:05'), status: 'mo' },
    { id: 'alert-brvt-fault', plantId: plants[7].id, severity: 'cao', title: 'Sự cố mất điện lưới', description: 'Toàn bộ inverter ngừng hoạt động do mất điện lưới.', occurredAt: y('14:30'), status: 'mo' },
  ];

  const technicians: Technician[] = [
    { id: 'tech-1', name: 'Phạm Văn Đức', phone: '0912345601', area: 'Long An' },
    { id: 'tech-2', name: 'Nguyễn Thị Hương', phone: '0912345602', area: 'Bình Dương' },
    { id: 'tech-3', name: 'Lê Hoàng Phúc', phone: '0912345603', area: 'Cần Thơ' },
  ];

  const tickets: MaintenanceTicket[] = [
    { id: 'tk-001', plantId: plants[3].id, alertId: 'alert-ct-temp', title: 'Kiểm tra quạt tản nhiệt inverter INV-01', status: 'dang_xu_ly', technicianId: 'tech-3', createdAt: y('17:00'), dueAt: addDays(TODAY, 1), severity: 'trung_binh' },
    { id: 'tk-002', plantId: plants[4].id, title: 'Bảo trì định kỳ quý 4', status: 'moi_tao', createdAt: y('10:30'), dueAt: addDays(TODAY, 3), severity: 'thap' },
    { id: 'tk-003', plantId: plants[1].id, title: 'Vệ sinh tấm pin', status: 'cho_khach_xac_nhan', technicianId: 'tech-1', createdAt: addDays(TODAY, -4), dueAt: addDays(TODAY, -1), severity: 'thap' },
    { id: 'tk-004', plantId: plants[5].id, title: 'Thay đầu nối MC4 bị cháy', status: 'hoan_thanh', technicianId: 'tech-2', createdAt: addDays(TODAY, -8), dueAt: addDays(TODAY, -6), severity: 'trung_binh' },
  ];

  return { tenant, users, customers, plants, inverters, production, intraday, alerts, tickets, technicians };
}
