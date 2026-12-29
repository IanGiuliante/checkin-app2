import { describe, expect, it } from 'vitest';
import { calculatePayroll, roundOvertimeHours } from './payrollEngine';
import {
  BASE_MODES,
  FACE_MATCH_STATUS,
  OVERTIME_ROUNDING,
  OVERTIME_TRIGGERS,
  PAY_PERIODS,
  PUNCH_FLAGS,
  PUNCH_TYPES,
} from './constants';
import type { Employee, PayrollRules, Punch } from './models';

function makeEmployee(
  id: string,
  fullName: string,
  dni: string,
  payrollRules: PayrollRules,
  defaultBranchId = 'br-1'
): Employee {
  return {
    id,
    companyId: 'comp-1',
    fullName,
    dni,
    defaultBranchId,
    pinHash: 'a'.repeat(64),
    photoUrl: null,
    faceDescriptor: null,
    active: true,
    payrollRules,
    weeklySchedule: null,
  };
}

function makeShiftPunches(params: {
  shiftId: string;
  employeeId: string;
  employeeName: string;
  branchId?: string;
  branchName?: string;
  outBranchId?: string;
  outBranchName?: string;
  inISO: string;
  outISO?: string | null;
  snapshot: PayrollRules;
  inFlags?: Punch['flags'];
  alertResolved?: boolean;
}): Punch[] {
  const {
    shiftId,
    employeeId,
    employeeName,
    branchId = 'br-1',
    branchName = 'Casa Central',
    outBranchId = branchId,
    outBranchName = branchName,
    inISO,
    outISO = null,
    snapshot,
    inFlags = [],
    alertResolved = false,
  } = params;

  const list: Punch[] = [
    {
      id: `${shiftId}-in`,
      clientPunchId: `${shiftId}-in`,
      companyId: 'comp-1',
      branchId,
      branchName,
      employeeId,
      employeeName,
      shiftId,
      type: PUNCH_TYPES.IN,
      deviceTimestamp: inISO,
      serverTimestamp: inISO,
      effectiveTimestamp: inISO,
      offlineSync: false,
      photoUrl: null,
      photoPending: false,
      faceMatchStatus: FACE_MATCH_STATUS.MATCH,
      faceMatchDistance: 0.25,
      flags: inFlags,
      alertResolved,
      payrollSnapshot: { ...snapshot },
      auditLog: [],
    },
  ];

  if (outISO) {
    list.push({
      id: `${shiftId}-out`,
      clientPunchId: `${shiftId}-out`,
      companyId: 'comp-1',
      branchId: outBranchId,
      branchName: outBranchName,
      employeeId,
      employeeName,
      shiftId,
      type: PUNCH_TYPES.OUT,
      deviceTimestamp: outISO,
      serverTimestamp: outISO,
      effectiveTimestamp: outISO,
      offlineSync: false,
      photoUrl: null,
      photoPending: false,
      faceMatchStatus: FACE_MATCH_STATUS.MATCH,
      faceMatchDistance: 0.25,
      flags: [],
      alertResolved: false,
      payrollSnapshot: { ...snapshot },
      auditLog: [],
    });
  }
  return list;
}

describe('roundOvertimeHours', () => {
  it('aplica BLOQUE_15_MIN, BLOQUE_30_MIN y HORA_ENTERA_DESDE_30_MIN correctamente', () => {
    expect(roundOvertimeHours(14 / 60, OVERTIME_ROUNDING.BLOQUE_15_MIN)).toBe(0);
    expect(roundOvertimeHours(15 / 60, OVERTIME_ROUNDING.BLOQUE_15_MIN)).toBe(0.25);
    expect(roundOvertimeHours(44 / 60, OVERTIME_ROUNDING.BLOQUE_15_MIN)).toBe(0.5);
    expect(roundOvertimeHours(59 / 60, OVERTIME_ROUNDING.BLOQUE_15_MIN)).toBe(0.75);
    expect(roundOvertimeHours(29 / 60, OVERTIME_ROUNDING.BLOQUE_30_MIN)).toBe(0);
    expect(roundOvertimeHours(30 / 60, OVERTIME_ROUNDING.BLOQUE_30_MIN)).toBe(0.5);
    expect(roundOvertimeHours(29 / 60, OVERTIME_ROUNDING.HORA_ENTERA_DESDE_30_MIN)).toBe(0);
    expect(roundOvertimeHours(30 / 60, OVERTIME_ROUNDING.HORA_ENTERA_DESDE_30_MIN)).toBe(1);
    expect(roundOvertimeHours(89 / 60, OVERTIME_ROUNDING.HORA_ENTERA_DESDE_30_MIN)).toBe(1);
    expect(roundOvertimeHours(90 / 60, OVERTIME_ROUNDING.HORA_ENTERA_DESDE_30_MIN)).toBe(2);
  });
});

describe('payrollEngine — Casos de negocio cerrados', () => {
  it('Caso "Juan Pérez": 48h semanales, extra $5000, fracción 15 min cumplidos, domingo $5000 en bolsa separada y redondeado', () => {
    const juanRules: PayrollRules = {
      payPeriod: PAY_PERIODS.SEMANAL,
      baseMode: BASE_MODES.SUELDO_FIJO,
      baseAmount: 200000,
      overtimeTrigger: OVERTIME_TRIGGERS.TOPE_SEMANAL,
      overtimeLimitHours: 48,
      overtimeRate: 5000,
      sundayHolidayRate: 5000,
      overtimeRounding: OVERTIME_ROUNDING.BLOQUE_15_MIN,
    };

    const employee = makeEmployee('emp-juan', 'Juan Pérez', '30111222', juanRules);

    // Lunes a Viernes: 5 x 8h = 40h
    // Sábado: 9h 20m -> L-S = 49h 20m -> extra = 1h 20m -> BLOQUE_15_MIN = 1.25h ($6250)
    // Domingo: 5h 20m -> bolsa separada con BLOQUE_15_MIN = 5.25h ($26250), NO suma al tope de 48h!
    const punches: Punch[] = [
      ...makeShiftPunches({
        shiftId: 's-mon',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-07T08:00:00-03:00',
        outISO: '2026-12-07T16:00:00-03:00',
        snapshot: juanRules,
      }),
      ...makeShiftPunches({
        shiftId: 's-tue',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-08T08:00:00-03:00',
        outISO: '2026-12-08T16:00:00-03:00',
        snapshot: juanRules,
      }),
      ...makeShiftPunches({
        shiftId: 's-wed',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-09T08:00:00-03:00',
        outISO: '2026-12-09T16:00:00-03:00',
        snapshot: juanRules,
      }),
      ...makeShiftPunches({
        shiftId: 's-thu',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-10T08:00:00-03:00',
        outISO: '2026-12-10T16:00:00-03:00',
        snapshot: juanRules,
      }),
      ...makeShiftPunches({
        shiftId: 's-fri',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-11T08:00:00-03:00',
        outISO: '2026-12-11T16:00:00-03:00',
        snapshot: juanRules,
      }),
      ...makeShiftPunches({
        shiftId: 's-sat',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-12T08:00:00-03:00',
        outISO: '2026-12-12T17:20:00-03:00',
        snapshot: juanRules,
      }),
      ...makeShiftPunches({
        shiftId: 's-sun',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-13T09:00:00-03:00',
        outISO: '2026-12-13T14:20:00-03:00',
        snapshot: juanRules,
      }),
    ];

    const result = calculatePayroll({
      employees: [employee],
      punches,
      holidays: [],
      fromDate: '2026-12-07',
      toDate: '2026-12-13',
    });

    const summary = result.employeeSummaries[0];
    expect(summary.normalHours).toBe(48);
    expect(summary.overtimeHours).toBe(1.25);
    expect(summary.sundayHolidayHours).toBe(5.25);
    expect(summary.basePay).toBe(200000);
    expect(summary.overtimePay).toBe(6250);
    expect(summary.sundayHolidayPay).toBe(26250);
    expect(summary.totalPay).toBe(232500);
  });

  it('Caso "Pepita": 8h diarias, extra $6000, hora entera desde minuto 30 (8h29m=0 extra, 8h30m=1h extra) y Dom/Fer acumulando antes de redondear', () => {
    const pepitaRules: PayrollRules = {
      payPeriod: PAY_PERIODS.QUINCENAL,
      baseMode: BASE_MODES.POR_HORA,
      baseAmount: 4000,
      overtimeTrigger: OVERTIME_TRIGGERS.TOPE_DIARIO,
      overtimeLimitHours: 8,
      overtimeRate: 6000,
      sundayHolidayRate: 7000,
      overtimeRounding: OVERTIME_ROUNDING.HORA_ENTERA_DESDE_30_MIN,
    };

    const employee = makeEmployee('emp-pepita', 'Pepita Gómez', '35222333', pepitaRules);

    const punches: Punch[] = [
      // 8h 29m -> 0 extra
      ...makeShiftPunches({
        shiftId: 'p-1',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-07T08:00:00-03:00',
        outISO: '2026-12-07T16:29:00-03:00',
        snapshot: pepitaRules,
      }),
      // 8h 30m -> 1h extra
      ...makeShiftPunches({
        shiftId: 'p-2',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-08T08:00:00-03:00',
        outISO: '2026-12-08T16:30:00-03:00',
        snapshot: pepitaRules,
      }),
      // Domingo horario cortado: 2h15m + 2h15m = 4h30m acumulados -> HORA_ENTERA_DESDE_30_MIN = 5h ($35.000)
      ...makeShiftPunches({
        shiftId: 'p-sun-a',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-13T09:00:00-03:00',
        outISO: '2026-12-13T11:15:00-03:00',
        snapshot: pepitaRules,
      }),
      ...makeShiftPunches({
        shiftId: 'p-sun-b',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-13T17:00:00-03:00',
        outISO: '2026-12-13T19:15:00-03:00',
        snapshot: pepitaRules,
      }),
    ];

    const result = calculatePayroll({
      employees: [employee],
      punches,
      holidays: [],
      fromDate: '2026-12-07',
      toDate: '2026-12-13',
    });

    const summary = result.employeeSummaries[0];
    expect(summary.normalHours).toBe(16);
    expect(summary.overtimeHours).toBe(1);
    expect(summary.sundayHolidayHours).toBe(5);
    expect(summary.basePay).toBe(16 * 4000);
    expect(summary.overtimePay).toBe(6000);
    expect(summary.sundayHolidayPay).toBe(5 * 7000);
    expect(summary.totalPay).toBe(16 * 4000 + 6000 + 35000);
  });

  it('Respeta payrollSnapshot ante cambio de tarifa a mitad de mes sin alterar históricos', () => {
    const oldRules: PayrollRules = {
      payPeriod: PAY_PERIODS.MENSUAL,
      baseMode: BASE_MODES.POR_HORA,
      baseAmount: 3000,
      overtimeTrigger: OVERTIME_TRIGGERS.TOPE_DIARIO,
      overtimeLimitHours: 8,
      overtimeRate: 4500,
      sundayHolidayRate: 5000,
      overtimeRounding: OVERTIME_ROUNDING.EXACTO,
    };

    const newRules: PayrollRules = {
      ...oldRules,
      baseAmount: 4000,
      overtimeRate: 6000,
      sundayHolidayRate: 7000,
    };

    const employee = makeEmployee('emp-inf', 'Lucía Fernández', '38444555', newRules);

    const punches: Punch[] = [
      ...makeShiftPunches({
        shiftId: 'inf-1',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-10T08:00:00-03:00',
        outISO: '2026-12-10T17:00:00-03:00',
        snapshot: oldRules,
      }),
      ...makeShiftPunches({
        shiftId: 'inf-2',
        employeeId: employee.id,
        employeeName: employee.fullName,
        inISO: '2026-12-18T08:00:00-03:00',
        outISO: '2026-12-18T17:00:00-03:00',
        snapshot: newRules,
      }),
    ];

    const result = calculatePayroll({
      employees: [employee],
      punches,
      holidays: [],
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    const summary = result.employeeSummaries[0];
    expect(summary.basePay).toBe(8 * 3000 + 8 * 4000);
    expect(summary.overtimePay).toBe(4500 + 6000);
    expect(summary.totalPay).toBe(66500);
  });

  it('Totaliza unificado por empleado multi-sucursal (50h en 2 sucursales) y prorratea costo por sucursal con desglose por empleado', () => {
    const rules: PayrollRules = {
      payPeriod: PAY_PERIODS.SEMANAL,
      baseMode: BASE_MODES.POR_HORA,
      baseAmount: 1000,
      overtimeTrigger: OVERTIME_TRIGGERS.TOPE_SEMANAL,
      overtimeLimitHours: 48,
      overtimeRate: 2000,
      sundayHolidayRate: 2000,
      overtimeRounding: OVERTIME_ROUNDING.EXACTO,
    };

    const emp = makeEmployee('emp-multi', 'Diego Torres', '33111222', rules);

    // 30 hs en Sucursal A (3 días x 10h) + 20 hs en Sucursal B (2 días x 10h) = 50 hs unificadas
    // Liquidación unificada: 48h x $1000 ($48.000) + 2h x $2000 ($4.000) = $52.000
    // Prorrateo: Sucursal A = 60% ($31.200), Sucursal B = 40% ($20.800)
    const punches: Punch[] = [
      ...makeShiftPunches({
        shiftId: 'm-1',
        employeeId: emp.id,
        employeeName: emp.fullName,
        branchId: 'br-a',
        branchName: 'Sucursal A',
        inISO: '2026-12-07T08:00:00-03:00',
        outISO: '2026-12-07T18:00:00-03:00',
        snapshot: rules,
      }),
      ...makeShiftPunches({
        shiftId: 'm-2',
        employeeId: emp.id,
        employeeName: emp.fullName,
        branchId: 'br-a',
        branchName: 'Sucursal A',
        inISO: '2026-12-08T08:00:00-03:00',
        outISO: '2026-12-08T18:00:00-03:00',
        snapshot: rules,
      }),
      ...makeShiftPunches({
        shiftId: 'm-3',
        employeeId: emp.id,
        employeeName: emp.fullName,
        branchId: 'br-a',
        branchName: 'Sucursal A',
        inISO: '2026-12-09T08:00:00-03:00',
        outISO: '2026-12-09T18:00:00-03:00',
        snapshot: rules,
      }),
      ...makeShiftPunches({
        shiftId: 'm-4',
        employeeId: emp.id,
        employeeName: emp.fullName,
        branchId: 'br-b',
        branchName: 'Sucursal B',
        inISO: '2026-12-10T08:00:00-03:00',
        outISO: '2026-12-10T18:00:00-03:00',
        snapshot: rules,
      }),
      ...makeShiftPunches({
        shiftId: 'm-5',
        employeeId: emp.id,
        employeeName: emp.fullName,
        branchId: 'br-b',
        branchName: 'Sucursal B',
        inISO: '2026-12-11T08:00:00-03:00',
        outISO: '2026-12-11T18:00:00-03:00',
        snapshot: rules,
      }),
    ];

    const result = calculatePayroll({
      employees: [emp],
      punches,
      holidays: [],
      fromDate: '2026-12-07',
      toDate: '2026-12-13',
    });

    expect(result.employeeSummaries[0].normalHours).toBe(48);
    expect(result.employeeSummaries[0].overtimeHours).toBe(2);
    expect(result.employeeSummaries[0].totalPay).toBe(52000);

    const brA = result.branchCosts.find((b) => b.branchId === 'br-a')!;
    const brB = result.branchCosts.find((b) => b.branchId === 'br-b')!;
    expect(brA.totalHours).toBe(30);
    expect(brA.estimatedCost).toBe(31200);
    expect(brB.totalHours).toBe(20);
    expect(brB.estimatedCost).toBe(20800);

    const bdA = result.branchEmployeeBreakdown.find((r) => r.branchId === 'br-a')!;
    const bdB = result.branchEmployeeBreakdown.find((r) => r.branchId === 'br-b')!;
    expect(bdA.hours).toBe(30);
    expect(bdA.sharePercent).toBe(60);
    expect(bdA.proratedCost).toBe(31200);
    expect(bdB.hours).toBe(20);
    expect(bdB.sharePercent).toBe(40);
    expect(bdB.proratedCost).toBe(20800);
  });

  it('SUELDO_FIJO paga $0 si el empleado no tiene fichajes en el rango y conserva liquidación de empleados eliminados físicamente', () => {
    const fixedRules: PayrollRules = {
      payPeriod: PAY_PERIODS.MENSUAL,
      baseMode: BASE_MODES.SUELDO_FIJO,
      baseAmount: 500000,
      overtimeTrigger: OVERTIME_TRIGGERS.NINGUNO,
      overtimeLimitHours: 0,
      overtimeRate: 0,
      sundayHolidayRate: 0,
      overtimeRounding: OVERTIME_ROUNDING.EXACTO,
    };

    const empWithoutPunches = makeEmployee(
      'emp-ausente',
      'Ausente Sin Fichajes',
      '20111222',
      fixedRules
    );

    // Empleado eliminado físicamente (NO está en el array `employees`), pero sus fichajes persisten
    const deletedEmpPunches = makeShiftPunches({
      shiftId: 'del-1',
      employeeId: 'emp-borrado',
      employeeName: 'Ex Empleado Histórico',
      branchId: 'br-borrada',
      branchName: 'Sucursal Histórica',
      inISO: '2026-12-10T08:00:00-03:00',
      outISO: '2026-12-10T16:00:00-03:00',
      snapshot: { ...fixedRules, baseMode: BASE_MODES.POR_HORA, baseAmount: 3500 },
    });

    const result = calculatePayroll({
      employees: [empWithoutPunches],
      punches: deletedEmpPunches,
      holidays: [],
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });

    const absent = result.employeeSummaries.find((s) => s.employeeId === 'emp-ausente')!;
    expect(absent.basePay).toBe(0);
    expect(absent.totalPay).toBe(0);

    const historical = result.employeeSummaries.find(
      (s) => s.employeeId === 'emp-borrado'
    )!;
    expect(historical.employeeName).toBe('Ex Empleado Histórico');
    expect(historical.isDeletedEmployee).toBe(true);
    expect(historical.normalHours).toBe(8);
    expect(historical.totalPay).toBe(28000);
  });

  it('TOPE_SEMANAL evalúa estrictamente fichajes dentro de Desde/Hasta y cuenta solo alertas disparadoras (ignora EARLY_IN/LATE_OUT)', () => {
    const rules: PayrollRules = {
      payPeriod: PAY_PERIODS.SEMANAL,
      baseMode: BASE_MODES.POR_HORA,
      baseAmount: 2000,
      overtimeTrigger: OVERTIME_TRIGGERS.TOPE_SEMANAL,
      overtimeLimitHours: 16,
      overtimeRate: 4000,
      sundayHolidayRate: 4000,
      overtimeRounding: OVERTIME_ROUNDING.EXACTO,
    };
    const emp = makeEmployee('emp-rango', 'Sofía Paz', '39111222', rules);

    const punches: Punch[] = [
      // Lunes 2026-12-07 (FUERA del rango 08..10) -> NO debe contar para TOPE_SEMANAL
      ...makeShiftPunches({
        shiftId: 'out-of-range',
        employeeId: emp.id,
        employeeName: emp.fullName,
        inISO: '2026-12-07T08:00:00-03:00',
        outISO: '2026-12-07T18:00:00-03:00',
        snapshot: rules,
      }),
      // Martes 2026-12-08 con EARLY_IN (solo informativo -> 0 alertas pendientes)
      ...makeShiftPunches({
        shiftId: 'in-range-1',
        employeeId: emp.id,
        employeeName: emp.fullName,
        inISO: '2026-12-08T08:00:00-03:00',
        outISO: '2026-12-08T16:00:00-03:00',
        snapshot: rules,
        inFlags: [PUNCH_FLAGS.EARLY_IN],
        alertResolved: false,
      }),
      // Miércoles 2026-12-09 con LATE_IN (sí dispara alerta -> 1 alerta pendiente)
      ...makeShiftPunches({
        shiftId: 'in-range-2',
        employeeId: emp.id,
        employeeName: emp.fullName,
        inISO: '2026-12-09T08:00:00-03:00',
        outISO: '2026-12-09T16:00:00-03:00',
        snapshot: rules,
        inFlags: [PUNCH_FLAGS.LATE_IN],
        alertResolved: false,
      }),
    ];

    const result = calculatePayroll({
      employees: [emp],
      punches,
      holidays: [],
      fromDate: '2026-12-08',
      toDate: '2026-12-10',
    });

    const summary = result.employeeSummaries[0];
    expect(summary.normalHours).toBe(16);
    expect(summary.overtimeHours).toBe(0);
    expect(summary.pendingAlertsCount).toBe(1);
  });

  it('Clasifica Domingos/Feriados según el día operativo de la Entrada (corte 03:00 AM)', () => {
    const rules: PayrollRules = {
      payPeriod: PAY_PERIODS.MENSUAL,
      baseMode: BASE_MODES.POR_HORA,
      baseAmount: 2000,
      overtimeTrigger: OVERTIME_TRIGGERS.NINGUNO,
      overtimeLimitHours: 0,
      overtimeRate: 0,
      sundayHolidayRate: 5000,
      overtimeRounding: OVERTIME_ROUNDING.EXACTO,
    };
    const emp = makeEmployee('emp-nocturno', 'Martín Vega', '34555666', rules);

    // Sábado 23:00 a Domingo 02:00 -> día operativo de Entrada es Sábado -> horas normales
    // Domingo 22:00 a Lunes 02:00 -> día operativo de Entrada es Domingo -> bolsa Dom/Fer
    const punches: Punch[] = [
      ...makeShiftPunches({
        shiftId: 'sat-night',
        employeeId: emp.id,
        employeeName: emp.fullName,
        inISO: '2026-12-12T23:00:00-03:00',
        outISO: '2026-12-13T02:00:00-03:00',
        snapshot: rules,
      }),
      ...makeShiftPunches({
        shiftId: 'sun-night',
        employeeId: emp.id,
        employeeName: emp.fullName,
        inISO: '2026-12-13T22:00:00-03:00',
        outISO: '2026-12-14T02:00:00-03:00',
        snapshot: rules,
      }),
    ];

    const result = calculatePayroll({
      employees: [emp],
      punches,
      holidays: [],
      fromDate: '2026-12-12',
      toDate: '2026-12-14',
    });

    const summary = result.employeeSummaries[0];
    expect(summary.normalHours).toBe(3);
    expect(summary.sundayHolidayHours).toBe(4);
    expect(summary.basePay).toBe(6000);
    expect(summary.sundayHolidayPay).toBe(20000);
  });

  it('MATCH facial no cuenta como alerta pero sí se informa en Eventos Empleado para Excel', () => {
    const rules: PayrollRules = {
      payPeriod: PAY_PERIODS.MENSUAL,
      baseMode: BASE_MODES.POR_HORA,
      baseAmount: 3000,
      overtimeTrigger: OVERTIME_TRIGGERS.NINGUNO,
      overtimeLimitHours: 0,
      overtimeRate: 0,
      sundayHolidayRate: 5000,
      overtimeRounding: OVERTIME_ROUNDING.EXACTO,
    };
    const emp = makeEmployee('emp-match', 'Lucas Gómez', '35111222', rules);
    const punches = makeShiftPunches({
      shiftId: 'shift-match',
      employeeId: emp.id,
      employeeName: emp.fullName,
      inISO: '2026-12-14T08:00:00-03:00',
      outISO: '2026-12-14T16:00:00-03:00',
      snapshot: rules,
      inFlags: [],
      alertResolved: false,
    });

    const result = calculatePayroll({
      employees: [emp],
      punches,
      holidays: [],
      fromDate: '2026-12-14',
      toDate: '2026-12-14',
    });

    expect(result.employeeSummaries[0].pendingAlertsCount).toBe(0);
    expect(result.dailyDetails[0].employeeEvents).toContain('Entrada: Rostro verificado MATCH');
    expect(result.dailyDetails[0].employeeEvents).toContain('Salida: Rostro verificado MATCH');
  });
});
