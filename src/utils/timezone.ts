import {
  addDays,
  endOfMonth,
  format,
  startOfMonth,
  startOfWeek,
  subDays,
  subWeeks,
} from 'date-fns';
import { formatInTimeZone, fromZonedTime, toZonedTime } from 'date-fns-tz';
import {
  DEFAULT_TIMEZONE,
  OPERATIONAL_CUTOFF_HOUR,
  type WeekdayKey,
} from '../domain/constants';

const WEEKDAYS_ES = [
  'Domingo',
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
] as const;

const JS_DAY_TO_WEEKDAY_KEY: readonly WeekdayKey[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
] as const;

export type DateRangePreset =
  | 'this_week'
  | 'last_week'
  | 'last_fortnight'
  | 'current_month';

/**
 * Devuelve un string ISO-8601 con offset fijo de America/Argentina/Tucuman (ej. 2026-12-17T08:05:12-03:00).
 * 100% compatible con DateTimeOffset en C#/.NET.
 */
export function toTucumanISO(input: Date | string = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  return formatInTimeZone(date, DEFAULT_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

export function nowTucumanISO(): string {
  return toTucumanISO(new Date());
}

/**
 * Fecha calendario 'YYYY-MM-DD' en zona horaria Tucumán.
 */
export function getTucumanDateKey(isoOrDate: Date | string): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  return formatInTimeZone(date, DEFAULT_TIMEZONE, 'yyyy-MM-dd');
}

/**
 * Fecha operativa considerando el corte nocturno de las 03:00 AM en Tucumán.
 * Si un fichaje ocurre entre las 00:00 y las 02:59, corresponde al día operativo anterior.
 */
export function getOperationalDateKey(
  isoOrDate: Date | string,
  cutoffHour: number = OPERATIONAL_CUTOFF_HOUR
): string {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  const zoned = toZonedTime(date, DEFAULT_TIMEZONE);
  const adjusted = zoned.getHours() < cutoffHour ? subDays(zoned, 1) : zoned;
  return format(adjusted, 'yyyy-MM-dd');
}

/**
 * Devuelve la clave de semana laboral (lunes en formato YYYY-MM-DD) para una fecha YYYY-MM-DD.
 */
export function getTucumanWeekKey(dateKey: string): string {
  const date = fromZonedTime(`${dateKey}T12:00:00`, DEFAULT_TIMEZONE);
  const zoned = toZonedTime(date, DEFAULT_TIMEZONE);
  const monday = startOfWeek(zoned, { weekStartsOn: 1 });
  return format(monday, 'yyyy-MM-dd');
}

export function isSundayDateKey(dateKey: string): boolean {
  const date = fromZonedTime(`${dateKey}T12:00:00`, DEFAULT_TIMEZONE);
  const zoned = toZonedTime(date, DEFAULT_TIMEZONE);
  return zoned.getDay() === 0;
}

export function getWeekdayNameEs(dateKey: string): string {
  const date = fromZonedTime(`${dateKey}T12:00:00`, DEFAULT_TIMEZONE);
  const zoned = toZonedTime(date, DEFAULT_TIMEZONE);
  return WEEKDAYS_ES[zoned.getDay()];
}

export function getWeekdayKeyFromDateKey(dateKey: string): WeekdayKey {
  const date = fromZonedTime(`${dateKey}T12:00:00`, DEFAULT_TIMEZONE);
  const zoned = toZonedTime(date, DEFAULT_TIMEZONE);
  return JS_DAY_TO_WEEKDAY_KEY[zoned.getDay()];
}

export function formatTucumanTime(isoOrDate?: Date | string | null): string {
  if (!isoOrDate) return '--:--';
  return formatInTimeZone(new Date(isoOrDate), DEFAULT_TIMEZONE, 'HH:mm');
}

export function formatTucumanClock(isoOrDate: Date | string = new Date()): string {
  return formatInTimeZone(new Date(isoOrDate), DEFAULT_TIMEZONE, 'HH:mm:ss');
}

export function formatTucumanDate(isoOrDate?: Date | string | null): string {
  if (!isoOrDate) return '-';
  return formatInTimeZone(new Date(isoOrDate), DEFAULT_TIMEZONE, 'dd/MM/yyyy');
}

export function formatTucumanDateTime(isoOrDate?: Date | string | null): string {
  if (!isoOrDate) return '-';
  return formatInTimeZone(new Date(isoOrDate), DEFAULT_TIMEZONE, 'dd/MM/yyyy HH:mm');
}

export function formatDateKeyDisplay(dateKey?: string | null): string {
  if (!dateKey || dateKey.length < 10) return '-';
  const [y, m, d] = dateKey.split('-');
  return `${d}/${m}/${y}`;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const base = fromZonedTime(`${dateKey}T12:00:00`, DEFAULT_TIMEZONE);
  const zoned = toZonedTime(base, DEFAULT_TIMEZONE);
  return format(addDays(zoned, days), 'yyyy-MM-dd');
}

export function buildTucumanISO(dateKey: string, timeHHMM: string): string {
  const normalizedTime = timeHHMM.length === 5 ? `${timeHHMM}:00` : timeHHMM;
  const utcDate = fromZonedTime(`${dateKey}T${normalizedTime}`, DEFAULT_TIMEZONE);
  return toTucumanISO(utcDate);
}

/**
 * Rango ISO operativo: desde las 03:00:00 de fromDateKey hasta las 02:59:59 del día siguiente a toDateKey
 * para coincidir exactamente con el corte operativo de las 03:00 AM.
 */
export function buildOperationalRangeISO(
  fromDateKey: string,
  toDateKey: string
): { fromISO: string; toISO: string } {
  const fromUtc = fromZonedTime(`${fromDateKey}T03:00:00`, DEFAULT_TIMEZONE);
  const nextDay = format(
    addDays(
      toZonedTime(fromZonedTime(`${toDateKey}T12:00:00`, DEFAULT_TIMEZONE), DEFAULT_TIMEZONE),
      1
    ),
    'yyyy-MM-dd'
  );
  const toUtc = fromZonedTime(`${nextDay}T02:59:59`, DEFAULT_TIMEZONE);
  return {
    fromISO: toTucumanISO(fromUtc),
    toISO: toTucumanISO(toUtc),
  };
}

export function getMinutesOfDayTucuman(isoOrDate: Date | string): number {
  const zoned = toZonedTime(new Date(isoOrDate), DEFAULT_TIMEZONE);
  return zoned.getHours() * 60 + zoned.getMinutes();
}

export function parseHHMMToMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function getDateRangePreset(
  preset: DateRangePreset,
  referenceDate: Date = new Date()
): { from: string; to: string } {
  const zonedNow = toZonedTime(referenceDate, DEFAULT_TIMEZONE);
  const todayKey = format(zonedNow, 'yyyy-MM-dd');

  switch (preset) {
    case 'this_week': {
      const monday = startOfWeek(zonedNow, { weekStartsOn: 1 });
      return { from: format(monday, 'yyyy-MM-dd'), to: todayKey };
    }
    case 'last_week': {
      const prevWeekStart = startOfWeek(subWeeks(zonedNow, 1), { weekStartsOn: 1 });
      const prevWeekEnd = addDays(prevWeekStart, 6);
      return {
        from: format(prevWeekStart, 'yyyy-MM-dd'),
        to: format(prevWeekEnd, 'yyyy-MM-dd'),
      };
    }
    case 'last_fortnight': {
      const day = zonedNow.getDate();
      if (day <= 15) {
        const prevMonthLast = subDays(startOfMonth(zonedNow), 1);
        const prevMonth16 = new Date(
          prevMonthLast.getFullYear(),
          prevMonthLast.getMonth(),
          16
        );
        return {
          from: format(prevMonth16, 'yyyy-MM-dd'),
          to: format(prevMonthLast, 'yyyy-MM-dd'),
        };
      }
      const current1 = new Date(zonedNow.getFullYear(), zonedNow.getMonth(), 1);
      const current15 = new Date(zonedNow.getFullYear(), zonedNow.getMonth(), 15);
      return {
        from: format(current1, 'yyyy-MM-dd'),
        to: format(current15, 'yyyy-MM-dd'),
      };
    }
    case 'current_month':
    default: {
      const first = startOfMonth(zonedNow);
      const last = endOfMonth(zonedNow);
      return {
        from: format(first, 'yyyy-MM-dd'),
        to: format(last, 'yyyy-MM-dd'),
      };
    }
  }
}

export function diffHours(startISO: string, endISO: string): number {
  const ms = new Date(endISO).getTime() - new Date(startISO).getTime();
  return ms / (1000 * 60 * 60);
}

export function minutesSince(
  isoString?: string | null,
  now: Date = new Date()
): number {
  if (!isoString) return Infinity;
  const ms = now.getTime() - new Date(isoString).getTime();
  return ms / (1000 * 60);
}
