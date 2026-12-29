import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  AlertTriangle,
  Calculator,
  Calendar,
} from 'lucide-react';
import { branchRepo, employeeRepo, holidayRepo, punchRepo } from '../../services';
import { useToast } from '../../components/ToastProvider';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { StatusBadge } from '../../components/StatusBadge';
import { QuickDatePicker } from '../../components/QuickDatePicker';
import {
  BASE_MODE_LABELS,
  PAY_PERIODS,
  PAY_PERIOD_LABELS,
  PUNCH_FLAG_LABELS,
} from '../../domain/constants';
import type {
  Branch,
  Company,
  Employee,
  Holiday,
  PayPeriod,
  Punch,
} from '../../domain/models';
import { calculatePayroll, getAlertFlagsOnly } from '../../domain/payrollEngine';
import {
  buildOperationalRangeISO,
  getDateRangePreset,
  type DateRangePreset,
} from '../../utils/timezone';
import { exportPayrollToExcel } from '../../utils/excelExporter';

function formatMoney(val: number): string {
  return `$${Number(val || 0).toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PayrollTab({ company }: { company: Company }) {
  const { showToast } = useToast();

  const initial = getDateRangePreset('current_month');
  const [fromDate, setFromDate] = useState(initial.from);
  const [toDate, setToDate] = useState(initial.to);
  const [payPeriodFilter, setPayPeriodFilter] = useState<PayPeriod | ''>('');
  const [branchFilter, setBranchFilter] = useState('');
  const [activeView, setActiveView] = useState<'summary' | 'daily' | 'branches'>(
    'summary'
  );

  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [punches, setPunches] = useState<Punch[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const loadPayrollData = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const { fromISO, toISO } = buildOperationalRangeISO(fromDate, toDate);
      const [brs, emps, hols, punchList] = await Promise.all([
        branchRepo.listByCompany(company.id),
        employeeRepo.listByCompany(company.id),
        holidayRepo.listByCompany(company.id),
        punchRepo.getByRange(company.id, { fromISO, toISO }),
      ]);
      setBranches(brs);
      setEmployees(emps);
      setHolidays(hols);
      setPunches(punchList);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Error al cargar datos de liquidación',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [company?.id, fromDate, toDate, showToast]);

  useEffect(() => {
    void loadPayrollData();
  }, [loadPayrollData]);

  const applyPreset = (preset: DateRangePreset) => {
    const r = getDateRangePreset(preset);
    setFromDate(r.from);
    setToDate(r.to);
  };

  const payrollResult = useMemo(
    () =>
      calculatePayroll({
        employees,
        punches,
        holidays,
        fromDate,
        toDate,
        payPeriodFilter,
        branchFilter,
      }),
    [employees, punches, holidays, fromDate, toDate, payPeriodFilter, branchFilter]
  );

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await exportPayrollToExcel({
        payrollResult,
        companyName: company.name,
        fromDate,
        toDate,
      });
      showToast('Archivo Excel (.xlsx) descargado con 3 solapas', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo exportar el Excel',
        'error'
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">
            Liquidación de Horas y Exportación Excel
          </h2>
          <p className="text-xs text-slate-400">
            Totalización unificada por empleado sobre snapshots congelados · Corte operativo 03:00 AM Tucumán.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleExportExcel()}
          disabled={loading || exporting}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-sm hover:bg-emerald-400 disabled:opacity-50"
        >
          <FileSpreadsheet className="h-4 w-4" />
          {exporting ? 'Generando Excel...' : 'Exportar Excel (.xlsx)'}
        </button>
      </div>

      <div className="admin-glass-card relative z-20 space-y-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400">
            <Calendar className="h-3.5 w-3.5" /> Atajos:
          </span>
          {(
            [
              { id: 'this_week', label: 'Esta semana' },
              { id: 'last_week', label: 'Semana pasada' },
              { id: 'last_fortnight', label: 'Última quincena' },
              { id: 'current_month', label: 'Mes actual' },
            ] as Array<{ id: DateRangePreset; label: string }>
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => applyPreset(btn.id)}
              className="rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white"
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
              Desde
            </label>
            <QuickDatePicker
              value={fromDate}
              onChange={setFromDate}
              dark
              ariaLabel="Fecha desde"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
              Hasta
            </label>
            <QuickDatePicker
              value={toDate}
              onChange={setToDate}
              dark
              ariaLabel="Fecha hasta"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
              Período de pago
            </label>
            <select
              value={payPeriodFilter}
              onChange={(e) => setPayPeriodFilter(e.target.value as PayPeriod | '')}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="">Todos</option>
              {Object.values(PAY_PERIODS).map((p) => (
                <option key={p} value={p}>
                  {PAY_PERIOD_LABELS[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-400">
              Sucursal
            </label>
            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="">Todas (unificado)</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {payrollResult.incompleteShifts.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <div className="flex items-center gap-2 font-bold text-amber-300">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            Atención: {payrollResult.incompleteShifts.length} turno(s) incompleto(s) en el rango (no suman horas fantasma):
          </div>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {payrollResult.incompleteShifts.slice(0, 8).map((s) => (
              <li key={s.shiftId}>
                <strong className="text-white">{s.employeeName}</strong> ({s.branchName}) — {s.dateKey} · Entrada:{' '}
                {s.inTime} / Salida: {s.outTime}. Cerralo desde &ldquo;Alertas y Fichajes&rdquo;.
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="admin-glass-card admin-glass-card-hover rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-300/80">Total Hs Normales</p>
          <p className="mt-1 text-xl font-bold text-white">
            {payrollResult.totals.totalNormalHours} h
          </p>
        </div>
        <div className="admin-glass-card admin-glass-card-hover rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-300/80">Total Hs Extras</p>
          <p className="mt-1 text-xl font-bold text-sky-400">
            {payrollResult.totals.totalOvertimeHours} h
          </p>
        </div>
        <div className="admin-glass-card admin-glass-card-hover rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-300/80">Total Hs Dom/Feriados</p>
          <p className="mt-1 text-xl font-bold text-purple-400">
            {payrollResult.totals.totalSundayHolidayHours} h
          </p>
        </div>
        <div className="admin-glass-card-emerald rounded-2xl p-4">
          <p className="text-xs font-semibold text-emerald-300">TOTAL A PAGAR</p>
          <p className="mt-1 text-xl font-extrabold text-emerald-300">
            {formatMoney(payrollResult.totals.totalPay)}
          </p>
        </div>
      </div>

      <div className="inline-flex rounded-xl border border-slate-800 bg-slate-900 p-1">
        {(
          [
            { id: 'summary', label: '1. Resumen Liquidación' },
            { id: 'daily', label: '2. Detalle Diario' },
            { id: 'branches', label: '3. Costo por Sucursal' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveView(tab.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              activeView === tab.id
                ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingSpinner dark label="Calculando liquidación..." />
      ) : activeView === 'summary' ? (
        <div className="admin-glass-card overflow-x-auto rounded-2xl">
          <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
            <thead className="bg-slate-950/70 uppercase text-slate-400">
              <tr>
                <th className="px-3 py-3">Empleado</th>
                <th className="px-3 py-3">Modalidad</th>
                <th className="px-3 py-3 text-right">Hs Norm.</th>
                <th className="px-3 py-3 text-right">Hs Extras</th>
                <th className="px-3 py-3 text-right">Hs Dom/Fer</th>
                <th className="px-3 py-3 text-right">Base $</th>
                <th className="px-3 py-3 text-right">Extras $</th>
                <th className="px-3 py-3 text-right">Dom/Fer $</th>
                <th className="px-3 py-3 text-right">TOTAL $</th>
                <th className="px-3 py-3 text-center">Alertas</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {payrollResult.employeeSummaries.map((row) => (
                <tr key={row.employeeId} className="hover:bg-slate-800/40">
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <p className="font-semibold text-white">{row.employeeName}</p>
                      {row.isDeletedEmployee && (
                        <StatusBadge dark variant="slate">
                          Baja
                        </StatusBadge>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {row.dni ? `DNI ${row.dni}` : 'Legajo histórico'}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 text-slate-300">
                    {BASE_MODE_LABELS[row.baseMode]} · {PAY_PERIOD_LABELS[row.payPeriod]}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">{row.normalHours}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-sky-400">
                    {row.overtimeHours}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-purple-400">
                    {row.sundayHolidayHours}
                  </td>
                  <td className="px-3 py-2.5 text-right">{formatMoney(row.basePay)}</td>
                  <td className="px-3 py-2.5 text-right">{formatMoney(row.overtimePay)}</td>
                  <td className="px-3 py-2.5 text-right">
                    {formatMoney(row.sundayHolidayPay)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-bold text-emerald-400">
                    {formatMoney(row.totalPay)}
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {row.pendingAlertsCount > 0 ? (
                      <StatusBadge dark variant="amber">
                        {row.pendingAlertsCount}
                      </StatusBadge>
                    ) : (
                      <span className="text-slate-600">0</span>
                    )}
                  </td>
                </tr>
              ))}
              {payrollResult.employeeSummaries.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    <Calculator className="mx-auto mb-1 h-6 w-6 opacity-40" />
                    Sin registros para liquidar en este período.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : activeView === 'daily' ? (
        <div className="admin-glass-card overflow-x-auto rounded-2xl">
          <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
            <thead className="bg-slate-950/70 uppercase text-slate-400">
              <tr>
                <th className="px-3 py-3">Fecha</th>
                <th className="px-3 py-3">Día</th>
                <th className="px-3 py-3">Empleado</th>
                <th className="px-3 py-3">Sucursal</th>
                <th className="px-3 py-3">Entrada</th>
                <th className="px-3 py-3">Salida</th>
                <th className="px-3 py-3 text-right">Hs Reales</th>
                <th className="px-3 py-3">Dom/Fer</th>
                <th className="px-3 py-3">Eventos Empleado</th>
                <th className="px-3 py-3">Alertas / Nota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 text-slate-200">
              {payrollResult.dailyDetails.map((d) => (
                <tr key={d.shiftId} className="hover:bg-slate-800/40">
                  <td className="px-3 py-2.5 font-mono">{d.dateDisplay}</td>
                  <td className="px-3 py-2.5">{d.weekdayName}</td>
                  <td className="px-3 py-2.5 font-semibold text-white">
                    {d.employeeName}
                  </td>
                  <td className="px-3 py-2.5">
                    {d.outBranchName ? `${d.branchName} → ${d.outBranchName}` : d.branchName}
                  </td>
                  <td className="px-3 py-2.5 font-mono">{d.inTime}</td>
                  <td className="px-3 py-2.5 font-mono">{d.outTime}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-white">
                    {d.realHours}
                  </td>
                  <td className="px-3 py-2.5">
                    {d.isSundayOrHoliday ? (
                      <StatusBadge dark variant="purple">
                        Sí
                      </StatusBadge>
                    ) : (
                      <span className="text-slate-500">No</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-emerald-300/90">
                    {d.employeeEvents || <span className="text-slate-600">—</span>}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-400">
                    {getAlertFlagsOnly(d.flags)
                      .map((f) => PUNCH_FLAG_LABELS[f] || f)
                      .join(', ')}
                    {d.adminNote ? ` — ${d.adminNote}` : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Tabla 3A: Totales por sucursal */}
          <div className="admin-glass-card overflow-x-auto rounded-2xl">
            <div className="border-b border-slate-800 bg-slate-950/60 px-4 py-2.5 text-xs font-bold uppercase text-slate-400">
              Totales por Sucursal (costo prorrateado por proporción de horas trabajadas)
            </div>
            <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
              <thead className="bg-slate-950/40 uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">ID. Sucursal</th>
                  <th className="px-4 py-3 text-right">Empleados</th>
                  <th className="px-4 py-3 text-right">Fichajes</th>
                  <th className="px-4 py-3 text-right">Horas Totales</th>
                  <th className="px-4 py-3 text-right">% Participación</th>
                  <th className="px-4 py-3 text-right">Costo de personal $</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {payrollResult.branchCosts.map((b) => (
                  <tr key={b.branchId} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-semibold text-white">
                      {b.branchName}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{b.employeeCount}</td>
                    <td className="px-4 py-3 text-right font-mono">{b.punchCount}</td>
                    <td className="px-4 py-3 text-right font-mono">{b.totalHours}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-400">
                      {b.sharePercent}%
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-400">
                      {formatMoney(b.estimatedCost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Tabla 3B: Detalle de horas por empleado en cada sucursal */}
          <div className="admin-glass-card overflow-x-auto rounded-2xl">
            <div className="border-b border-slate-800 bg-slate-950/60 px-4 py-2.5 text-xs font-bold uppercase text-slate-400">
              Detalle de Horas por Empleado y Sucursal (sin alterar el pago unificado)
            </div>
            <table className="min-w-full divide-y divide-slate-800 text-left text-xs">
              <thead className="bg-slate-950/40 uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Sucursal</th>
                  <th className="px-4 py-3">Empleado</th>
                  <th className="px-4 py-3">DNI</th>
                  <th className="px-4 py-3 text-right">Hs Trabajadas</th>
                  <th className="px-4 py-3 text-right">% Participación</th>
                  <th className="px-4 py-3 text-right">Costo Prorrateado $</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-slate-200">
                {payrollResult.branchEmployeeBreakdown.map((row) => (
                  <tr
                    key={`${row.branchId}-${row.employeeId}`}
                    className="hover:bg-slate-800/40"
                  >
                    <td className="px-4 py-2.5 font-semibold text-slate-200">
                      {row.branchName}
                    </td>
                    <td className="px-4 py-2.5 text-white">{row.employeeName}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-400">
                      {row.dni || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{row.hours}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-slate-400">
                      {row.sharePercent}%
                    </td>
                    <td className="px-4 py-2.5 text-right font-semibold text-emerald-400">
                      {formatMoney(row.proratedCost)}
                    </td>
                  </tr>
                ))}
                {payrollResult.branchEmployeeBreakdown.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                      Sin horas registradas por sucursal en el período.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
