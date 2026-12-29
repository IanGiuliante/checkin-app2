import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  Bell,
  CalendarDays,
  FileSpreadsheet,
  LayoutGrid,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  Store,
  Sun,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { branchRepo, punchRepo } from '../../services';
import {
  ADMIN_POLLING_INTERVAL_MS,
  DEFAULT_ORPHAN_SHIFT_HOURS,
  ONLINE_THRESHOLD_MINUTES,
} from '../../domain/constants';
import { type Branch, type Punch } from '../../domain/models';
import { detectOpenShift } from '../../domain/shiftDetector';
import {
  formatTucumanClock,
  formatTucumanDate,
  formatTucumanDateTime,
  minutesSince,
  nowTucumanISO,
} from '../../utils/timezone';
import { OverviewTab, type OverviewSectionId } from './OverviewTab';
import { DashboardTab } from './DashboardTab';
import { EmployeesTab } from './EmployeesTab';
import { AlertsPunchesTab } from './AlertsPunchesTab';
import { HolidaysTab } from './HolidaysTab';
import { PayrollTab } from './PayrollTab';

type AdminTabId = 'overview' | OverviewSectionId;
type MenuGlideKey = AdminTabId | 'theme' | 'fullscreen' | 'logout';
type AdminTheme = 'dark' | 'light';

interface AdminTabMeta {
  id: AdminTabId;
  label: string;
  indicatorLabel: string;
  description: string;
  icon: typeof LayoutGrid;
}

const ADMIN_THEME_STORAGE_KEY = 'laboro_admin_theme';

const TABS: AdminTabMeta[] = [
  {
    id: 'overview',
    label: 'Vista General',
    indicatorLabel: 'VISTA GENERAL',
    description: 'Resumen rápido del panel',
    icon: LayoutGrid,
  },
  {
    id: 'dashboard',
    label: 'Sucursales',
    indicatorLabel: 'SUCURSALES',
    description: 'Terminales y estado de kioscos',
    icon: Store,
  },
  {
    id: 'employees',
    label: 'Empleados',
    indicatorLabel: 'EMPLEADOS',
    description: 'Legajos, horarios y tarifas',
    icon: Users,
  },
  {
    id: 'alerts',
    label: 'Alertas y Fichajes',
    indicatorLabel: 'ALERTAS Y FICHAJES',
    description: 'Validaciones y auditoría',
    icon: Bell,
  },
  {
    id: 'holidays',
    label: 'Feriados',
    indicatorLabel: 'FERIADOS',
    description: 'Calendario de días especiales',
    icon: CalendarDays,
  },
  {
    id: 'payroll',
    label: 'Liquidación',
    indicatorLabel: 'LIQUIDACIÓN',
    description: 'Horas, montos y Excel',
    icon: FileSpreadsheet,
  },
];

const TAB_BY_ID: Record<AdminTabId, AdminTabMeta> = Object.fromEntries(
  TABS.map((t) => [t.id, t])
) as Record<AdminTabId, AdminTabMeta>;

interface BoxRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface SharedTransitionState {
  tab: AdminTabMeta;
  mode: 'indicator' | 'stage';
  from: BoxRect;
  to: BoxRect;
  phase: 'start' | 'expanding' | 'settling';
}

const SHARED_ELEMENT_DURATION_MS = 500;
const SHARED_ELEMENT_SETTLE_AT_MS = 350;

function readInitialAdminTheme(): AdminTheme {
  try {
    const saved = window.localStorage.getItem(ADMIN_THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Sin acceso a localStorage
  }
  return 'dark';
}

export function AdminLayout() {
  const { user, company, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  const [theme, setTheme] = useState<AdminTheme>(readInitialAdminTheme);

  const [clock, setClock] = useState(() => new Date());
  const [online, setOnline] = useState(
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true)
  );
  const [originMenuOpen, setOriginMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Datos en tiempo real para el listado de sucursales del header + contador de alertas
  const [branches, setBranches] = useState<Branch[]>([]);
  const [recentPunches, setRecentPunches] = useState<Punch[]>([]);
  const [pendingAlertsCount, setPendingAlertsCount] = useState(0);

  // Estado para transición Shared Elements (500ms)
  const [sharedTransition, setSharedTransition] =
    useState<SharedTransitionState | null>(null);
  const transitionTimersRef = useRef<{
    raf1?: number;
    raf2?: number;
    settle?: number;
    done?: number;
  }>({});

  const originMenuRef = useRef<HTMLDivElement | null>(null);
  const indicatorRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  // Refs y estado para Tab Pill Glide vertical unificado en todo el Origin-Aware Menu
  const menuListRef = useRef<HTMLDivElement | null>(null);
  const menuItemRefs = useRef<Record<MenuGlideKey, HTMLElement | null>>({
    overview: null,
    dashboard: null,
    employees: null,
    alerts: null,
    holidays: null,
    payroll: null,
    theme: null,
    fullscreen: null,
    logout: null,
  });
  const [hoveredMenuItem, setHoveredMenuItem] = useState<MenuGlideKey | null>(
    null
  );
  const [menuPill, setMenuPill] = useState<{
    y: number;
    height: number;
    visible: boolean;
  }>({ y: 0, height: 0, visible: false });

  const clearTransitionTimers = useCallback(() => {
    const t = transitionTimersRef.current;
    if (t.raf1 !== undefined) cancelAnimationFrame(t.raf1);
    if (t.raf2 !== undefined) cancelAnimationFrame(t.raf2);
    if (t.settle !== undefined) window.clearTimeout(t.settle);
    if (t.done !== undefined) window.clearTimeout(t.done);
    transitionTimersRef.current = {};
  }, []);

  useEffect(() => clearTransitionTimers, [clearTransitionTimers]);

  // Persistir preferencia de tema Claro / Oscuro del panel Admin
  useEffect(() => {
    try {
      window.localStorage.setItem(ADMIN_THEME_STORAGE_KEY, theme);
    } catch {
      // Sin acceso a localStorage
    }
  }, [theme]);

  // Sincronizar estado de pantalla completa si el usuario sale con Escape
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Reloj en vivo (Tucumán)
  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Estado Online / Offline del navegador
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  // Carga + polling cada 60s de sucursales, empleados activos en turno y alertas pendientes
  const refreshLiveStatus = useCallback(async () => {
    if (!company?.id) return;
    try {
      const [brs, recent, alerts] = await Promise.all([
        branchRepo.listByCompany(company.id),
        punchRepo.getRecentByCompany(company.id, 36),
        punchRepo.getPendingAlerts(company.id),
      ]);
      setBranches(brs);
      setRecentPunches(recent);
      setPendingAlertsCount(alerts.length);
    } catch {
      // Fallo silencioso en polling de cabecera
    }
  }, [company?.id]);

  useEffect(() => {
    void refreshLiveStatus();
    const timer = window.setInterval(
      () => void refreshLiveStatus(),
      ADMIN_POLLING_INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, [refreshLiveStatus]);

  useEffect(() => {
    if (online) {
      void refreshLiveStatus();
    }
  }, [online, refreshLiveStatus]);

  // Calcular cantidad de empleados activos (en turno abierto) por sucursal en tiempo real
  const activeCountByBranch = useMemo(() => {
    const counts: Record<string, number> = {};
    const punchesByEmp = new Map<string, Punch[]>();
    for (const p of recentPunches) {
      const list = punchesByEmp.get(p.employeeId) ?? [];
      list.push(p);
      punchesByEmp.set(p.employeeId, list);
    }
    const nowISO = nowTucumanISO();
    const orphanHours = company?.orphanShiftHours ?? DEFAULT_ORPHAN_SHIFT_HOURS;
    for (const list of punchesByEmp.values()) {
      const info = detectOpenShift(list, nowISO, orphanHours);
      if (info.hasOpenShift && info.openInPunch) {
        const bId = info.openInPunch.branchId;
        counts[bId] = (counts[bId] || 0) + 1;
      }
    }
    return counts;
  }, [recentPunches, company?.orphanShiftHours]);

  // Medición para Tab Pill Glide vertical unificado (secciones + tema + pantalla completa + salir)
  const targetMenuItem: MenuGlideKey = hoveredMenuItem ?? activeTab;
  useLayoutEffect(() => {
    const el = menuItemRefs.current[targetMenuItem];
    if (!el) return;
    setMenuPill({
      y: el.offsetTop,
      height: el.offsetHeight,
      visible: true,
    });
  }, [targetMenuItem, originMenuOpen, pendingAlertsCount, isFullscreen, theme]);

  // Cerrar Origin-Aware Menu al tocar fuera o Escape
  useEffect(() => {
    if (!originMenuOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (originMenuRef.current && !originMenuRef.current.contains(e.target as Node)) {
        setOriginMenuOpen(false);
        setHoveredMenuItem(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOriginMenuOpen(false);
        setHoveredMenuItem(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [originMenuOpen]);

  const toggleFullscreen = async () => {
    setOriginMenuOpen(false);
    setHoveredMenuItem(null);
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Algunos navegadores restringen fullscreen
    }
  };

  /**
   * Transición Shared Elements (500ms):
   * - mode = 'indicator': para VISTA GENERAL -> la tarjeta clickeada se desplaza a su
   *   posición exacta en la tarjeta indicadora centrada arriba mientras cambia el contenido abajo.
   * - mode = 'stage': para las 5 secciones -> la tarjeta clickeada (del menú o del layout de
   *   5 tarjetas) se amplía en 500ms cubriendo el área principal de la vista solicitada.
   */
  const triggerSharedTransition = useCallback(
    (
      tabId: AdminTabId,
      sourceEl: HTMLElement | null,
      mode: 'indicator' | 'stage' = tabId === 'overview' ? 'indicator' : 'stage'
    ) => {
      clearTransitionTimers();

      const tab = TAB_BY_ID[tabId];
      const sourceRect = sourceEl?.getBoundingClientRect();
      const indicatorRect = indicatorRef.current?.getBoundingClientRect();
      const stageRect = stageRef.current?.getBoundingClientRect();

      setOriginMenuOpen(false);
      setHoveredMenuItem(null);

      if (!sourceRect || sourceRect.width === 0) {
        setActiveTab(tabId);
        return;
      }

      let to: BoxRect | null = null;

      if (mode === 'indicator' && indicatorRect && indicatorRect.width > 0) {
        const targetWidth = Math.max(indicatorRect.width, 236);
        const centerX = indicatorRect.left + indicatorRect.width / 2;
        to = {
          top: indicatorRect.top,
          left: centerX - targetWidth / 2,
          width: targetWidth,
          height: indicatorRect.height,
        };
      } else if (stageRect && stageRect.width > 0) {
        const targetTop = Math.max(stageRect.top, 148);
        const availableHeight = Math.max(window.innerHeight - targetTop - 24, 320);
        const targetHeight = Math.min(
          Math.max(stageRect.height, 420),
          availableHeight
        );
        to = {
          top: targetTop,
          left: stageRect.left,
          width: Math.max(stageRect.width, 280),
          height: targetHeight,
        };
      }

      if (!to) {
        setActiveTab(tabId);
        return;
      }

      const from: BoxRect = {
        top: sourceRect.top,
        left: sourceRect.left,
        width: sourceRect.width,
        height: sourceRect.height,
      };

      setActiveTab(tabId);
      setSharedTransition({
        tab,
        mode,
        from,
        to,
        phase: 'start',
      });

      transitionTimersRef.current.raf1 = requestAnimationFrame(() => {
        transitionTimersRef.current.raf2 = requestAnimationFrame(() => {
          setSharedTransition((prev) =>
            prev ? { ...prev, phase: 'expanding' } : null
          );
        });
      });

      transitionTimersRef.current.settle = window.setTimeout(() => {
        setSharedTransition((prev) =>
          prev ? { ...prev, phase: 'settling' } : null
        );
      }, SHARED_ELEMENT_SETTLE_AT_MS);

      transitionTimersRef.current.done = window.setTimeout(() => {
        setSharedTransition(null);
        clearTransitionTimers();
      }, SHARED_ELEMENT_DURATION_MS);
    },
    [clearTransitionTimers]
  );

  if (!company) return null;

  const isLight = theme === 'light';
  const currentTabMeta = TAB_BY_ID[activeTab];
  const CurrentIndicatorIcon = currentTabMeta.icon;
  const isStageConcealed =
    sharedTransition !== null && sharedTransition.phase !== 'settling';
  const isIndicatorFlying =
    sharedTransition !== null &&
    sharedTransition.mode === 'indicator' &&
    sharedTransition.phase !== 'settling';

  return (
    <div
      data-theme={theme}
      className="admin-shell relative flex min-h-screen flex-col bg-slate-950 text-slate-100 [color-scheme:dark]"
    >
      {/* Fondo ambiental sutil para realzar la refracción del glassmorphism (backdrop 30px) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div
          className={`absolute -left-28 -top-24 h-[460px] w-[460px] rounded-full blur-[110px] ${
            isLight ? 'bg-sky-400/25' : 'bg-sky-500/[0.13]'
          }`}
        />
        <div
          className={`absolute right-[-110px] top-[18%] h-[420px] w-[420px] rounded-full blur-[120px] ${
            isLight ? 'bg-indigo-400/20' : 'bg-indigo-500/[0.11]'
          }`}
        />
        <div
          className={`absolute bottom-[-120px] left-[28%] h-[380px] w-[380px] rounded-full blur-[115px] ${
            isLight ? 'bg-emerald-400/20' : 'bg-emerald-500/[0.09]'
          }`}
        />
        <div
          className={`absolute right-[24%] top-[62%] h-[280px] w-[280px] rounded-full blur-[100px] ${
            isLight ? 'bg-amber-300/25' : 'bg-amber-500/[0.06]'
          }`}
        />
      </div>

      {/* Header Admin: [Botón Glassmorph Origin-Aware + Logo LABORO estático] | Reloj Tucumán | Sucursales en tiempo real */}
      <header className="admin-header sticky top-0 z-30 border-b border-white/10 bg-slate-900/90 px-4 py-3 backdrop-blur-2xl">
        <div className="mx-auto grid max-w-7xl grid-cols-[1fr_auto_1fr] items-center gap-3">
          {/* Izquierda: Botón relieve Glassmorph (Origin-Aware Menu) + Logo LABORO no interactuable */}
          <div className="flex items-center gap-3 justify-self-start sm:gap-3.5">
            {/* Botón con relieve glassmorph + Origin-Aware Menu */}
            <div ref={originMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setOriginMenuOpen((prev) => !prev)}
                aria-expanded={originMenuOpen}
                aria-haspopup="menu"
                aria-label="Abrir menú de navegación"
                title="Menú de secciones y preferencias"
                className="admin-glass-btn relative flex h-10 w-10 items-center justify-center rounded-2xl text-slate-100 sm:h-11 sm:w-11"
              >
                <span className="relative flex h-4 w-5 flex-col items-center justify-between">
                  <span
                    className={`block h-[2px] w-5 rounded-full bg-current transition-all duration-300 ease-out ${
                      originMenuOpen
                        ? `translate-y-[7px] rotate-45 ${
                            isLight ? 'bg-sky-600' : 'bg-sky-300'
                          }`
                        : ''
                    }`}
                  />
                  <span
                    className={`block h-[2px] w-3.5 self-start rounded-full bg-current transition-all duration-200 ease-out ${
                      originMenuOpen ? 'scale-x-0 opacity-0' : 'opacity-85'
                    }`}
                  />
                  <span
                    className={`block h-[2px] w-5 rounded-full bg-current transition-all duration-300 ease-out ${
                      originMenuOpen
                        ? `-translate-y-[7px] -rotate-45 ${
                            isLight ? 'bg-sky-600' : 'bg-sky-300'
                          }`
                        : ''
                    }`}
                  />
                </span>
              </button>

              {/* Origin-Aware Menu desplegable con color sólido + marco sutil 2px */}
              <div
                role="menu"
                aria-hidden={!originMenuOpen}
                data-open={originMenuOpen}
                className="admin-origin-menu absolute left-0 top-full z-40 mt-3 w-72 overflow-hidden rounded-3xl p-2.5"
              >
                <div className="mb-2 flex items-start justify-between gap-2 border-b border-slate-800 px-2.5 pb-2.5 pt-1">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-sky-400">
                      Panel Administrador
                    </p>
                    <p className="truncate text-sm font-bold text-white">
                      {company.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {user?.email}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-300">
                    Admin
                  </span>
                </div>

                {/* Lista completa con Tab Pill Glide continuo desde Vista General hasta Cerrar sesión */}
                <div
                  ref={menuListRef}
                  onMouseLeave={() => setHoveredMenuItem(null)}
                  className="relative space-y-1"
                >
                  {menuPill.visible && (
                    <div
                      aria-hidden="true"
                      className={`admin-tab-glider pointer-events-none absolute left-0 right-0 top-0 rounded-2xl ${
                        targetMenuItem === 'logout' ? 'admin-tab-glider-rose' : ''
                      }`}
                      style={{
                        transform: `translate3d(0, ${menuPill.y}px, 0)`,
                        height: `${menuPill.height}px`,
                      }}
                    />
                  )}

                  {TABS.map((tab, idx) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    const isHighlighted = targetMenuItem === tab.id;
                    return (
                      <button
                        key={tab.id}
                        ref={(el) => {
                          menuItemRefs.current[tab.id] = el;
                        }}
                        type="button"
                        role="menuitem"
                        tabIndex={originMenuOpen ? 0 : -1}
                        onMouseEnter={() => setHoveredMenuItem(tab.id)}
                        onFocus={() => setHoveredMenuItem(tab.id)}
                        onClick={(e) =>
                          triggerSharedTransition(
                            tab.id,
                            e.currentTarget,
                            tab.id === 'overview' ? 'indicator' : 'stage'
                          )
                        }
                        style={{
                          transitionDelay: originMenuOpen ? `${idx * 22}ms` : '0ms',
                        }}
                        className={`relative z-10 flex w-full items-center justify-between gap-3 rounded-2xl px-3 py-2 text-left transition-all duration-200 ${
                          originMenuOpen
                            ? 'translate-y-0 opacity-100'
                            : '-translate-y-1 opacity-0'
                        } ${
                          isHighlighted
                            ? 'text-white'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`flex h-8 w-8 items-center justify-center rounded-xl transition-colors ${
                              isActive
                                ? 'bg-sky-400/20 text-sky-300'
                                : 'bg-slate-800/90 text-slate-400'
                            }`}
                          >
                            <Icon className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-xs font-bold leading-tight">
                              {tab.label}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {tab.description}
                            </p>
                          </div>
                        </div>

                        {tab.id === 'alerts' && pendingAlertsCount > 0 ? (
                          <span className="inline-flex min-w-[22px] items-center justify-center rounded-full bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300 ring-1 ring-amber-400/40">
                            {pendingAlertsCount}
                          </span>
                        ) : isActive ? (
                          <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]" />
                        ) : null}
                      </button>
                    );
                  })}

                  <div className="my-2 border-t border-slate-800" />

                  {/* Toggle Switch: Tema Claro / Oscuro */}
                  <div
                    ref={(el) => {
                      menuItemRefs.current.theme = el;
                    }}
                    onMouseEnter={() => setHoveredMenuItem('theme')}
                    onFocus={() => setHoveredMenuItem('theme')}
                    className="relative z-10 flex items-center justify-between rounded-2xl px-3 py-2"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800/90 text-sky-400">
                        {isLight ? (
                          <Sun className="h-3.5 w-3.5 text-amber-500" />
                        ) : (
                          <Moon className="h-3.5 w-3.5 text-sky-300" />
                        )}
                      </span>
                      <span
                        className={`text-xs font-semibold transition-colors ${
                          targetMenuItem === 'theme' ? 'text-white' : 'text-slate-200'
                        }`}
                      >
                        {isLight ? 'Tema claro' : 'Tema oscuro'}
                      </span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isLight}
                      aria-label="Cambiar entre tema oscuro y tema claro"
                      tabIndex={originMenuOpen ? 0 : -1}
                      onClick={() =>
                        setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-300 ${
                        isLight
                          ? 'border-sky-500/60 bg-sky-500/25'
                          : 'border-slate-600 bg-slate-800'
                      }`}
                    >
                      <span
                        className={`inline-flex items-center justify-center rounded-full shadow-md transition-transform duration-300 ease-out ${
                          isLight
                            ? 'translate-x-5 bg-amber-400 text-slate-950'
                            : 'translate-x-0.5 bg-sky-400 text-slate-950'
                        }`}
                        style={{ height: '18px', width: '18px' }}
                      >
                        {isLight ? (
                          <Sun className="h-2.5 w-2.5" />
                        ) : (
                          <Moon className="h-2.5 w-2.5" />
                        )}
                      </span>
                    </button>
                  </div>

                  {/* Pantalla completa */}
                  <button
                    ref={(el) => {
                      menuItemRefs.current.fullscreen = el;
                    }}
                    type="button"
                    role="menuitem"
                    tabIndex={originMenuOpen ? 0 : -1}
                    onMouseEnter={() => setHoveredMenuItem('fullscreen')}
                    onFocus={() => setHoveredMenuItem('fullscreen')}
                    onClick={() => void toggleFullscreen()}
                    className={`relative z-10 flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-xs font-semibold transition-colors ${
                      targetMenuItem === 'fullscreen'
                        ? 'text-white'
                        : 'text-slate-200 hover:text-white'
                    }`}
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800/90 text-sky-400">
                      {isFullscreen ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </span>
                    {isFullscreen
                      ? 'Salir de pantalla completa'
                      : 'Pantalla completa'}
                  </button>

                  {/* Cerrar sesión */}
                  <button
                    ref={(el) => {
                      menuItemRefs.current.logout = el;
                    }}
                    type="button"
                    role="menuitem"
                    tabIndex={originMenuOpen ? 0 : -1}
                    onMouseEnter={() => setHoveredMenuItem('logout')}
                    onFocus={() => setHoveredMenuItem('logout')}
                    onClick={() => {
                      setOriginMenuOpen(false);
                      setHoveredMenuItem(null);
                      void logout();
                    }}
                    className="relative z-10 flex w-full items-center gap-2.5 rounded-2xl px-3 py-2 text-left text-xs font-semibold text-rose-300 transition-colors"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
                      <LogOut className="h-3.5 w-3.5" />
                    </span>
                    Cerrar sesión
                  </button>
                </div>
              </div>
            </div>

            {/* Logo LABORO estático (no interactuable; cambia automáticamente según tema) */}
            <img
              src={
                isLight
                  ? '/icons/laboro-logo.png'
                  : '/icons/laboro-logo-white.png'
              }
              alt="LABORO"
              draggable={false}
              className="pointer-events-none h-8 w-auto select-none object-contain sm:h-10"
            />
          </div>

          {/* Centro: Reloj en vivo (Tucumán) */}
          <div className="justify-self-center text-center">
            <div className="font-mono text-2xl font-black tracking-widest text-white sm:text-4xl">
              {formatTucumanClock(clock)}
            </div>
            <p className="text-[11px] font-medium text-slate-400 sm:text-xs">
              {formatTucumanDate(clock)}
            </p>
          </div>

          {/* Derecha: Listado en tiempo real de sucursales con (empleados activos) + luz verde/roja Kiosco */}
          <div className="flex max-w-full flex-wrap items-center justify-end gap-1.5 justify-self-end">
            {!online && (
              <span
                title="Tu navegador está sin conexión a internet"
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-bold text-rose-300"
              >
                <span className="h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_8px_rgba(244,63,94,0.9)]" />
                Sin red
              </span>
            )}

            {branches.length === 0 ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-slate-400">
                <span className="h-2 w-2 rounded-full bg-slate-500" />
                Sin sucursales
              </span>
            ) : (
              branches.map((br) => {
                const mins = minutesSince(br.lastSeen);
                const isKioskActive = br.active && mins < ONLINE_THRESHOLD_MINUTES;
                const activeCount = activeCountByBranch[br.id] || 0;
                const lastSeenLabel = br.lastSeen
                  ? formatTucumanDateTime(br.lastSeen)
                  : 'nunca conectada';

                return (
                  <button
                    key={br.id}
                    type="button"
                    onClick={(e) =>
                      triggerSharedTransition('dashboard', e.currentTarget, 'stage')
                    }
                    title={`${br.name} · Kiosco ${
                      isKioskActive
                        ? 'activo (online)'
                        : br.active
                          ? 'inactivo (sin conexión)'
                          : 'deshabilitado'
                    } · ${activeCount} empleado(s) en turno · Última conexión: ${lastSeenLabel}`}
                    className={`inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs transition backdrop-blur-md ${
                      isKioskActive
                        ? 'border-emerald-400/25 bg-white/[0.07] hover:border-emerald-400/45 hover:bg-white/[0.11]'
                        : 'border-rose-500/25 bg-white/[0.05] hover:border-rose-500/45 hover:bg-white/[0.09]'
                    }`}
                  >
                    <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
                      {isKioskActive && (
                        <span className="absolute inline-flex h-3 w-3 animate-ping rounded-full bg-emerald-400/55" />
                      )}
                      <span
                        className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                          isKioskActive
                            ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.95)]'
                            : 'bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.9)]'
                        }`}
                      />
                    </span>

                    <span className="max-w-[110px] truncate font-semibold text-slate-100 sm:max-w-[140px]">
                      {br.name}
                    </span>

                    <span
                      className={`font-mono text-[11px] font-bold ${
                        activeCount > 0 ? 'text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      ({activeCount})
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </header>

      {/* Capa Shared Elements (500ms) */}
      {sharedTransition && (() => {
        const SharedIcon = sharedTransition.tab.icon;
        const isExpanded = sharedTransition.phase !== 'start';
        const isSettling = sharedTransition.phase === 'settling';
        const rect = isExpanded ? sharedTransition.to : sharedTransition.from;
        const isIndicatorMode = sharedTransition.mode === 'indicator';

        return (
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-50"
          >
            {!isIndicatorMode && (
              <div
                className={`absolute inset-0 transition-opacity duration-300 ${
                  isLight ? 'bg-slate-900/20' : 'bg-slate-950/35'
                } ${isExpanded && !isSettling ? 'opacity-100' : 'opacity-0'}`}
              />
            )}

            <div
              className="admin-shared-card fixed overflow-hidden"
              style={{
                top: `${rect.top}px`,
                left: `${rect.left}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`,
                borderRadius: isIndicatorMode
                  ? '18px'
                  : isExpanded
                    ? '24px'
                    : '16px',
                opacity: isSettling ? 0 : 1,
              }}
            >
              {isIndicatorMode ? (
                <div className="flex h-full items-center justify-center gap-3 px-5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-400/20 text-sky-300 ring-1 ring-sky-400/35">
                    <SharedIcon className="h-4 w-4" />
                  </span>
                  <span className="truncate text-xs font-black uppercase tracking-[0.18em] text-white sm:text-sm">
                    {sharedTransition.tab.indicatorLabel}
                  </span>
                </div>
              ) : (
                <div
                  className={`flex h-full flex-col justify-between transition-all duration-500 ease-out ${
                    isExpanded ? 'p-6 sm:p-8' : 'px-3 py-2.5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <span
                        className={`flex items-center justify-center rounded-xl bg-sky-400/20 text-sky-300 ring-1 ring-sky-400/35 transition-all duration-500 ease-out ${
                          isExpanded ? 'h-12 w-12 rounded-2xl' : 'h-8 w-8'
                        }`}
                      >
                        <SharedIcon
                          className={`transition-all duration-500 ease-out ${
                            isExpanded ? 'h-6 w-6' : 'h-4 w-4'
                          }`}
                        />
                      </span>
                      <div>
                        <p
                          className={`font-bold leading-tight text-white transition-all duration-500 ease-out ${
                            isExpanded ? 'text-xl sm:text-2xl' : 'text-xs'
                          }`}
                        >
                          {sharedTransition.tab.label}
                        </p>
                        <p
                          className={`text-slate-300/80 transition-all duration-500 ease-out ${
                            isExpanded ? 'mt-0.5 text-xs sm:text-sm' : 'text-[10px]'
                          }`}
                        >
                          {sharedTransition.tab.description}
                        </p>
                      </div>
                    </div>

                    {sharedTransition.tab.id === 'alerts' &&
                    pendingAlertsCount > 0 ? (
                      <span className="inline-flex min-w-[26px] items-center justify-center rounded-full bg-amber-400/20 px-2 py-0.5 text-xs font-extrabold text-amber-300 ring-1 ring-amber-400/40">
                        {pendingAlertsCount}
                      </span>
                    ) : (
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.95)]" />
                    )}
                  </div>

                  <div
                    className={`mt-6 flex-1 rounded-2xl border border-white/10 bg-white/[0.03] transition-opacity duration-300 ${
                      isExpanded ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                </div>
              )}
            </div>
          </div>
        );
      })()}

      <main className="relative z-10 mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
        {/* Tarjeta indicadora centrada arriba de las tarjetas */}
        <div className="relative mb-6 flex min-h-[52px] items-center justify-center">
          {activeTab !== 'overview' && (
            <button
              type="button"
              onClick={(e) =>
                triggerSharedTransition('overview', e.currentTarget, 'indicator')
              }
              className="admin-glass-card admin-glass-card-hover absolute left-0 inline-flex items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Vista General</span>
            </button>
          )}

          <div
            ref={indicatorRef}
            className={`admin-glass-card inline-flex items-center gap-3 rounded-[18px] px-6 py-2.5 transition-opacity duration-150 ${
              isIndicatorFlying ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-400/15 text-sky-300 ring-1 ring-sky-400/35">
              <CurrentIndicatorIcon className="h-4 w-4" />
            </span>
            <span className="text-xs font-black uppercase tracking-[0.18em] text-white sm:text-sm">
              {currentTabMeta.indicatorLabel}
            </span>
          </div>
        </div>

        {/* Contenido dinámico debajo de la tarjeta indicadora */}
        <div
          ref={stageRef}
          className={`admin-shared-stage ${
            isStageConcealed
              ? 'scale-[0.985] opacity-0'
              : 'scale-100 opacity-100'
          }`}
        >
          {activeTab === 'overview' && (
            <OverviewTab
              company={company}
              onSelectSection={(sectionId, sourceEl) =>
                triggerSharedTransition(sectionId, sourceEl, 'stage')
              }
            />
          )}
          {activeTab === 'dashboard' && (
            <DashboardTab
              company={company}
              onBranchesChanged={() => void refreshLiveStatus()}
            />
          )}
          {activeTab === 'employees' && <EmployeesTab company={company} />}
          {activeTab === 'alerts' && (
            <AlertsPunchesTab
              company={company}
              onAlertsChanged={() => void refreshLiveStatus()}
            />
          )}
          {activeTab === 'holidays' && <HolidaysTab company={company} />}
          {activeTab === 'payroll' && <PayrollTab company={company} />}
        </div>
      </main>
    </div>
  );
}
