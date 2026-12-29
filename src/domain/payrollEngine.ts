/**
 * Motor puro de liquidación de horas y sueldos (TypeScript estricto, SIN imports de Firebase ni UI).
 * 100% determinístico en zona horaria America/Argentina/Tucuman (corte operativo 03:00 AM).
 */
import {
  ALERT_TRIGGERING_FLAGS,
  BASE_MODES,
  DEFAULT_PAYROLL_RULES,
  FACE_MATCH_STATUS,
  INFO_ONLY_FLAGS,
  OPERATIONAL_CUTOFF_HOUR,
  OVERTIME_ROUNDING,
  OVERTIME_TRIGGERS,
  PUNCH_FLAG_LABELS,
  PUNCH_FLAGS,
  PUNCH_TYPES,
  hasAlertTriggeringFlag,
} from './constants';
import type {
  BaseMode,
  Employee,
  Holiday,
  OvertimeRounding,
  PayPeriod,
  PayrollRules,
  Punch,
  PunchFlag,
} from './models';
import {
  diffHours,
  formatDateKeyDisplay,
  formatTucumanTime,
  getOperationalDateKey,
  getTucumanWeekKey,
  getWeekdayNameEs,
  isSundayDateKey,
} from '../utils/timezone';

const EPS = 1e-6;

export interface EmployeePayrollSummary {
  employeeId: string;
  employeeName: string;
  dni: string;
  isDeletedEmployee: boolean;
  baseMode: BaseMode;
  payPeriod: PayPeriod;
  normalHours: number;
  overtimeHours: number;
  sundayHolidayHours: number;
  basePay: number;
  overtimePay: number;
  sundayHolidayPay: number;
  totalPay: number;
  pendingAlertsCount: number;
  incompleteShiftsCount: number;
}

export interface DailyShiftDetail {
  shiftId: string;
  dateKey: string;
  dateDisplay: string;
  weekdayName: string;
  employeeId: string;
  employeeName: string;
  branchId: string;
  branchName: string;
  outBranchName: string | null;
  inTime: string;
  outTime: string;
  realHours: number;
  isSundayOrHoliday: boolean;
  isIncomplete: boolean;
  flags: PunchFlag[];
  employeeEvents: string;
  adminNote: string;
}

export interface BranchCostSummary {
  branchId: string;
  branchName: string;
  employeeCount: number;
  punchCount: number;
  totalHours: number;
  sharePercent: number;
  estimatedCost: number;
}

export interface BranchEmployeeBreakdownRow {
  branchId: string;
  branchName: string;
  employeeId: string;
  employeeName: string;
  dni: string;
  hours: number;
  sharePercent: number;
  proratedCost: number;
}

export interface IncompleteShiftWarning {
  shiftId: string;
  dateKey: string;
  employeeId: string;
  employeeName: string;
  branchName: string;
  inTime: string;
  outTime: string;
}

export interface PayrollTotals {
  totalNormalHours: number;
  totalOvertimeHours: number;
  totalSundayHolidayHours: number;
  totalPay: number;
}

export interface PayrollResult {
  employeeSummaries: EmployeePayrollSummary[];
  dailyDetails: DailyShiftDetail[];
  branchCosts: BranchCostSummary[];
  branchEmployeeBreakdown: BranchEmployeeBreakdownRow[];
  incompleteShifts: IncompleteShiftWarning[];
  totals: PayrollTotals;
}

export interface CalculatePayrollParams {
  employees: readonly Employee[];
  punches: readonly Punch[];
  holidays?: readonly Holiday[];
  fromDate?: string | null;
  toDate?: string | null;
  payPeriodFilter?: PayPeriod | '';
  branchFilter?: string;
}

interface BuiltShift {
  shiftId: string;
  dateKey: string;
  weekKey: string;
  weekdayName: string;
  employeeId: string;
  employeeName: string;
  employeeDni: string;
  branchId: string;
  branchName: string;
  outBranchName: string | null;
  inPunch: Punch | null;
  outPunch: Punch | null;
  inTimeISO: string | null;
  outTimeISO: string | null;
  realHours: number;
  isIncomplete: boolean;
  isSundayOrHoliday: boolean;
  flags: PunchFlag[];
  employeeEvents: string;
  hasUnresolvedAlert: boolean;
  adminNote: string;
  snapshot: PayrollRules;
}

export function round2(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
}

/**
 * Aplica la regla de redondeo configurada sobre horas extras o horas de Domingos/Feriados.
 *
 * - EXACTO: conserva la fracción exacta (4 decimales).
 * - BLOQUE_15_MIN: por bloque de 15 min cumplidos (0-14m=0; 15-29m=0.25h; 30-44m=0.5h; 45-59m=0.75h).
 * - BLOQUE_30_MIN: por bloque de 30 min cumplidos (0-29m=0; 30-59m=0.5h).
 * - HORA_ENTERA_DESDE_30_MIN: 0-29m=0h; 30-59m=1h entera (ej. 1h29m=1h; 1h30m=2h).
 */
export function roundOvertimeHours(
  rawHours: number,
  roundingMode: OvertimeRounding = OVERTIME_ROUNDING.EXACTO
): number {
  if (!Number.isFinite(rawHours) || rawHours <= EPS) {
    return 0;
  }

  const totalMinutes = rawHours * 60;

  switch (roundingMode) {
    case OVERTIME_ROUNDING.BLOQUE_15_MIN: {
      const blocks = Math.floor((totalMinutes + EPS) / 15);
      return round4(blocks * 0.25);
    }
    case OVERTIME_ROUNDING.BLOQUE_30_MIN: {
      const blocks = Math.floor((totalMinutes + EPS) / 30);
      return round4(blocks * 0.5);
    }
    case OVERTIME_ROUNDING.HORA_ENTERA_DESDE_30_MIN: {
      const wholeHours = Math.floor((totalMinutes + EPS) / 60);
      const remMinutes = totalMinutes - wholeHours * 60;
      return wholeHours + (remMinutes + EPS >= 30 ? 1 : 0);
    }
    case OVERTIME_ROUNDING.EXACTO:
    default:
      return round4(rawHours);
  }
}

function getEffectiveTs(punch: Punch): string {
  return punch.effectiveTimestamp || punch.serverTimestamp || punch.deviceTimestamp;
}

function extractAdminNotes(inPunch: Punch | null, outPunch: Punch | null): string {
  const logs = [...(inPunch?.auditLog || []), ...(outPunch?.auditLog || [])];
  if (logs.length === 0) return '';
  return logs
    .map((l) => `${l.reason}${l.editedBy ? ` (${l.editedBy})` : ''}`)
    .join(' | ');
}

function buildEmployeeEvents(
  inPunch: Punch | null,
  outPunch: Punch | null,
  combinedFlags: Set<PunchFlag>
): string {
  const events: string[] = [];

  const appendFaceEvent = (label: string, punch: Punch | null) => {
    if (!punch) return;
    if (punch.faceMatchStatus === FACE_MATCH_STATUS.MATCH) {
      const dist =
        typeof punch.faceMatchDistance === 'number'
          ? ` (dist. ${punch.faceMatchDistance.toFixed(3)})`
          : '';
      events.push(`${label}: Rostro verificado MATCH${dist}`);
    }
  };

  appendFaceEvent('Entrada', inPunch);
  appendFaceEvent('Salida', outPunch);

  for (const flag of INFO_ONLY_FLAGS) {
    if (combinedFlags.has(flag)) {
      events.push(PUNCH_FLAG_LABELS[flag]);
    }
  }

  return events.join(' | ');
}

export function getAlertFlagsOnly(flags: readonly PunchFlag[] = []): PunchFlag[] {
  return flags.filter((f) =>
    (ALERT_TRIGGERING_FLAGS as readonly string[]).includes(f)
  );
}

function resolveSnapshot(
  inPunch: Punch | null,
  outPunch: Punch | null,
  employee: Employee | null
): PayrollRules {
  return (
    inPunch?.payrollSnapshot ||
    outPunch?.payrollSnapshot ||
    employee?.payrollRules ||
    { ...DEFAULT_PAYROLL_RULES }
  );
}

function buildShifts(
  punches: readonly Punch[],
  employeeMap: Map<string, Employee>,
  holidaySet: Set<string>,
  fromDate: string | null,
  toDate: string | null
): BuiltShift[] {
  const byShift = new Map<string, { inPunch: Punch | null; outPunch: Punch | null }>();

  for (const punch of punches) {
    if (!punch || !punch.shiftId) continue;
    const pair = byShift.get(punch.shiftId) ?? { inPunch: null, outPunch: null };
    if (punch.type === PUNCH_TYPES.IN) {
      pair.inPunch = punch;
    } else if (punch.type === PUNCH_TYPES.OUT) {
      pair.outPunch = punch;
    }
    byShift.set(punch.shiftId, pair);
  }

  const shifts: BuiltShift[] = [];
  for (const [shiftId, { inPunch, outPunch }] of byShift.entries()) {
    const anchor = inPunch || outPunch;
    if (!anchor) continue;

    // Clasificación estricta según el día operativo de la Entrada (corte 03:00 AM)
    const anchorTs = getEffectiveTs(anchor);
    const dateKey = getOperationalDateKey(anchorTs, OPERATIONAL_CUTOFF_HOUR);

    // TOPE_SEMANAL y liquidación se evalúan estrictamente con turnos dentro de [fromDate, toDate]
    if (fromDate && dateKey < fromDate) continue;
    if (toDate && dateKey > toDate) continue;

    const employee = employeeMap.get(anchor.employeeId) || null;
    const snapshot = resolveSnapshot(inPunch, outPunch, employee);
    const isSunday = isSundayDateKey(dateKey);
    const isHoliday = holidaySet.has(dateKey);
    const isSundayOrHoliday = isSunday || isHoliday;

    const combinedFlags = new Set<PunchFlag>([
      ...(inPunch?.flags || []),
      ...(outPunch?.flags || []),
    ]);

    const hasUnresolvedAlert =
      Boolean(
        inPunch && !inPunch.alertResolved && hasAlertTriggeringFlag(inPunch.flags)
      ) ||
      Boolean(
        outPunch && !outPunch.alertResolved && hasAlertTriggeringFlag(outPunch.flags)
      );

    let isIncomplete =
      !inPunch ||
      !outPunch ||
      combinedFlags.has(PUNCH_FLAGS.INCOMPLETE_SHIFT);

    let realHours = 0;
    if (!isIncomplete && inPunch && outPunch) {
      const h = diffHours(getEffectiveTs(inPunch), getEffectiveTs(outPunch));
      if (h > 0) {
        realHours = h;
      } else {
        isIncomplete = true;
        combinedFlags.add(PUNCH_FLAGS.INCOMPLETE_SHIFT);
      }
    } else {
      combinedFlags.add(PUNCH_FLAGS.INCOMPLETE_SHIFT);
    }

    const outBranchName =
      outPunch && outPunch.branchId !== anchor.branchId ? outPunch.branchName : null;

    shifts.push({
      shiftId,
      dateKey,
      weekKey: getTucumanWeekKey(dateKey),
      weekdayName: getWeekdayNameEs(dateKey),
      employeeId: anchor.employeeId,
      employeeName: employee?.fullName || anchor.employeeName || 'Empleado eliminado',
      employeeDni: employee?.dni || '',
      branchId: anchor.branchId,
      branchName: anchor.branchName || 'Sucursal eliminada',
      outBranchName,
      inPunch,
      outPunch,
      inTimeISO: inPunch ? getEffectiveTs(inPunch) : null,
      outTimeISO: outPunch ? getEffectiveTs(outPunch) : null,
      realHours: isIncomplete ? 0 : realHours,
      isIncomplete,
      isSundayOrHoliday,
      flags: Array.from(combinedFlags),
      employeeEvents: buildEmployeeEvents(inPunch, outPunch, combinedFlags),
      hasUnresolvedAlert,
      adminNote: extractAdminNotes(inPunch, outPunch),
      snapshot,
    });
  }

  shifts.sort((a, b) => {
    const ta = new Date(a.inTimeISO || a.outTimeISO || 0).getTime();
    const tb = new Date(b.inTimeISO || b.outTimeISO || 0).getTime();
    return ta - tb;
  });

  return shifts;
}

/**
 * Calcula la liquidación unificada por empleado, detalle diario y costo prorrateado por sucursal.
 */
export function calculatePayroll({
  employees = [],
  punches = [],
  holidays = [],
  fromDate = null,
  toDate = null,
  payPeriodFilter = '',
  branchFilter = '',
}: CalculatePayrollParams): PayrollResult {
  const holidaySet = new Set(
    (holidays || [])
      .filter((h) => h.kind !== 'LABORAL')
      .map((h) => h.date || h.id)
  );
  const employeeMap = new Map<string, Employee>(employees.map((e) => [e.id, e]));

  // Construir primero TODOS los turnos dentro del rango operativo [fromDate, toDate]
  // conservando fichajes de empleados/sucursales eliminados físicamente.
  const rawShiftsInRange = buildShifts(
    punches,
    employeeMap,
    holidaySet,
    fromDate,
    toDate
  );

  // Aplicar filtros opcionales (payPeriodFilter y branchFilter)
  const allShifts = rawShiftsInRange.filter((s) => {
    if (payPeriodFilter) {
      const emp = employeeMap.get(s.employeeId);
      const effectivePayPeriod = emp?.payrollRules?.payPeriod || s.snapshot.payPeriod;
      if (effectivePayPeriod !== payPeriodFilter) return false;
    }
    if (branchFilter && s.branchId !== branchFilter) {
      return false;
    }
    return true;
  });

  // Agrupar shifts por empleado (totalización unificada independiente de la sucursal donde fichó)
  const shiftsByEmp = new Map<string, BuiltShift[]>();

  // Incluir empleados activos/existentes que cumplan los filtros (incluso si tienen 0 fichajes)
  for (const emp of employees) {
    if (payPeriodFilter && emp.payrollRules?.payPeriod !== payPeriodFilter) continue;
    if (branchFilter && emp.defaultBranchId !== branchFilter) continue;
    shiftsByEmp.set(emp.id, []);
  }

  // Asegurar inclusión de empleados (incluidos los eliminados físicamente) que tengan fichajes en el rango
  for (const s of allShifts) {
    const list = shiftsByEmp.get(s.employeeId) ?? [];
    list.push(s);
    shiftsByEmp.set(s.employeeId, list);
  }

  // Contar fichajes y empleados distintos dentro del rango por sucursal
  const branchStatsMap = new Map<string, BranchCostSummary>();
  const branchEmployeeSets = new Map<string, Set<string>>();
  const ensureBranchStat = (branchId: string, branchName: string): BranchCostSummary => {
    const key = branchId || 'sin-sucursal';
    let stat = branchStatsMap.get(key);
    if (!stat) {
      stat = {
        branchId: key,
        branchName: branchName || 'Sucursal eliminada',
        employeeCount: 0,
        punchCount: 0,
        totalHours: 0,
        sharePercent: 0,
        estimatedCost: 0,
      };
      branchStatsMap.set(key, stat);
      branchEmployeeSets.set(key, new Set<string>());
    }
    return stat;
  };

  for (const s of allShifts) {
    if (s.inPunch) {
      const stat = ensureBranchStat(s.inPunch.branchId, s.inPunch.branchName);
      stat.punchCount += 1;
      branchEmployeeSets.get(stat.branchId)?.add(s.inPunch.employeeId);
    }
    if (s.outPunch) {
      const stat = ensureBranchStat(s.outPunch.branchId, s.outPunch.branchName);
      stat.punchCount += 1;
      branchEmployeeSets.get(stat.branchId)?.add(s.outPunch.employeeId);
    }
  }

  const employeeSummaries: EmployeePayrollSummary[] = [];
  const incompleteShifts: IncompleteShiftWarning[] = [];
  const branchEmployeeBreakdown: BranchEmployeeBreakdownRow[] = [];

  for (const [employeeId, empShifts] of shiftsByEmp.entries()) {
    const emp = employeeMap.get(employeeId) || null;
    const latestShift = empShifts[empShifts.length - 1] || null;
    const fallbackRules =
      latestShift?.snapshot || emp?.payrollRules || { ...DEFAULT_PAYROLL_RULES };

    const validShifts: BuiltShift[] = [];
    let pendingAlertsCount = 0;

    for (const s of empShifts) {
      if (s.hasUnresolvedAlert) pendingAlertsCount += 1;
      if (s.isIncomplete) {
        incompleteShifts.push({
          shiftId: s.shiftId,
          dateKey: s.dateKey,
          employeeId: s.employeeId,
          employeeName: s.employeeName,
          branchName: s.branchName,
          inTime: formatTucumanTime(s.inTimeISO),
          outTime: formatTucumanTime(s.outTimeISO),
        });
      } else {
        validShifts.push(s);
      }
    }

    let normalHours = 0;
    let overtimeHours = 0;
    let sundayHolidayHours = 0;
    let basePay = 0;
    let overtimePay = 0;
    let sundayHolidayPay = 0;

    // 1. Domingos y Feriados (bolsa separada, NO computan al tope semanal L–S)
    // Regla cerrada: acumulan las horas de ese día operativo y aplican el mismo `overtimeRounding`
    const regularShifts: BuiltShift[] = [];
    const sunHolByDate = new Map<string, BuiltShift[]>();

    for (const s of validShifts) {
      if (s.isSundayOrHoliday) {
        const list = sunHolByDate.get(s.dateKey) ?? [];
        list.push(s);
        sunHolByDate.set(s.dateKey, list);
      } else {
        regularShifts.push(s);
      }
    }

    for (const dayList of sunHolByDate.values()) {
      const dayRawHours = dayList.reduce((acc, s) => acc + s.realHours, 0);
      const dayRounding = dayList[dayList.length - 1].snapshot.overtimeRounding;
      const roundedDayHours = roundOvertimeHours(dayRawHours, dayRounding);
      sundayHolidayHours += roundedDayHours;

      if (dayRawHours > EPS && roundedDayHours > EPS) {
        for (const s of dayList) {
          const shareHours = roundedDayHours * (s.realHours / dayRawHours);
          sundayHolidayPay += shareHours * Number(s.snapshot.sundayHolidayRate || 0);
        }
      }
    }

    // 2. Turnos Lunes a Sábado (no feriados) — totalizados de forma unificada por empleado
    const noneShifts = regularShifts.filter(
      (s) =>
        (s.snapshot.overtimeTrigger || OVERTIME_TRIGGERS.NINGUNO) ===
        OVERTIME_TRIGGERS.NINGUNO
    );
    const dailyShifts = regularShifts.filter(
      (s) => s.snapshot.overtimeTrigger === OVERTIME_TRIGGERS.TOPE_DIARIO
    );
    const weeklyShifts = regularShifts.filter(
      (s) => s.snapshot.overtimeTrigger === OVERTIME_TRIGGERS.TOPE_SEMANAL
    );

    // 2a. NINGUNO
    for (const s of noneShifts) {
      normalHours += s.realHours;
      if (s.snapshot.baseMode === BASE_MODES.POR_HORA) {
        basePay += s.realHours * Number(s.snapshot.baseAmount || 0);
      }
    }

    // 2b. TOPE_DIARIO (agrupado por fecha operativa — soporta múltiples turnos / sucursales en el día)
    const dailyByDate = new Map<string, BuiltShift[]>();
    for (const s of dailyShifts) {
      const list = dailyByDate.get(s.dateKey) ?? [];
      list.push(s);
      dailyByDate.set(s.dateKey, list);
    }

    for (const dayList of dailyByDate.values()) {
      const dayLimit = Number(dayList[0].snapshot.overtimeLimitHours || 8);
      const dayRounding = dayList[dayList.length - 1].snapshot.overtimeRounding;
      let acc = 0;
      let dayRawOvertime = 0;
      const overtimeSegments: Array<{ shift: BuiltShift; rawOt: number }> = [];

      for (const s of dayList) {
        const prevAcc = acc;
        acc += s.realHours;
        const shiftNormal = Math.max(0, Math.min(acc, dayLimit) - prevAcc);
        const shiftRawOt = Math.max(0, s.realHours - shiftNormal);

        normalHours += shiftNormal;
        if (s.snapshot.baseMode === BASE_MODES.POR_HORA) {
          basePay += shiftNormal * Number(s.snapshot.baseAmount || 0);
        }
        if (shiftRawOt > EPS) {
          dayRawOvertime += shiftRawOt;
          overtimeSegments.push({ shift: s, rawOt: shiftRawOt });
        }
      }

      if (dayRawOvertime > EPS) {
        const roundedDayOt = roundOvertimeHours(dayRawOvertime, dayRounding);
        overtimeHours += roundedDayOt;
        for (const seg of overtimeSegments) {
          const share = roundedDayOt * (seg.rawOt / dayRawOvertime);
          overtimePay += share * Number(seg.shift.snapshot.overtimeRate || 0);
        }
      }
    }

    // 2c. TOPE_SEMANAL (estrictamente sobre fichajes dentro del rango [fromDate, toDate])
    const weeklyByWeek = new Map<string, BuiltShift[]>();
    for (const s of weeklyShifts) {
      const list = weeklyByWeek.get(s.weekKey) ?? [];
      list.push(s);
      weeklyByWeek.set(s.weekKey, list);
    }

    for (const weekList of weeklyByWeek.values()) {
      const weekLimit = Number(weekList[0].snapshot.overtimeLimitHours || 48);
      const weekRounding = weekList[weekList.length - 1].snapshot.overtimeRounding;
      let acc = 0;
      let weekRawOvertime = 0;
      const overtimeSegments: Array<{ shift: BuiltShift; rawOt: number }> = [];

      for (const s of weekList) {
        const prevAcc = acc;
        acc += s.realHours;
        const shiftNormal = Math.max(0, Math.min(acc, weekLimit) - prevAcc);
        const shiftRawOt = Math.max(0, s.realHours - shiftNormal);

        normalHours += shiftNormal;
        if (s.snapshot.baseMode === BASE_MODES.POR_HORA) {
          basePay += shiftNormal * Number(s.snapshot.baseAmount || 0);
        }
        if (shiftRawOt > EPS) {
          weekRawOvertime += shiftRawOt;
          overtimeSegments.push({ shift: s, rawOt: shiftRawOt });
        }
      }

      if (weekRawOvertime > EPS) {
        const roundedWeekOt = roundOvertimeHours(weekRawOvertime, weekRounding);
        overtimeHours += roundedWeekOt;
        for (const seg of overtimeSegments) {
          const share = roundedWeekOt * (seg.rawOt / weekRawOvertime);
          overtimePay += share * Number(seg.shift.snapshot.overtimeRate || 0);
        }
      }
    }

    // 3. Regla cerrada SUELDO_FIJO:
    // Aplica el baseAmount completo (sin prorratear) ÚNICAMENTE si el empleado registra al menos
    // un fichaje en el rango consultado, sumando aparte Extras $ y Dom/Fer $.
    const effectiveBaseMode = fallbackRules.baseMode;
    const hasAtLeastOnePunchInRange = empShifts.length > 0;
    if (effectiveBaseMode === BASE_MODES.SUELDO_FIJO) {
      basePay = hasAtLeastOnePunchInRange ? Number(fallbackRules.baseAmount || 0) : 0;
    }

    const totalPay = round2(basePay + overtimePay + sundayHolidayPay);
    const employeeName =
      emp?.fullName || empShifts[0]?.employeeName || 'Empleado eliminado';
    const dni = emp?.dni || '';

    employeeSummaries.push({
      employeeId,
      employeeName,
      dni,
      isDeletedEmployee: !emp,
      baseMode: effectiveBaseMode,
      payPeriod: fallbackRules.payPeriod,
      normalHours: round2(normalHours),
      overtimeHours: round2(overtimeHours),
      sundayHolidayHours: round2(sundayHolidayHours),
      basePay: round2(basePay),
      overtimePay: round2(overtimePay),
      sundayHolidayPay: round2(sundayHolidayPay),
      totalPay,
      pendingAlertsCount,
      incompleteShiftsCount: empShifts.filter((s) => s.isIncomplete).length,
    });

    // 4. Prorrateo de horas y costo estimado por sucursal según proporción de horas trabajadas
    // (sin alterar el pago unificado del empleado).
    const hoursByBranch = new Map<string, { branchName: string; hours: number }>();
    let totalEmpValidHours = 0;

    for (const s of validShifts) {
      totalEmpValidHours += s.realHours;
      const prev = hoursByBranch.get(s.branchId) ?? {
        branchName: s.branchName,
        hours: 0,
      };
      prev.hours += s.realHours;
      hoursByBranch.set(s.branchId, prev);
    }

    if (totalEmpValidHours > EPS) {
      for (const [bId, info] of hoursByBranch.entries()) {
        const share = info.hours / totalEmpValidHours;
        const proratedCost = totalPay * share;
        const stat = ensureBranchStat(bId, info.branchName);
        stat.totalHours += info.hours;
        stat.estimatedCost += proratedCost;

        branchEmployeeBreakdown.push({
          branchId: bId,
          branchName: info.branchName,
          employeeId,
          employeeName,
          dni,
          hours: round2(info.hours),
          sharePercent: round2(share * 100),
          proratedCost: round2(proratedCost),
        });
      }
    } else if (totalPay > EPS && empShifts.length > 0) {
      // Caso borde: SUELDO_FIJO con fichaje incompleto en el rango (0 hs cerradas pero basePay > 0)
      const firstBranchId = empShifts[0].branchId;
      const firstBranchName = empShifts[0].branchName;
      const stat = ensureBranchStat(firstBranchId, firstBranchName);
      stat.estimatedCost += totalPay;

      branchEmployeeBreakdown.push({
        branchId: firstBranchId,
        branchName: firstBranchName,
        employeeId,
        employeeName,
        dni,
        hours: 0,
        sharePercent: 100,
        proratedCost: round2(totalPay),
      });
    }
  }

  employeeSummaries.sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'es'));

  const dailyDetails: DailyShiftDetail[] = allShifts.map((s) => ({
    shiftId: s.shiftId,
    dateKey: s.dateKey,
    dateDisplay: formatDateKeyDisplay(s.dateKey),
    weekdayName: s.weekdayName,
    employeeId: s.employeeId,
    employeeName: s.employeeName,
    branchId: s.branchId,
    branchName: s.branchName,
    outBranchName: s.outBranchName,
    inTime: s.inTimeISO ? formatTucumanTime(s.inTimeISO) : '--:--',
    outTime: s.outTimeISO ? formatTucumanTime(s.outTimeISO) : '--:--',
    realHours: round2(s.realHours),
    isSundayOrHoliday: s.isSundayOrHoliday,
    isIncomplete: s.isIncomplete,
    flags: s.flags,
    employeeEvents: s.employeeEvents,
    adminNote: s.adminNote,
  }));

  const rawBranchCosts = Array.from(branchStatsMap.values());
  const grandTotalBranchHours = rawBranchCosts.reduce((acc, b) => acc + b.totalHours, 0);
  const grandTotalBranchPunches = rawBranchCosts.reduce((acc, b) => acc + b.punchCount, 0);

  const branchCosts: BranchCostSummary[] = rawBranchCosts
    .map((b) => {
      const empCount = branchEmployeeSets.get(b.branchId)?.size ?? 0;
      const shareRatio =
        grandTotalBranchHours > EPS
          ? b.totalHours / grandTotalBranchHours
          : grandTotalBranchPunches > 0
            ? b.punchCount / grandTotalBranchPunches
            : 0;
      return {
        ...b,
        employeeCount: empCount,
        totalHours: round2(b.totalHours),
        sharePercent: round2(shareRatio * 100),
        estimatedCost: round2(b.estimatedCost),
      };
    })
    .sort((a, b) => a.branchName.localeCompare(b.branchName, 'es'));

  branchEmployeeBreakdown.sort(
    (a, b) =>
      a.branchName.localeCompare(b.branchName, 'es') ||
      a.employeeName.localeCompare(b.employeeName, 'es')
  );

  const totals: PayrollTotals = {
    totalNormalHours: round2(employeeSummaries.reduce((a, b) => a + b.normalHours, 0)),
    totalOvertimeHours: round2(employeeSummaries.reduce((a, b) => a + b.overtimeHours, 0)),
    totalSundayHolidayHours: round2(
      employeeSummaries.reduce((a, b) => a + b.sundayHolidayHours, 0)
    ),
    totalPay: round2(employeeSummaries.reduce((a, b) => a + b.totalPay, 0)),
  };

  return {
    employeeSummaries,
    dailyDetails,
    branchCosts,
    branchEmployeeBreakdown,
    incompleteShifts,
    totals,
  };
}
