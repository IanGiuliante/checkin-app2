import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLES } from '../domain/constants';
import type { UserRole } from '../domain/models';
import { LoadingSpinner } from './LoadingSpinner';
import { SuspendedScreen } from './SuspendedScreen';

export function roleHomePath(role?: UserRole | null): string {
  switch (role) {
    case ROLES.SUPERADMIN:
      return '/superadmin';
    case ROLES.ADMIN:
      return '/admin';
    case ROLES.KIOSK:
      return '/kiosk';
    default:
      return '/login';
  }
}

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  children: React.ReactNode;
}

export function ProtectedRoute({
  allowedRoles = [],
  children,
}: ProtectedRouteProps) {
  const { user, company, loading } = useAuth();

  if (loading) {
    return <LoadingSpinner fullScreen label="Verificando sesión..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return <Navigate to={roleHomePath(user.role)} replace />;
  }

  if (user.role !== ROLES.SUPERADMIN && company && company.active === false) {
    return <SuspendedScreen companyName={company.name} />;
  }

  return <>{children}</>;
}
