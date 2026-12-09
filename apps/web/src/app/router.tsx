import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './auth';
import { Shell } from './Shell';
import { LoginPage } from '../pages/login/LoginPage';
import { DashboardPage } from '../pages/dashboard/DashboardPage';
import { Placeholder } from '../components/Placeholder';

const placeholders: [string, string][] = [
  ['/customers', 'Khách hàng'],
  ['/projects', 'Công trình'],
  ['/projects/add', 'Thêm công trình'],
  ['/monitoring', 'Giám sát'],
  ['/sites/:siteId/monitoring', 'Giám sát công trình'],
  ['/alerts-analysis', 'Cảnh báo & phân tích AI'],
  ['/maintenance', 'Bảo trì'],
  ['/reports', 'Báo cáo'],
  ['/settings', 'Cài đặt'],
];

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Shell />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          {placeholders.map(([path, title]) => (
            <Route key={path} path={path} element={<Placeholder title={title} />} />
          ))}
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
