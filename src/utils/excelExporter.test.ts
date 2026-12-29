import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { calculatePayroll } from '../domain/payrollEngine';
import {
  BASE_MODES,
  FACE_MATCH_STATUS,
  OVERTIME_ROUNDING,
  OVERTIME_TRIGGERS,
  PAY_PERIODS,
  PUNCH_TYPES,
} from '../domain/constants';
import type { Employee, PayrollRules, Punch } from '../domain/models';
import { buildPayrollWorkbook } from './excelExporter';

function cellText(val: ExcelJS.CellValue): string {
  if (val && typeof val === 'object' && 'richText' in val && Array.isArray(val.richText)) {
    return val.richText.map((r) => r.text).join('');
  }
  return String(val ?? '');
}

describe('excelExporter — Formato corporativo LABORO', () => {
  it('genera las 3 solapas con 3 filas congeladas, logo incrustado, encabezados exactos y fechas filtradas', async () => {
    const rules: PayrollRules = {
      payPeriod: PAY_PERIODS.MENSUAL,
      baseMode: BASE_MODES.POR_HORA,
      baseAmount: 4000,
      overtimeTrigger: OVERTIME_TRIGGERS.TOPE_DIARIO,
      overtimeLimitHours: 8,
      overtimeRate: 6000,
      sundayHolidayRate: 5000,
      overtimeRounding: OVERTIME_ROUNDING.EXACTO,
    };

    const employees: Employee[] = [
      {
        id: 'emp-1',
        companyId: 'comp-1',
        fullName: 'juan perez',
        dni: '31111111',
        defaultBranchId: 'br-1',
        pinHash: 'a'.repeat(64),
        photoUrl: null,
        faceDescriptor: null,
        active: true,
        payrollRules: rules,
        weeklySchedule: null,
      },
      {
        id: 'emp-2',
        companyId: 'comp-1',
        fullName: 'chuchilo diaz',
        dni: '45111111',
        defaultBranchId: 'br-1',
        pinHash: 'b'.repeat(64),
        photoUrl: null,
        faceDescriptor: null,
        active: true,
        payrollRules: rules,
        weeklySchedule: null,
      },
    ];

    const punches: Punch[] = [
      {
        id: 's1-in',
        clientPunchId: 's1-in',
        companyId: 'comp-1',
        branchId: 'br-1',
        branchName: 'virrey vertiz',
        employeeId: 'emp-1',
        employeeName: 'juan perez',
        shiftId: 's1',
        type: PUNCH_TYPES.IN,
        deviceTimestamp: '2026-12-17T08:00:00-03:00',
        serverTimestamp: '2026-12-17T08:00:00-03:00',
        effectiveTimestamp: '2026-12-17T08:00:00-03:00',
        offlineSync: false,
        photoUrl: null,
        photoPending: false,
        faceMatchStatus: FACE_MATCH_STATUS.MATCH,
        faceMatchDistance: 0.368,
        flags: [],
        alertResolved: true,
        payrollSnapshot: rules,
        auditLog: [],
      },
      {
        id: 's1-out',
        clientPunchId: 's1-out',
        companyId: 'comp-1',
        branchId: 'br-1',
        branchName: 'virrey vertiz',
        employeeId: 'emp-1',
        employeeName: 'juan perez',
        shiftId: 's1',
        type: PUNCH_TYPES.OUT,
        deviceTimestamp: '2026-12-17T16:00:00-03:00',
        serverTimestamp: '2026-12-17T16:00:00-03:00',
        effectiveTimestamp: '2026-12-17T16:00:00-03:00',
        offlineSync: false,
        photoUrl: null,
        photoPending: false,
        faceMatchStatus: FACE_MATCH_STATUS.MATCH,
        faceMatchDistance: 0.412,
        flags: [],
        alertResolved: true,
        payrollSnapshot: rules,
        auditLog: [],
      },
      {
        id: 's2-in',
        clientPunchId: 's2-in',
        companyId: 'comp-1',
        branchId: 'br-1',
        branchName: 'virrey vertiz',
        employeeId: 'emp-2',
        employeeName: 'chuchilo diaz',
        shiftId: 's2',
        type: PUNCH_TYPES.IN,
        deviceTimestamp: '2026-12-22T09:00:00-03:00',
        serverTimestamp: '2026-12-22T09:00:00-03:00',
        effectiveTimestamp: '2026-12-22T09:00:00-03:00',
        offlineSync: false,
        photoUrl: null,
        photoPending: false,
        faceMatchStatus: FACE_MATCH_STATUS.MATCH,
        faceMatchDistance: 0.31,
        flags: [],
        alertResolved: true,
        payrollSnapshot: rules,
        auditLog: [],
      },
      {
        id: 's2-out',
        clientPunchId: 's2-out',
        companyId: 'comp-1',
        branchId: 'br-1',
        branchName: 'virrey vertiz',
        employeeId: 'emp-2',
        employeeName: 'chuchilo diaz',
        shiftId: 's2',
        type: PUNCH_TYPES.OUT,
        deviceTimestamp: '2026-12-22T13:00:00-03:00',
        serverTimestamp: '2026-12-22T13:00:00-03:00',
        effectiveTimestamp: '2026-12-22T13:00:00-03:00',
        offlineSync: false,
        photoUrl: null,
        photoPending: false,
        faceMatchStatus: FACE_MATCH_STATUS.MATCH,
        faceMatchDistance: 0.295,
        flags: [],
        alertResolved: true,
        payrollSnapshot: rules,
        auditLog: [],
      },
    ];

    const payrollResult = calculatePayroll({
      employees,
      punches,
      holidays: [],
      fromDate: '2026-12-17',
      toDate: '2026-12-26',
    });

    const logoPath = path.resolve(process.cwd(), 'public/icons/laboro-logo.png');
    const logoBase64 = `data:image/png;base64,${fs.readFileSync(logoPath).toString('base64')}`;

    const wb = await buildPayrollWorkbook({
      payrollResult,
      companyName: 'prueba',
      fromDate: '2026-12-17',
      toDate: '2026-12-26',
      logoBase64,
    });

    // Serializar y re-parsear el buffer .xlsx real para asegurar integridad del archivo
    const buf = await wb.xlsx.writeBuffer();
    const reloaded = new ExcelJS.Workbook();
    await reloaded.xlsx.load(buf as ArrayBuffer);

    expect(reloaded.worksheets.map((w) => w.name)).toEqual([
      'Resumen Liquidacion',
      'Detalle Diario',
      'Costo por Sucursal',
    ]);

    // 1. Verificar 3 filas congeladas y logo incrustado en las 3 hojas
    for (const ws of reloaded.worksheets) {
      expect(ws.views[0]?.state).toBe('frozen');
      expect((ws.views[0] as { ySplit?: number })?.ySplit).toBe(3);
      expect(ws.getImages().length).toBe(1);
    }

    // 2. Verificar Solapa 1: Resumen Liquidacion
    const s1 = reloaded.getWorksheet('Resumen Liquidacion')!;
    expect(s1.getCell('D1').value).toBe('RESUMEN DE LIQUIDACIÓN EMPLEADOS');
    expect(cellText(s1.getCell('J1').value)).toBe('DESDE: 17/12/2026');
    expect(cellText(s1.getCell('J2').value)).toBe('HASTA: 26/12/2026');
    expect(s1.getCell('A3').value).toBe('Empleado');
    expect(s1.getCell('K3').value).toBe('TOTAL A PAGAR $');
    expect(s1.autoFilter).toBeTruthy();

    // 3. Verificar Solapa 2: Detalle Diario
    const s2 = reloaded.getWorksheet('Detalle Diario')!;
    expect(s2.getCell('D1').value).toBe('DETALLE DIARIO DE EMPLEADOS');
    expect(cellText(s2.getCell('I1').value)).toBe('DESDE: 17/12/2026');
    expect(cellText(s2.getCell('I2').value)).toBe('HASTA: 26/12/2026');
    expect(s2.getCell('I3').value).toBe('Eventos Empleado');
    expect(cellText(s2.getCell('I4').value)).toContain('Rostro verificado MATCH');
    expect(s2.autoFilter).toBeTruthy();

    // 4. Verificar Solapa 3: Costo por Sucursal
    const s3 = reloaded.getWorksheet('Costo por Sucursal')!;
    expect(s3.getCell('C1').value).toBe('COSTO POR SUCURSAL');
    expect(cellText(s3.getCell('A3').value)).toBe('DESDE: 17/12/2026');
    expect(cellText(s3.getCell('E3').value)).toBe('HASTA: 26/12/2026');
    expect(s3.getCell('A5').value).toBe('RESUMEN DE COSTO POR SUCURSAL');
    expect(s3.getCell('A6').value).toBe('ID. Sucursal');
    expect(s3.getCell('B6').value).toBe('Cantidad de Empleados');
    expect(s3.getCell('C6').value).toBe('Fichajes realizados');
    expect(s3.getCell('D6').value).toBe('Horas Totales');
    expect(s3.getCell('E6').value).toBe('% Participacion');
    expect(s3.getCell('F6').value).toBe('Costo de personal $');
    expect(s3.getCell('A7').value).toBe('virrey vertiz');
    expect(s3.getCell('B7').value).toBe(2);
    expect(s3.getCell('C7').value).toBe(4);
    expect(s3.getCell('D7').value).toBe(12);
    expect(s3.getCell('E7').value).toBe(1);
    expect(s3.getCell('F7').value).toBe(48000);
  });
});
