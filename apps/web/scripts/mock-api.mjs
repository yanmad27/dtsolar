// DEV-ONLY mock of the contract-v1 API (login/refresh/logout/me/dashboard/analysis) on :3001.
// Not part of the app bundle. Usage: node scripts/mock-api.mjs   (env: PORT, ACCESS_TTL_S)
// Set ACCESS_TTL_S=5 to make access tokens expire quickly and exercise refresh-on-401.
import http from 'node:http';
import { randomBytes } from 'node:crypto';

const PORT = Number(process.env.PORT ?? 3001);
const TTL = Number(process.env.ACCESS_TTL_S ?? 900);
const user = { id: '1', organizationId: '1', organizationCode: 'DTSOLAR', organizationName: 'DT Solar', email: 'admin@dtsolar.vn', fullName: 'Quản trị DTSOLAR', role: 'OWNER', permissions: ['*'] };
const access = new Map(); // token -> expiry ms
const refresh = new Set();
let refreshCount = 0;

const dash = {
  simulated: true, today: '2026-12-09',
  kpis: { customers: 5, plants: 6, capacityMwp: 86.24, openIncidents: 3 },
  production: [['2026-12-03', 412.5, 82.1], ['2026-12-04', 438.2, 83.4], ['2026-12-05', 421.9, 81.7], ['2026-12-06', 455.0, 84.0], ['2026-12-07', 447.3, 83.2], ['2026-12-08', 430.8, 82.5], ['2026-12-09', 352.6, 71.9]]
    .map(([date, energyMwh, prPercent]) => ({ date, energyMwh, prPercent })),
  totalEnergyMwh: 2958.3,
  plantStatus: { hoat_dong: 4, giam_hieu_suat: 1, su_co: 1 },
  recentAlerts: [
    { id: 'alert-la1-output-drop', plantId: 'p1', plantName: 'NM ĐMT Long An 1', plantSlug: 'long-an-1', severity: 'cao', title: 'Sụt giảm sản lượng', description: 'Sản lượng thấp hơn dự kiến 18% so với bức xạ', occurredAt: '2026-12-09T03:20:00Z', status: 'mo', inverterCode: 'INV-03' },
    { id: 'a2', plantId: 'p2', plantName: 'NM ĐMT Tây Ninh 2', plantSlug: 'tay-ninh-2', severity: 'trung_binh', title: 'Nhiệt độ inverter cao', description: 'Nhiệt độ inverter INV-01 vượt ngưỡng', occurredAt: '2026-12-08T07:05:00Z', status: 'mo' },
    { id: 'a3', plantId: 'p3', plantName: 'NM ĐMT Bình Thuận 1', plantSlug: 'binh-thuan-1', severity: 'thap', title: 'Mất kết nối ngắn', description: 'Mất tín hiệu datalogger 6 phút', occurredAt: '2026-12-07T10:40:00Z', status: 'da_xu_ly' },
  ],
  aiSuggestion: { alertId: 'alert-la1-output-drop', plantSlug: 'long-an-1', headline: 'NM ĐMT Long An 1 giảm sản lượng bất thường', detail: 'PR giảm từ 83% xuống 71,9% trong khi bức xạ ổn định.', recommendation: 'Kiểm tra INV-03 và vệ sinh tấm pin khu B.' },
};
const analysis = { alertId: 'alert-la1-output-drop', cause: 'Bụi bẩn/che bóng cục bộ trên string của INV-03', confidencePct: 78, explanation: 'Dòng DC string 5–8 thấp hơn 17% trong khi điện áp bình thường.', recommendedActions: ['Cử kỹ thuật viên kiểm tra INV-03', 'Vệ sinh tấm pin khu B', 'Theo dõi PR trong 24 giờ'], generatedBy: 'stub-analyzer (mô phỏng)' };

const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { 'content-type': 'application/json', ...headers });
  res.end(body === undefined ? undefined : JSON.stringify(body));
};
const newSession = (res) => {
  const t = randomBytes(16).toString('hex'); access.set(t, Date.now() + TTL * 1000);
  const r = randomBytes(16).toString('hex'); refresh.add(r);
  const cookie = `dt_refresh=${r}; Path=/api/v1/auth; HttpOnly; SameSite=Lax; Max-Age=604800`;
  send(res, 200, { accessToken: t, expiresIn: TTL, user }, { 'set-cookie': cookie });
};
const authed = (req) => { const t = (req.headers.authorization ?? '').replace('Bearer ', ''); return (access.get(t) ?? 0) > Date.now(); };
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => ok(s ? JSON.parse(s) : {})); });

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x').pathname;
  const unauth = () => send(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'Phiên đăng nhập đã hết hạn' });
  if (req.method === 'POST' && url === '/api/v1/auth/login') {
    const b = await body(req);
    return b.organizationCode === 'DTSOLAR' && b.email === user.email && b.password === 'demo123' ? newSession(res)
      : send(res, 401, { statusCode: 401, error: 'Unauthorized', message: 'Sai thông tin đăng nhập' });
  }
  if (req.method === 'POST' && url === '/api/v1/auth/refresh') {
    const c = /dt_refresh=([a-f0-9]+)/.exec(req.headers.cookie ?? '')?.[1];
    if (!c || !refresh.delete(c)) return unauth();
    refreshCount++; console.log(`refresh #${refreshCount} (rotated)`);
    return newSession(res);
  }
  if (req.method === 'POST' && url === '/api/v1/auth/logout') {
    refresh.clear();
    return send(res, 204, undefined, { 'set-cookie': 'dt_refresh=; Path=/api/v1/auth; HttpOnly; Max-Age=0' });
  }
  if (url === '/api/v1/health') return send(res, 200, { status: 'ok', db: 'up', redis: 'up' });
  if (!authed(req)) { console.log(`401 ${req.method} ${url}`); return unauth(); }
  if (url === '/api/v1/auth/me') return send(res, 200, user);
  if (url === '/api/v1/dashboard') return send(res, 200, dash);
  if (req.method === 'POST' && /^\/api\/v1\/alerts\/[^/]+\/analysis$/.test(url)) return send(res, 200, analysis);
  send(res, 404, { statusCode: 404, error: 'Not Found', message: 'Không tìm thấy' });
}).listen(PORT, () => console.log(`mock-api on :${PORT} (access ttl ${TTL}s)`));
