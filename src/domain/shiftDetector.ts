import {
  DEFAULT_ORPHAN_SHIFT_HOURS,
  OPERATIONAL_CUTOFF_HOUR,
  PUNCH_FLAGS,
  PUNCH_TYPES,
} from './constants';
import type {
  Punch,
  PunchFlag,
  PunchType,
  ScheduleRef,
  ScheduleSlot,
  WeeklySchedule,
} from './models';
import {
  diffHours,
  getMinutesOfDayTucuman,
  getOperationalDateKey,
  getWeekdayKeyFromDateKey,
  parseHHMMToMinutes,
} from '../utils/timezone';

export interface OpenShiftDetectionResult {
  hasOpenShift: boolean;
  openInPunch: Punch | null;
  expiredOrphanInPunch: Punch | null;
  expiredOrphanInPunches: Punch[];
  suggestedType: PunchType;
}

export function getPunchTimestamp(punch?: Punch | null): string {
  if (!punch) return '';
  return punch.effectiveTimestamp || punch.serverTimestamp || punch.deviceTimestamp;
}

/**
 * Detecta si un empleado tiene un turno abierto (IN sin OUT) vigente.
 *
 * Regla de negocio cerrada:
 * Un turno abierto sigue activo ÚNICAMENTE si cumple AMBAS condiciones:
 *   1. Transcurrieron <= orphanShiftHours (16 hs), Y
 *   2. Pertenece al MISMO día operativo (corte 03:00 AM en America/Argentina/Tucuman).
 *
 * Al cruzar las 03:00 AM (aunque hayan pasado < 16 hs) o superar las 16 hs,
 * el turno anterior vence automáticamente (expiredOrphanInPunch) y el kiosco
 * ofrece directamente CONFIRMAR ENTRADA con un nuevo shiftId.
 *
 * Soporta fichar salida en una sucursal distinta a la de la entrada (evalúa
 * todos los fichajes del empleado a nivel empresa).
 */
export function detectOpenShift(
  employeePunches: readonly Punch[] = [],
  nowISO: string = new Date().toISOString(),
  orphanShiftHours: number = DEFAULT_ORPHAN_SHIFT_HOURS
): OpenShiftDetectionResult {
  if (!Array.isArray(employeePunches) || employeePunches.length === 0) {
    return {
      hasOpenShift: false,
      openInPunch: null,
      expiredOrphanInPunch: null,
      expiredOrphanInPunches: [],
      suggestedType: PUNCH_TYPES.IN,
    };
  }

  const byShift = new Map<string, { inPunch: Punch | null; outPunch: Punch | null }>();
  for (const p of employeePunches) {
    if (!p?.shiftId) continue;
    const entry = byShift.get(p.shiftId) ?? { inPunch: null, outPunch: null };
    if (p.type === PUNCH_TYPES.IN) {
      entry.inPunch = p;
    } else if (p.type === PUNCH_TYPES.OUT) {
      entry.outPunch = p;
    }
    byShift.set(p.shiftId, entry);
  }

  const openIns: Punch[] = [];
  for (const { inPunch, outPunch } of byShift.values()) {
    if (
      inPunch &&
      !outPunch &&
      !(inPunch.flags || []).includes(PUNCH_FLAGS.INCOMPLETE_SHIFT)
    ) {
      openIns.push(inPunch);
    }
  }

  if (openIns.length === 0) {
    return {
      hasOpenShift: false,
      openInPunch: null,
      expiredOrphanInPunch: null,
      expiredOrphanInPunches: [],
      suggestedType: PUNCH_TYPES.IN,
    };
  }

  openIns.sort(
    (a, b) =>
      new Date(getPunchTimestamp(b)).getTime() -
      new Date(getPunchTimestamp(a)).getTime()
  );

  const nowOpDate = getOperationalDateKey(nowISO, OPERATIONAL_CUTOFF_HOUR);
  let activeOpenIn: Punch | null = null;
  const expiredOrphans: Punch[] = [];

  for (const candidate of openIns) {
    const inTs = getPunchTimestamp(candidate);
    const elapsed = diffHours(inTs, nowISO);
    const inOpDate = getOperationalDateKey(inTs, OPERATIONAL_CUTOFF_HOUR);

    const isSameOperationalDay = inOpDate === nowOpDate;
    const isWithinOrphanWindow = elapsed >= -0.25 && elapsed <= orphanShiftHours;

    if (!activeOpenIn && isSameOperationalDay && isWithinOrphanWindow) {
      activeOpenIn = candidate;
    } else {
      expiredOrphans.push(candidate);
    }
  }

  if (activeOpenIn) {
    return {
      hasOpenShift: true,
      openInPunch: activeOpenIn,
      expiredOrphanInPunch: expiredOrphans[0] ?? null,
      expiredOrphanInPunches: expiredOrphans,
      suggestedType: PUNCH_TYPES.OUT,
    };
  }

  return {
    hasOpenShift: false,
    openInPunch: null,
    expiredOrphanInPunch: expiredOrphans[0] ?? null,
    expiredOrphanInPunches: expiredOrphans,
    suggestedType: PUNCH_TYPES.IN,
  };
}

/**
 * Convierte minutos de reloj (0..1439) a minutos relativos al día operativo
 * (donde 03:00 = 180 y 00:00..02:59 pasan a 1440..1619) para comparar turnos nocturnos.
 */
function toOperationalMinutes(clockMinutes: number): number {
  const cutoffMinutes = OPERATIONAL_CUTOFF_HOUR * 60;
  return clockMinutes < cutoffMinutes ? clockMinutes + 24 * 60 : clockMinutes;
}

function resolveDaySlots(
  operationalDateKey: string,
  weeklySchedule?: WeeklySchedule | null,
  scheduleRef?: ScheduleRef | null
): ScheduleSlot[] {
  if (weeklySchedule) {
    const weekdayKey = getWeekdayKeyFromDateKey(operationalDateKey);
    return Array.isArray(weeklySchedule[weekdayKey]) ? weeklySchedule[weekdayKey] : [];
  }
  if (scheduleRef?.openTime && scheduleRef?.closeTime) {
    return [{ start: scheduleRef.openTime, end: scheduleRef.closeTime }];
  }
  return [];
}

function findClosestSlotByStart(
  slots: ScheduleSlot[],
  opMinutes: number
): ScheduleSlot {
  let best = slots[0];
  let bestDist = Infinity;
  for (const slot of slots) {
    const startOp = toOperationalMinutes(parseHHMMToMinutes(slot.start));
    const dist = Math.abs(opMinutes - startOp);
    if (dist < bestDist) {
      bestDist = dist;
      best = slot;
    }
  }
  return best;
}

function findClosestSlotByEnd(
  slots: ScheduleSlot[],
  opMinutes: number
): ScheduleSlot {
  let best = slots[0];
  let bestDist = Infinity;
  for (const slot of slots) {
    const startOp = toOperationalMinutes(parseHHMMToMinutes(slot.start));
    let endOp = toOperationalMinutes(parseHHMMToMinutes(slot.end));
    if (endOp <= startOp) endOp += 24 * 60;
    const dist = Math.abs(opMinutes - endOp);
    if (dist < bestDist) {
      bestDist = dist;
      best = slot;
    }
  }
  return best;
}

export interface EvaluateScheduleFlagsParams {
  type: PunchType;
  punchISO: string;
  openInISO?: string | null;
  weeklySchedule?: WeeklySchedule | null;
  scheduleRef?: ScheduleRef | null;
}

/**
 * Evalúa etiquetas y alertas contra la grilla semanal del empleado (heredando Branch.scheduleRef
 * si no tiene grilla propia). `toleranceMinutes` y `maxDailyHoursAlert` siempre se toman de Branch.scheduleRef.
 *
 * - Alertas pendientes: LATE_IN, LONG_SHIFT
 * - Solo etiquetas informativas: EARLY_IN, LATE_OUT
 * NUNCA recorta horas reales trabajadas.
 */
export function evaluateScheduleFlags({
  type,
  punchISO,
  openInISO = null,
  weeklySchedule = null,
  scheduleRef = null,
}: EvaluateScheduleFlagsParams): PunchFlag[] {
  const flags: PunchFlag[] = [];
  const tolerance = Number(scheduleRef?.toleranceMinutes ?? 15);
  const maxDailyHoursAlert = Number(scheduleRef?.maxDailyHoursAlert ?? 10);

  const anchorISO = type === PUNCH_TYPES.OUT && openInISO ? openInISO : punchISO;
  const opDateKey = getOperationalDateKey(anchorISO, OPERATIONAL_CUTOFF_HOUR);
  const slots = resolveDaySlots(opDateKey, weeklySchedule, scheduleRef);
  const punchOpMin = toOperationalMinutes(getMinutesOfDayTucuman(punchISO));

  if (type === PUNCH_TYPES.IN && slots.length > 0) {
    const matched = findClosestSlotByStart(slots, punchOpMin);
    const startOp = toOperationalMinutes(parseHHMMToMinutes(matched.start));
    if (punchOpMin > startOp + tolerance) {
      flags.push(PUNCH_FLAGS.LATE_IN);
    } else if (punchOpMin < startOp - tolerance) {
      flags.push(PUNCH_FLAGS.EARLY_IN);
    }
  }

  if (type === PUNCH_TYPES.OUT) {
    if (slots.length > 0) {
      const matched = openInISO
        ? findClosestSlotByStart(
            slots,
            toOperationalMinutes(getMinutesOfDayTucuman(openInISO))
          )
        : findClosestSlotByEnd(slots, punchOpMin);

      const startOp = toOperationalMinutes(parseHHMMToMinutes(matched.start));
      let endOp = toOperationalMinutes(parseHHMMToMinutes(matched.end));
      if (endOp <= startOp) endOp += 24 * 60;

      if (punchOpMin > endOp + tolerance) {
        flags.push(PUNCH_FLAGS.LATE_OUT);
      }
    }

    if (openInISO && maxDailyHoursAlert > 0) {
      const workedHours = diffHours(openInISO, punchISO);
      if (workedHours > maxDailyHoursAlert) {
        flags.push(PUNCH_FLAGS.LONG_SHIFT);
      }
    }
  }

  return flags;
}
