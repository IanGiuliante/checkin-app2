import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Bell,
  CalendarDays,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { Company } from '../../domain/models';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';

export interface AdminOutletContext {
  company: Company;
}

const adminNavItems = [
  { to: '/admin', label: 'Terminales', end: true, icon: LayoutDashboard },
  { to: '/admin/empleados', label: 'Empleados', icon: Users },
  { to: '/admin/alertas', label: 'Alertas y Fichajes', icon: Bell },
  { to: '/admin/feriados', label: 'Feriados', icon: CalendarDays },
  { to: '/admin/liquidacion', label: 'Liquidación', icon: FileSpreadsheet },
];

function AdminLayout() {
  const { user, company, logout } = useAuth();
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  if (!company) {
    return (
      <LoadingSpinner fullScreen label="Cargando datos de la empresa..." />
    );
  }

  const displayName = user?.displayName || user?.email || 'Administrador';
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <div className="min-h-screen flex bg-canvas text-prussian">
      {isMobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-prussian/60 md:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-prussian text-white flex flex-col transform transition-transform duration-200 md:static md:translate-x-0 ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-20 px-5 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-lg bg-white/10 border border-white/15 shrink-0 flex items-center justify-center font-black text-lg text-white">
              L
            </div>
            <div className="flex flex-col min-w-0 leading-tight">
              <span className="text-base font-bold tracking-wide text-white truncate">
                {company.name}
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                Panel Administrador
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            aria-label="Cerrar menú"
            className="md:hidden text-slate-400 hover:text-white text-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        <nav className="flex-1 p-4 flex flex-col gap-1.5 overflow-y-auto">
          {adminNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setIsMobileOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-sm font-medium transition ${
                    isActive
                      ? 'bg-accent text-white shadow-sm'
                      : 'text-slate-300 hover:bg-prussian-light hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-accent/30 border border-white/20 text-accent-soft flex items-center justify-center text-sm font-semibold shrink-0">
                {initial}
              </div>
              <div className="flex flex-col min-w-0 leading-tight">
                <span className="text-sm font-semibold text-white truncate">
                  {displayName}
                </span>
                <span className="text-[11px] text-slate-400 truncate">
                  {user?.email}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 sm:px-6 bg-white border-b border-border flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileOpen(true)}
              aria-label="Abrir menú"
              className="md:hidden p-2 rounded-lg text-prussian hover:bg-slate-100 cursor-pointer"
            >
              ☰
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold text-prussian truncate">
                {company.name}
              </p>
              <p className="text-[11px] text-slate-500">
                Plan: máx. {company.plan.maxBranches} sucursal(es) ·{' '}
                {company.plan.maxEmployees} operarios
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Cerrar sesión</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          <Outlet context={{ company } satisfies AdminOutletContext} />
        </main>
      </div>
    </div>
  );
}

export default AdminLayout;
