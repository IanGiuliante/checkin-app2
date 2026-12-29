import { describe, expect, it } from 'vitest';
import { detectOpenShift, evaluateScheduleFlags } from './shiftDetector';
import {
  DEFAULT_PAYROLL_RULES,
  DEFAULT_SCHEDULE_REF,
  FACE_MATCH_STATUS,
  PUNCH_FLAGS,
  PUNCH_TYPES,
  hasAlertTriggeringFlag,
} from './constants';
import type { Punch, WeeklySchedule } from './models';

function makeInPunch(inISO: string, branchId = 'br-1'): Punch {
  return {
    id: 'p-in-1',
    clientPunchId: 'p-in-1',
    companyId: 'comp-1',
    branchId,
    branchName: 'Sucursal 1',
    employeeId: 'emp-1',
    employeeName: 'Ana López',
    shiftId: 'shift-1',
    type: PUNCH_TYPES.IN,
    deviceTimestamp: inISO,
    serverTimestamp: inISO,
    effectiveTimestamp: inISO,
    offlineSync: false,
    photoUrl: null,
    photoPending: false,
    faceMatchStatus: FACE_MATCH_STATUS.MATCH,
    faceMatchDistance: 0.2,
    flags: [],
    alertResolved: false,
    payrollSnapshot: { ...DEFAULT_PAYROLL_RULES },
    auditLog: [],
  };
}

describe('shiftDetector — Corte 03:00 AM, 16 hs y Grilla Semanal', () => {
  it('Mantiene turno abierto antes de las 03:00 AM del mismo día operativo (<= 16 hs)', () => {
    const inPunch = makeInPunch('2026-12-17T22:00:00-03:00');
    const res = detectOpenShift([inPunch], '2026-12-18T02:30:00-03:00', 16);
    expect(res.hasOpenShift).toBe(true);
    expect(res.suggestedType).toBe(PUNCH_TYPES.OUT);
  });

  it('Vence turno automáticamente al cruzar las 03:00 AM aunque hayan pasado menos de 16 hs', () => {
    const inPunch = makeInPunch('2026-12-17T22:00:00-03:00');
    // Solo 5h 05m después, pero ya cruzó las 03:00 AM
    const res = detectOpenShift([inPunch], '2026-12-18T03:05:00-03:00', 16);
    expect(res.hasOpenShift).toBe(false);
    expect(res.suggestedType).toBe(PUNCH_TYPES.IN);
    expect(res.expiredOrphanInPunch?.id).toBe('p-in-1');
  });

  it('Vence turno automáticamente al superar 16 hs dentro del mismo día operativo', () => {
    const inPunch = makeInPunch('2026-12-17T04:00:00-03:00');
    const res = detectOpenShift([inPunch], '2026-12-17T20:30:00-03:00', 16);
    expect(res.hasOpenShift).toBe(false);
    expect(res.suggestedType).toBe(PUNCH_TYPES.IN);
    expect(res.expiredOrphanInPunch?.id).toBe('p-in-1');
  });

  it('Evalúa LATE_IN (alerta) vs EARLY_IN y LATE_OUT (informativos) contra Employee.weeklySchedule con horario cortado', () => {
    const schedule: WeeklySchedule = {
      mon: [
        { start: '08:30', end: '12:30' },
        { start: '16:30', end: '20:30' },
      ],
      tue: [{ start: '09:00', end: '18:00' }],
      wed: [],
      thu: [],
      fri: [],
      sat: [{ start: '09:00', end: '13:00' }],
      sun: [],
    };

    // Lunes 2026-12-07: entrada turno tarde 16:50 (> 16:30 + 15m) -> LATE_IN (alerta)
    const lateFlags = evaluateScheduleFlags({
      type: PUNCH_TYPES.IN,
      punchISO: '2026-12-07T16:50:00-03:00',
      weeklySchedule: schedule,
      scheduleRef: DEFAULT_SCHEDULE_REF,
    });
    expect(lateFlags).toContain(PUNCH_FLAGS.LATE_IN);
    expect(hasAlertTriggeringFlag(lateFlags)).toBe(true);

    // Lunes 2026-12-07: entrada turno mañana 08:00 (< 08:30 - 15m) -> EARLY_IN (solo informativo)
    const earlyFlags = evaluateScheduleFlags({
      type: PUNCH_TYPES.IN,
      punchISO: '2026-12-07T08:00:00-03:00',
      weeklySchedule: schedule,
      scheduleRef: DEFAULT_SCHEDULE_REF,
    });
    expect(earlyFlags).toContain(PUNCH_FLAGS.EARLY_IN);
    expect(hasAlertTriggeringFlag(earlyFlags)).toBe(false);

    // Salida tardía 21:00 (> 20:30 + 15m) -> LATE_OUT (solo informativo, no supera 10h)
    const lateOutFlags = evaluateScheduleFlags({
      type: PUNCH_TYPES.OUT,
      punchISO: '2026-12-07T21:00:00-03:00',
      openInISO: '2026-12-07T16:30:00-03:00',
      weeklySchedule: schedule,
      scheduleRef: DEFAULT_SCHEDULE_REF,
    });
    expect(lateOutFlags).toContain(PUNCH_FLAGS.LATE_OUT);
    expect(hasAlertTriggeringFlag(lateOutFlags)).toBe(false);
  });
});
