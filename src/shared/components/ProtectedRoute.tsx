import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { ROLES } from '../../domain/constants';
import type { UserRole } from '../../domain/models';
import { LoadingSpinner } from './LoadingSpinner';
import { SuspendedScreen } from './SuspendedScreen';

export const SUPER_ADMIN_LOGIN_PATH =
  import.meta.env.VITE_SUPER_ADMIN_LOGIN_PATH || '/sa-login-privado';

export function roleHomePath(role?: UserRole | null): string {
  switch (role) {
    case ROLES.SUPERADMIN:
      return '/super-admin';
    case ROLES.ADMIN:
      return '/admin';
    case ROLES.KIOSK:
      return '/operario';
    default:
      return '/login';
  }
}

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  unauthenticatedRedirectTo?: string;
  children: ReactNode;
}

export function ProtectedRoute({
  allowedRoles = [],
  unauthenticatedRedirectTo,
  children,
}: ProtectedRouteProps) {
  const { user, company, loading } = useAuth();

  if (loading) {
    return <LoadingSpinner fullScreen label="Verificando sesión..." />;
  }

  if (!user) {
    const fallbackLogin =
      unauthenticatedRedirectTo ||
      (allowedRoles.length === 1 && allowedRoles[0] === ROLES.SUPERADMIN
        ? SUPER_ADMIN_LOGIN_PATH
        : '/login');
    return <Navigate to={fallbackLogin} replace />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }

  if (user.role !== ROLES.SUPERADMIN && company && company.active === false) {
    return <SuspendedScreen companyName={company.name} />;
  }

  return <>{children}</>;
}
