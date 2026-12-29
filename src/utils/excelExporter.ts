import ExcelJS from 'exceljs';
import {
  BASE_MODE_LABELS,
  PAY_PERIOD_LABELS,
  PUNCH_FLAG_LABELS,
} from '../domain/constants';
import { getAlertFlagsOnly, type PayrollResult } from '../domain/payrollEngine';
import { formatDateKeyDisplay } from './timezone';

export interface ExportPayrollParams {
  payrollResult: PayrollResult;
  companyName?: string;
  fromDate: string;
  toDate: string;
  /** Opcional: logo PNG en base64 (sin o con prefijo data:image/png;base64,). En navegador se carga automáticamente desde /icons/laboro-logo.png. */
  logoBase64?: string | null;
}

const FONT_NAME = 'Calibri';
const BLACK = 'FF000000';
const DATE_ACCENT = 'FF1F497D';

const MEDIUM_BLACK: ExcelJS.Border = {
  style: 'medium',
  color: { argb: BLACK },
};

const THIN_GRAY: ExcelJS.Border = {
  style: 'thin',
  color: { argb: 'FFD1D5DB' },
};

const HEADER_FILL: ExcelJS.Fill = {
  type: 'pattern',
  pattern: 'solid',
  fgColor: { argb: 'FFF1F5F9' },
};

function getWorkbookConstructor(): typeof ExcelJS.Workbook {
  const mod = ExcelJS as unknown as {
    Workbook?: typeof ExcelJS.Workbook;
    default?: { Workbook?: typeof ExcelJS.Workbook };
  };
  const Ctor = mod.Workbook ?? mod.default?.Workbook;
  if (!Ctor) {
    throw new Error('No se pudo inicializar el motor de exportación ExcelJS.');
  }
  return Ctor;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function fetchDefaultLogoBase64(): Promise<string | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return null;
  }
  try {
    const resp = await fetch('/icons/laboro-logo.png');
    if (!resp.ok) return null;
    const buf = await resp.arrayBuffer();
    return `data:image/png;base64,${arrayBufferToBase64(buf)}`;
  } catch {
    return null;
  }
}

function makeDateRichText(label: 'DESDE' | 'HASTA', dateKey: string): ExcelJS.CellRichTextValue {
  const formatted = formatDateKeyDisplay(dateKey) || dateKey;
  return {
    richText: [
      {
        text: `${label}: `,
        font: { name: FONT_NAME, size: 12, bold: true, color: { argb: BLACK } },
      },
      {
        text: formatted,
        font: { name: FONT_NAME, size: 12, bold: true, color: { argb: DATE_ACCENT } },
      },
    ],
  };
}

/**
 * Aplica borde exterior `medium` en negro alrededor del recuadro de encabezado (filas 1 y 2, columnas 1..lastCol).
 */
function applyHeaderFrameBorder(ws: ExcelJS.Worksheet, lastCol: number): void {
  for (let row = 1; row <= 2; row++) {
    for (let col = 1; col <= lastCol; col++) {
      const cell = ws.getCell(row, col);
      cell.border = {
        top: row === 1 ? MEDIUM_BLACK : undefined,
        bottom: row === 2 ? MEDIUM_BLACK : undefined,
        left: col === 1 ? MEDIUM_BLACK : undefined,
        right: col === lastCol ? MEDIUM_BLACK : undefined,
      };
    }
  }
}

function styleTableHeaderRow(ws: ExcelJS.Worksheet, rowIndex: number, colCount: number): void {
  const row = ws.getRow(rowIndex);
  row.height = 32;
  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.font = { name: FONT_NAME, size: 12, bold: true, color: { argb: BLACK } };
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.fill = HEADER_FILL;
    cell.border = {
      top: MEDIUM_BLACK,
      bottom: MEDIUM_BLACK,
      left: MEDIUM_BLACK,
      right: MEDIUM_BLACK,
    };
  }
}

function styleDataRow(
  row: ExcelJS.Row,
  colCount: number,
  options?: { centerCols?: number[]; rightCols?: number[]; wrapCols?: number[] }
): void {
  row.height = 19;
  const centerSet = new Set(options?.centerCols ?? []);
  const rightSet = new Set(options?.rightCols ?? []);
  const wrapSet = new Set(options?.wrapCols ?? []);

  for (let col = 1; col <= colCount; col++) {
    const cell = row.getCell(col);
    cell.font = { name: FONT_NAME, size: 11, color: { argb: BLACK } };
    cell.alignment = {
      horizontal: centerSet.has(col)
        ? 'center'
        : rightSet.has(col)
          ? 'right'
          : 'left',
      vertical: 'middle',
      wrapText: wrapSet.has(col),
    };
    cell.border = {
      top: THIN_GRAY,
      bottom: THIN_GRAY,
      left: THIN_GRAY,
      right: THIN_GRAY,
    };
  }
}

/**
 * Construye el libro ExcelJS con el formato corporativo LABORO:
 * - 3 solapas: `Resumen Liquidacion`, `Detalle Diario`, `Costo por Sucursal`
 * - 3 primeras filas congeladas en todas las solapas (logo + encabezado inamovible)
 * - Fechas filtradas DESDE / HASTA en formato DD/MM/YYYY
 * - Logo LABORO incrustado en el encabezado superior izquierdo de cada hoja
 */
export async function buildPayrollWorkbook({
  payrollResult,
  fromDate,
  toDate,
  logoBase64,
}: ExportPayrollParams): Promise<ExcelJS.Workbook> {
  const WorkbookCtor = getWorkbookConstructor();
  const wb = new WorkbookCtor();
  wb.creator = 'LABORO — Control de Presentismo';
  wb.created = new Date();

  const resolvedLogo =
    logoBase64 !== undefined ? logoBase64 : await fetchDefaultLogoBase64();
  const logoImageId =
    resolvedLogo && resolvedLogo.length > 0
      ? wb.addImage({
          base64: resolvedLogo,
          extension: 'png',
        })
      : null;

  // =========================================================================
  // SOLAPA 1: Resumen Liquidacion (A..L, 3 filas congeladas, AutoFilter A3:L)
  // =========================================================================
  const wsSummary = wb.addWorksheet('Resumen Liquidacion', {
    views: [{ state: 'frozen', ySplit: 3, topLeftCell: 'A4', activeCell: 'A4' }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });

  wsSummary.columns = [
    { width: 22 }, // A: Empleado
    { width: 13 }, // B: DNI
    { width: 13 }, // C: Modalidad
    { width: 12 }, // D: Período
    { width: 13 }, // E: Hs Normales
    { width: 12 }, // F: Hs Extras
    { width: 13 }, // G: Hs Dom/Fer
    { width: 13 }, // H: Base $
    { width: 13 }, // I: Extras $
    { width: 13 }, // J: Dom/Fer $
    { width: 16 }, // K: TOTAL A PAGAR $
    { width: 14 }, // L: Alertas Pendientes
  ];

  wsSummary.getRow(1).height = 24;
  wsSummary.getRow(2).height = 24;
  applyHeaderFrameBorder(wsSummary, 12);

  wsSummary.mergeCells('D1:I2');
  const sumTitleCell = wsSummary.getCell('D1');
  sumTitleCell.value = 'RESUMEN DE LIQUIDACIÓN EMPLEADOS';
  sumTitleCell.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: BLACK } };
  sumTitleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  wsSummary.mergeCells('J1:L1');
  const sumFromCell = wsSummary.getCell('J1');
  sumFromCell.value = makeDateRichText('DESDE', fromDate);
  sumFromCell.alignment = { horizontal: 'left', vertical: 'middle' };

  wsSummary.mergeCells('J2:L2');
  const sumToCell = wsSummary.getCell('J2');
  sumToCell.value = makeDateRichText('HASTA', toDate);
  sumToCell.alignment = { horizontal: 'left', vertical: 'middle' };

  if (logoImageId !== null) {
    wsSummary.addImage(logoImageId, {
      tl: { col: 0.15, row: 0.12 },
      ext: { width: 204, height: 54 },
      editAs: 'oneCell',
    });
  }

  wsSummary.getRow(3).values = [
    'Empleado',
    'DNI',
    'Modalidad',
    'Período',
    'Hs Normales',
    'Hs Extras',
    'Hs Dom/Fer',
    'Base $',
    'Extras $',
    'Dom/Fer $',
    'TOTAL A PAGAR $',
    'Alertas Pendientes',
  ];
  styleTableHeaderRow(wsSummary, 3, 12);

  payrollResult.employeeSummaries.forEach((emp, idx) => {
    const row = wsSummary.getRow(4 + idx);
    row.values = [
      emp.employeeName,
      emp.dni || '',
      BASE_MODE_LABELS[emp.baseMode] || emp.baseMode,
      PAY_PERIOD_LABELS[emp.payPeriod] || emp.payPeriod,
      emp.normalHours,
      emp.overtimeHours,
      emp.sundayHolidayHours,
      emp.basePay,
      emp.overtimePay,
      emp.sundayHolidayPay,
      emp.totalPay,
      emp.pendingAlertsCount,
    ];
    styleDataRow(row, 12, {
      centerCols: [2, 3, 4, 12],
      rightCols: [5, 6, 7, 8, 9, 10, 11],
    });
    row.getCell(5).numFmt = '0.00';
    row.getCell(6).numFmt = '0.00';
    row.getCell(7).numFmt = '0.00';
    row.getCell(8).numFmt = '$#,##0.00';
    row.getCell(9).numFmt = '$#,##0.00';
    row.getCell(10).numFmt = '$#,##0.00';
    row.getCell(11).numFmt = '$#,##0.00';
    row.getCell(11).font = { name: FONT_NAME, size: 11, bold: true, color: { argb: BLACK } };
    row.getCell(12).numFmt = '0';
  });

  const summaryLastRow = Math.max(4, 3 + payrollResult.employeeSummaries.length);
  wsSummary.autoFilter = `A3:L${summaryLastRow}`;

  // =========================================================================
  // SOLAPA 2: Detalle Diario (A..K, 3 filas congeladas, AutoFilter A3:K)
  // =========================================================================
  const wsDaily = wb.addWorksheet('Detalle Diario', {
    views: [{ state: 'frozen', ySplit: 3, topLeftCell: 'A4', activeCell: 'A4' }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });

  wsDaily.columns = [
    { width: 13 }, // A: Fecha
    { width: 12 }, // B: Día
    { width: 22 }, // C: Empleado
    { width: 20 }, // D: Sucursal
    { width: 10 }, // E: Entrada
    { width: 10 }, // F: Salida
    { width: 11 }, // G: Hs Reales
    { width: 10 }, // H: Dom/Fer
    { width: 42 }, // I: Eventos Empleado
    { width: 32 }, // J: Alertas
    { width: 34 }, // K: Nota Admin
  ];

  wsDaily.getRow(1).height = 24;
  wsDaily.getRow(2).height = 24;
  applyHeaderFrameBorder(wsDaily, 11);

  wsDaily.mergeCells('D1:H2');
  const dailyTitleCell = wsDaily.getCell('D1');
  dailyTitleCell.value = 'DETALLE DIARIO DE EMPLEADOS';
  dailyTitleCell.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: BLACK } };
  dailyTitleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  wsDaily.mergeCells('I1:K1');
  const dailyFromCell = wsDaily.getCell('I1');
  dailyFromCell.value = makeDateRichText('DESDE', fromDate);
  dailyFromCell.alignment = { horizontal: 'left', vertical: 'middle' };

  wsDaily.mergeCells('I2:K2');
  const dailyToCell = wsDaily.getCell('I2');
  dailyToCell.value = makeDateRichText('HASTA', toDate);
  dailyToCell.alignment = { horizontal: 'left', vertical: 'middle' };

  if (logoImageId !== null) {
    wsDaily.addImage(logoImageId, {
      tl: { col: 0.12, row: 0.12 },
      ext: { width: 204, height: 54 },
      editAs: 'oneCell',
    });
  }

  wsDaily.getRow(3).values = [
    'Fecha',
    'Día',
    'Empleado',
    'Sucursal',
    'Entrada',
    'Salida',
    'Hs Reales',
    'Dom/Fer',
    'Eventos Empleado',
    'Alertas',
    'Nota Admin',
  ];
  styleTableHeaderRow(wsDaily, 3, 11);

  payrollResult.dailyDetails.forEach((d, idx) => {
    const row = wsDaily.getRow(4 + idx);
    const alertsText = getAlertFlagsOnly(d.flags)
      .map((f) => PUNCH_FLAG_LABELS[f] || f)
      .join(', ');

    row.values = [
      d.dateDisplay,
      d.weekdayName,
      d.employeeName,
      d.outBranchName ? `${d.branchName} → ${d.outBranchName}` : d.branchName,
      d.inTime,
      d.outTime,
      d.realHours,
      d.isSundayOrHoliday ? 'Sí' : 'No',
      d.employeeEvents || '',
      alertsText,
      d.adminNote || '',
    ];
    styleDataRow(row, 11, {
      centerCols: [1, 2, 5, 6, 8],
      rightCols: [7],
      wrapCols: [9, 10, 11],
    });
    row.getCell(7).numFmt = '0.00';

    // Ajustar altura si eventos/alertas/notas son largos
    const maxLen = Math.max(
      (d.employeeEvents || '').length,
      alertsText.length,
      (d.adminNote || '').length
    );
    if (maxLen > 45) {
      row.height = Math.min(72, 18 + Math.ceil(maxLen / 42) * 13);
    }
  });

  const dailyLastRow = Math.max(4, 3 + payrollResult.dailyDetails.length);
  wsDaily.autoFilter = `A3:K${dailyLastRow}`;

  // =========================================================================
  // SOLAPA 3: Costo por Sucursal (A..F, 3 filas congeladas)
  // =========================================================================
  const wsBranches = wb.addWorksheet('Costo por Sucursal', {
    views: [{ state: 'frozen', ySplit: 3, topLeftCell: 'A4', activeCell: 'A4' }],
    pageSetup: {
      paperSize: 9,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
    },
  });

  wsBranches.columns = [
    { width: 22 }, // A: ID. Sucursal
    { width: 19 }, // B: Cantidad de Empleados
    { width: 17 }, // C: Fichajes realizados
    { width: 15 }, // D: Horas Totales
    { width: 16 }, // E: % Participacion
    { width: 19 }, // F: Costo de personal $
  ];

  wsBranches.getRow(1).height = 24;
  wsBranches.getRow(2).height = 24;
  wsBranches.getRow(3).height = 22;
  wsBranches.getRow(4).height = 12;
  applyHeaderFrameBorder(wsBranches, 6);

  wsBranches.mergeCells('C1:F2');
  const branchTitleCell = wsBranches.getCell('C1');
  branchTitleCell.value = 'COSTO POR SUCURSAL';
  branchTitleCell.font = { name: FONT_NAME, size: 16, bold: true, color: { argb: BLACK } };
  branchTitleCell.alignment = { horizontal: 'center', vertical: 'middle' };

  if (logoImageId !== null) {
    wsBranches.addImage(logoImageId, {
      tl: { col: 0.1, row: 0.12 },
      ext: { width: 196, height: 52 },
      editAs: 'oneCell',
    });
  }

  // Fila 3 (congelada): fechas filtradas DESDE y HASTA
  wsBranches.mergeCells('A3:D3');
  const branchFromCell = wsBranches.getCell('A3');
  branchFromCell.value = makeDateRichText('DESDE', fromDate);
  branchFromCell.alignment = { horizontal: 'left', vertical: 'middle' };

  wsBranches.mergeCells('E3:F3');
  const branchToCell = wsBranches.getCell('E3');
  branchToCell.value = makeDateRichText('HASTA', toDate);
  branchToCell.alignment = { horizontal: 'left', vertical: 'middle' };

  for (let col = 1; col <= 6; col++) {
    wsBranches.getCell(3, col).border = {
      top: MEDIUM_BLACK,
      bottom: MEDIUM_BLACK,
      left: col === 1 ? MEDIUM_BLACK : undefined,
      right: col === 6 ? MEDIUM_BLACK : undefined,
    };
  }

  // Fila 5: Título de tabla
  wsBranches.getRow(5).height = 24;
  wsBranches.mergeCells('A5:F5');
  const branchSectionTitle = wsBranches.getCell('A5');
  branchSectionTitle.value = 'RESUMEN DE COSTO POR SUCURSAL';
  branchSectionTitle.font = { name: FONT_NAME, size: 14, bold: true, color: { argb: BLACK } };
  branchSectionTitle.alignment = { horizontal: 'center', vertical: 'middle' };

  // Fila 6: Encabezados de tabla
  wsBranches.getRow(6).values = [
    'ID. Sucursal',
    'Cantidad de Empleados',
    'Fichajes realizados',
    'Horas Totales',
    '% Participacion',
    'Costo de personal $',
  ];
  styleTableHeaderRow(wsBranches, 6, 6);

  // Filas 7+: Datos por sucursal
  payrollResult.branchCosts.forEach((b, idx) => {
    const row = wsBranches.getRow(7 + idx);
    row.values = [
      b.branchName,
      b.employeeCount,
      b.punchCount,
      b.totalHours,
      b.sharePercent / 100,
      b.estimatedCost,
    ];
    styleDataRow(row, 6, {
      centerCols: [2, 3, 5],
      rightCols: [4, 6],
    });
    row.getCell(2).numFmt = '0';
    row.getCell(3).numFmt = '0';
    row.getCell(4).numFmt = '0.00';
    row.getCell(5).numFmt = '0%';
    row.getCell(6).numFmt = '$#,##0.00';
    row.getCell(6).font = { name: FONT_NAME, size: 11, bold: true, color: { argb: BLACK } };
  });

  return wb;
}

/**
 * Genera y descarga el libro Excel `.xlsx` de Liquidación en el navegador.
 */
export async function exportPayrollToExcel(params: ExportPayrollParams): Promise<void> {
  const wb = await buildPayrollWorkbook(params);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const safeCompany = String(params.companyName || 'Empresa')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 30);
  const fileName = `Liquidacion_${safeCompany}_${params.fromDate}_a_${params.toDate}.xlsx`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
