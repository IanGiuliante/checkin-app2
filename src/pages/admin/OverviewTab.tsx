import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  FileSpreadsheet,
  RefreshCw,
  Store,
  Users,
} from 'lucide-react';
import {
  branchRepo,
  employeeRepo,
  holidayRepo,
  punchRepo,
} from '../../services';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import {
  ADMIN_POLLING_INTERVAL_MS,
  DEFAULT_ORPHAN_SHIFT_HOURS,
  HOLIDAY_KINDS,
  ONLINE_THRESHOLD_MINUTES,
} from '../../domain/constants';
import {
  type Branch,
  type Company,
  type Employee,
  type Holiday,
  type Punch,
} from '../../domain/models';
import { detectOpenShift } from '../../domain/shiftDetector';
import { calculatePayroll } from '../../domain/payrollEngine';
import {
  addDaysToDateKey,
  buildOperationalRangeISO,
  formatDateKeyDisplay,
  formatTucumanTime,
  getDateRangePreset,
  getTucumanDateKey,
  minutesSince,
  nowTucumanISO,
} from '../../utils/timezone';

export type OverviewSectionId =
  | 'dashboard'
  | 'employees'
  | 'alerts'
  | 'holidays'
  | 'payroll';

interface OverviewTabProps {
  company: Company;
  onSelectSection: (
    sectionId: OverviewSectionId,
    sourceEl: HTMLElement | null
  ) => void;
}

function formatMoney(value: number): string {
  return `$${Number(value || 0).toLocaleString('es-AR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function OverviewTab({ company, onSelectSection }: OverviewTabProps) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [recentPunches, setRecentPunches] = useState<Punch[]>([]);
  const [weekPunches, setWeekPunches] = useState<Punch[]>([]);
  const [pendingAlerts, setPendingAlerts] = useState<Punch[]>([]);
  const [weekRange, setWeekRange] = useState(() => getDateRangePreset('this_week'));
  const [lastRefreshedAt, setLastRefreshedAt] = useState<string | null>(null);
  const [refreshingPayroll, setRefreshingPayroll] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadPreview = useCallback(
    async ({ silent = false, manual = false } = {}) => {
      if (!company?.id) return;
      if (!silent) setLoading(true);
      if (manual) setRefreshingPayroll(true);
      try {
        // Recalcular siempre desde el lunes de la semana actual hasta hoy (Tucumán)
        const currentWeek = getDateRangePreset('this_week');
        setWeekRange(currentWeek);
        const { fromISO, toISO } = buildOperationalRangeISO(
          currentWeek.from,
          currentWeek.to
        );
        const [brs, emps, hols, recent, alerts, week] = await Promise.all([
          branchRepo.listByCompany(company.id),
          employeeRepo.listByCompany(company.id),
          holidayRepo.listByCompany(company.id),
          punchRepo.getRecentByCompany(company.id, 36),
          punchRepo.getPendingAlerts(company.id),
          punchRepo.getByRange(company.id, { fromISO, toISO }),
        ]);
        setBranches(brs);
        setEmployees(emps);
        setHolidays(hols);
        setRecentPunches(recent);
        setPendingAlerts(alerts);
        setWeekPunches(week);
        setLastRefreshedAt(nowTucumanISO());
      } catch {
        // Silencioso en polling
      } finally {
        if (!silent) setLoading(false);
        if (manual) setRefreshingPayroll(false);
      }
    },
    [company?.id]
  );

  useEffect(() => {
    void loadPreview();
    const timer = window.setInterval(
      () => void loadPreview({ silent: true }),
      ADMIN_POLLING_INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, [loadPreview]);

  // Métricas en vivo
  const maxBranches = company.plan?.maxBranches ?? 1;
  const maxEmployees = company.plan?.maxEmployees ?? 0;

  const activeBranches = branches.filter((b) => b.active).length;
  const inactiveBranches = branches.length - activeBranches;
  const onlineBranches = branches.filter(
    (b) => b.active && minutesSince(b.lastSeen) < ONLINE_THRESHOLD_MINUTES
  ).length;

  const activeEmployees = employees.filter((e) => e.active).length;
  const faceReadyEmployees = employees.filter(
    (e) => e.faceDescriptor && e.faceDescriptor.length === 128
  ).length;

  const totalInShift = useMemo(() => {
    let count = 0;
    const punchesByEmp = new Map<string, Punch[]>();
    for (const p of recentPunches) {
      const list = punchesByEmp.get(p.employeeId) ?? [];
      list.push(p);
      punchesByEmp.set(p.employeeId, list);
    }
    const nowISO = nowTucumanISO();
    const orphanHours = company.orphanShiftHours ?? DEFAULT_ORPHAN_SHIFT_HOURS;
    for (const list of punchesByEmp.values()) {
      const info = detectOpenShift(list, nowISO, orphanHours);
      if (info.hasOpenShift) count += 1;
    }
    return count;
  }, [recentPunches, company.orphanShiftHours]);

  // Próximos feriados tomando como referencia el día actual + 30 días
  const upcomingHolidays30 = useMemo(() => {
    const todayKey = getTucumanDateKey(nowTucumanISO());
    const limit30Key = addDaysToDateKey(todayKey, 30);
    return holidays
      .filter(
        (h) =>
          h.date >= todayKey &&
          h.date <= limit30Key &&
          h.kind !== HOLIDAY_KINDS.LABORAL
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [holidays]);

  const weekPayrollPreview = useMemo(() => {
    return calculatePayroll({
      employees,
      punches: weekPunches,
      holidays,
      fromDate: weekRange.from,
      toDate: weekRange.to,
    });
  }, [employees, weekPunches, holidays, weekRange.from, weekRange.to]);

  const totalWeekHours =
    Math.round(
      (weekPayrollPreview.totals.totalNormalHours +
        weekPayrollPreview.totals.totalOvertimeHours +
        weekPayrollPreview.totals.totalSundayHolidayHours) *
        100
    ) / 100;

  const hasPendingAlerts = pendingAlerts.length >= 1;

  if (loading) {
    return <LoadingSpinner dark label="Cargando vista general..." />;
  }

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-6">
      {/* 1. SUCURSALES — Al hacer click despliega terminales y kioscos */}
      <button
        type="button"
        onClick={(e) => onSelectSection('dashboard', e.currentTarget)}
        className="admin-glass-card admin-glass-card-hover group flex flex-col justify-between rounded-3xl p-6 text-left lg:col-span-2"
      >
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-sky-300">
              SUCURSALES
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-sky-400/25 bg-sky-500/15 text-sky-300 transition-transform duration-300 group-hover:scale-110">
              <Store className="h-5 w-5" />
            </span>
          </div>

          <p className="mt-4 text-4xl font-black tracking-tight text-white">
            {branches.length}
            <span className="ml-1.5 text-base font-medium text-slate-400">
              / {maxBranches}
            </span>
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
              {onlineBranches} online
            </span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">
              {activeBranches} activas · {inactiveBranches} inactivas
            </span>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-3 text-xs font-semibold text-sky-300/90">
          <span>Desplegar terminales y kioscos</span>
          <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>
      </button>

      {/* 2. EMPLEADOS */}
      <button
        type="button"
        onClick={(e) => onSelectSection('employees', e.currentTarget)}
        className="admin-glass-card admin-glass-card-hover group flex flex-col justify-between rounded-3xl p-6 text-left lg:col-span-2"
      >
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-indigo-300">
              EMPLEADOS
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-indigo-400/25 bg-indigo-500/15 text-indigo-300 transition-transform duration-300 group-hover:scale-110">
              <Users className="h-5 w-5" />
            </span>
          </div>

          <p className="mt-4 text-4xl font-black tracking-tight text-white">
            {employees.length}
            <span className="ml-1.5 text-base font-medium text-slate-400">
              / {maxEmployees}
            </span>
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="font-bold text-emerald-400">
              {totalInShift} en turno ahora
            </span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">
              {activeEmployees} activos · {faceReadyEmployees} con rostro
            </span>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-3 text-xs font-semibold text-indigo-300/90">
          <span>Legajos, horarios y tarifas</span>
          <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>
      </button>

      {/* 3. ALERTAS Y FICHAJES — Ícono pulsante SÓLO si alertas >= 1 */}
      <button
        type="button"
        onClick={(e) => onSelectSection('alerts', e.currentTarget)}
        className="admin-glass-card-amber group flex flex-col justify-between rounded-3xl p-6 text-left lg:col-span-2"
      >
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-amber-300">
              ALERTAS Y FICHAJES
            </span>
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-400/15 ring-1 ring-amber-400/40">
              {hasPendingAlerts && (
                <span
                  aria-hidden="true"
                  className="admin-alert-ring pointer-events-none absolute inset-0 rounded-2xl border-2 border-amber-400/80"
                />
              )}
              <AlertTriangle
                className={`relative h-5 w-5 text-amber-300 ${
                  hasPendingAlerts ? 'admin-alert-pulse' : ''
                }`}
              />
            </div>
          </div>

          <p className="mt-4 text-4xl font-black tracking-tight text-amber-100">
            {pendingAlerts.length}
            <span className="ml-2 text-base font-medium text-amber-200/70">
              pendientes
            </span>
          </p>

          <p className="mt-3 text-xs text-amber-100/75">
            {recentPunches.length} fichaje(s) recientes ·{' '}
            {hasPendingAlerts
              ? 'Requiere revisión manual'
              : 'Sin alertas pendientes'}
          </p>
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-amber-400/20 pt-3 text-xs font-semibold text-amber-300">
          <span>Validaciones y auditoría</span>
          <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>
      </button>

      {/* 4. FERIADOS — Próximos feriados en los siguientes 30 días */}
      <button
        type="button"
        onClick={(e) => onSelectSection('holidays', e.currentTarget)}
        className="admin-glass-card admin-glass-card-hover group flex flex-col justify-between rounded-3xl p-6 text-left lg:col-span-3"
      >
        <div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-purple-300">
              FERIADOS (PRÓXIMOS 30 DÍAS)
            </span>
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-purple-400/25 bg-purple-500/15 text-purple-300 transition-transform duration-300 group-hover:scale-110">
              <CalendarDays className="h-5 w-5" />
            </span>
          </div>

          <p className="mt-4 text-4xl font-black tracking-tight text-white">
            {upcomingHolidays30.length}
            <span className="ml-2 text-base font-medium text-slate-400">
              {upcomingHolidays30.length === 1 ? 'próximo feriado' : 'próximos feriados'}
            </span>
          </p>

          {upcomingHolidays30.length > 0 ? (
            <div className="mt-3 space-y-1 text-xs">
              {upcomingHolidays30.slice(0, 3).map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-2 text-slate-200"
                >
                  <span className="truncate font-semibold text-purple-200">
                    {formatDateKeyDisplay(h.date)} — {h.name}
                  </span>
                  <span className="shrink-0 rounded-full border border-purple-400/30 bg-purple-500/15 px-2 py-0.5 text-[10px] font-semibold text-purple-300">
                    {h.scope === 'global' ? 'General' : 'Especial'}
                  </span>
                </div>
              ))}
              {upcomingHolidays30.length > 3 && (
                <p className="text-[11px] text-slate-400">
                  +{upcomingHolidays30.length - 3} fecha(s) más en los próximos 30 días
                </p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-400">
              Sin feriados en los próximos 30 días ({holidays.length} en el calendario anual)
            </p>
          )}
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-3 text-xs font-semibold text-purple-300/90">
          <span>Calendario general y fechas especiales</span>
          <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>
      </button>

      {/* 5. LIQUIDACIÓN — Acumulado semanal desde el Lunes con botón de Refresh manual */}
      <div
        role="button"
        tabIndex={0}
        onClick={(e) => onSelectSection('payroll', e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectSection('payroll', e.currentTarget);
          }
        }}
        className="admin-glass-card-emerald group flex cursor-pointer flex-col justify-between rounded-3xl p-6 text-left transition hover:border-emerald-400/50 focus:outline-none lg:col-span-3"
      >
        <div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-emerald-300">
                LIQUIDACIÓN SEMANAL
              </span>
              <p className="mt-0.5 text-[11px] text-emerald-100/70">
                Desde Lun {formatDateKeyDisplay(weekRange.from)} hasta hoy
                {lastRefreshedAt ? ` · Act. ${formatTucumanTime(lastRefreshedAt)}` : ''}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                title="Actualizar monto semanal ahora"
                aria-label="Actualizar liquidación semanal"
                disabled={refreshingPayroll}
                onClick={(e) => {
                  e.stopPropagation();
                  void loadPreview({ silent: true, manual: true });
                }}
                className="inline-flex h-10 w-10 items-center justify-center rounded-2xl border border-emerald-400/35 bg-emerald-500/20 text-emerald-200 transition hover:bg-emerald-500/35 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshingPayroll ? 'animate-spin' : ''}`}
                />
              </button>
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/15 text-emerald-300 transition-transform duration-300 group-hover:scale-110">
                <FileSpreadsheet className="h-5 w-5" />
              </span>
            </div>
          </div>

          <p className="mt-4 text-4xl font-black tracking-tight text-emerald-200">
            {formatMoney(weekPayrollPreview.totals.totalPay)}
          </p>

          <p className="mt-3 text-xs text-emerald-100/80">
            Acumulado desde el lunes: <strong>{totalWeekHours} hs</strong> totales (
            {weekPayrollPreview.totals.totalOvertimeHours} hs extras ·{' '}
            {weekPayrollPreview.totals.totalSundayHolidayHours} hs dom/fer)
          </p>
        </div>

        <div className="mt-6 flex items-center justify-between border-t border-emerald-400/20 pt-3 text-xs font-semibold text-emerald-300">
          <span>Horas, montos y exportación Excel (.xlsx)</span>
          <ArrowUpRight className="h-4 w-4 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
        </div>
      </div>
    </div>
  );
}
