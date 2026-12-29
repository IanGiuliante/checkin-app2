import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  Building2,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
} from 'lucide-react';
import InviteModal from '../components/InviteModal';
import { useAuth } from '../../context/AuthContext';

export interface SuperAdminOutletContext {
  searchQuery: string;
  refreshTrigger: number;
  openInviteModal: () => void;
}

interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  icon: typeof LayoutDashboard;
}

const navItems: NavItem[] = [
  { to: '/super-admin', label: 'Menú Principal', end: true, icon: LayoutDashboard },
  { to: '/super-admin/tenants', label: 'Negocios y Clientes', icon: Building2 },
  { to: '/super-admin/plans', label: 'Planes y Tarifas', icon: CreditCard },
  { to: '/super-admin/server-status', label: 'Estado de Servidor', icon: Activity },
];

function SuperAdminLayout() {
  const { user, logout } = useAuth();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const displayName = user?.displayName || user?.email || 'Super Admin';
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
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white/10 border border-white/15 shrink-0 flex items-center justify-center font-black text-lg text-white">
              L
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-xl font-bold tracking-wide text-white">
                LABORO
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                Super Admin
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
          {navItems.map((item) => {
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

        <div className="p-4 border-t border-white/10 flex flex-col gap-3">
          <NavLink
            to="/super-admin/settings"
            onClick={() => setIsMobileOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-sm font-medium transition ${
                isActive
                  ? 'bg-accent text-white'
                  : 'text-slate-300 hover:bg-prussian-light hover:text-white'
              }`
            }
          >
            <Settings className="w-4 h-4" />
            Configuración
          </NavLink>

          <div className="flex items-center justify-between gap-2 px-2 pt-2 border-t border-white/10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-full bg-accent/30 border border-white/20 text-accent-soft flex items-center justify-center text-sm font-semibold shrink-0">
                {initial}
              </div>
              <div className="flex flex-col min-w-0 leading-tight">
                <span className="text-sm font-semibold text-white truncate">
                  {displayName}
                </span>
                <span className="text-[11px] text-slate-400">Super Admin</span>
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
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <button
              type="button"
              onClick={() => setIsMobileOpen(true)}
              aria-label="Abrir menú"
              className="md:hidden p-2 rounded-lg text-prussian hover:bg-slate-100 cursor-pointer"
            >
              ☰
            </button>

            <div className="relative w-full">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                placeholder="Buscar negocio, admin, plan o invitación..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3.5 py-2 text-sm bg-canvas border border-border rounded-lg text-prussian placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsInviteOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-sm font-medium shadow-sm transition cursor-pointer whitespace-nowrap"
          >
            <span>+</span>
            <span className="hidden sm:inline">Crear Invitaciones</span>
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          <Outlet
            context={
              {
                searchQuery,
                refreshTrigger,
                openInviteModal: () => setIsInviteOpen(true),
              } satisfies SuperAdminOutletContext
            }
          />
        </main>
      </div>

      <InviteModal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        onCreated={() => setRefreshTrigger((prev) => prev + 1)}
      />
    </div>
  );
}

export default SuperAdminLayout;
