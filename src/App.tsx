import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/ToastProvider';
import { ProtectedRoute } from './components/ProtectedRoute';
import { LoginPage } from './pages/login/LoginPage';
import { SuperAdminPage } from './pages/superadmin/SuperAdminPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { KioskPage } from './pages/kiosk/KioskPage';
import { ROLES } from './domain/constants';

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/superadmin"
              element={
                <ProtectedRoute allowedRoles={[ROLES.SUPERADMIN]}>
                  <SuperAdminPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/admin"
              element={
                <ProtectedRoute allowedRoles={[ROLES.ADMIN]}>
                  <AdminLayout />
                </ProtectedRoute>
              }
            />
            <Route
              path="/kiosk"
              element={
                <ProtectedRoute allowedRoles={[ROLES.KIOSK]}>
                  <KioskPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
