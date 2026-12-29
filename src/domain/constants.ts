export const DEFAULT_TIMEZONE = 'America/Argentina/Tucuman';
export const OPERATIONAL_CUTOFF_HOUR = 3; // 03:00 AM
export const DEFAULT_ORPHAN_SHIFT_HOURS = 16;
export const DEFAULT_FACE_MATCH_THRESHOLD = 0.55;
export const HEARTBEAT_INTERVAL_MS = 3 * 60 * 1000; // 3 minutos
export const ONLINE_THRESHOLD_MINUTES = 6; // < 6 min => Online
export const ADMIN_POLLING_INTERVAL_MS = 60 * 1000; // 60 segundos
export const KIOSK_MODAL_TIMEOUT_SECONDS = 45;

export const ROLES = {
  SUPERADMIN: 'superadmin',
  ADMIN: 'admin',
  KIOSK: 'kiosk',
} as const;

export const PUNCH_TYPES = {
  IN: 'IN',
  OUT: 'OUT',
} as const;

export const FACE_MATCH_STATUS = {
  PENDING: 'PENDING',
  MATCH: 'MATCH',
  MISMATCH: 'MISMATCH',
  NO_FACE: 'NO_FACE',
  NO_REFERENCE: 'NO_REFERENCE',
} as const;

export const PUNCH_FLAGS = {
  FACE_MISMATCH: 'FACE_MISMATCH',
  NO_FACE: 'NO_FACE',
  NO_REFERENCE: 'NO_REFERENCE',
  INCOMPLETE_SHIFT: 'INCOMPLETE_SHIFT',
  OFFLINE_SYNC: 'OFFLINE_SYNC',
  LONG_SHIFT: 'LONG_SHIFT',
  LATE_IN: 'LATE_IN',
  EARLY_IN: 'EARLY_IN',
  LATE_OUT: 'LATE_OUT',
} as const;

export type PunchFlagValue = (typeof PUNCH_FLAGS)[keyof typeof PUNCH_FLAGS];

/**
 * Flags que disparan una alerta pendiente obligatoria (alertResolved = false).
 */
export const ALERT_TRIGGERING_FLAGS: readonly PunchFlagValue[] = [
  PUNCH_FLAGS.FACE_MISMATCH,
  PUNCH_FLAGS.NO_FACE,
  PUNCH_FLAGS.NO_REFERENCE,
  PUNCH_FLAGS.INCOMPLETE_SHIFT,
  PUNCH_FLAGS.OFFLINE_SYNC,
  PUNCH_FLAGS.LONG_SHIFT,
  PUNCH_FLAGS.LATE_IN,
] as const;

/**
 * Etiquetas puramente informativas (visibles y filtrables en "Todos los Fichajes",
 * NO abren alerta pendiente por sí solas).
 */
export const INFO_ONLY_FLAGS: readonly PunchFlagValue[] = [
  PUNCH_FLAGS.EARLY_IN,
  PUNCH_FLAGS.LATE_OUT,
] as const;

export function hasAlertTriggeringFlag(flags?: readonly string[] | null): boolean {
  if (!Array.isArray(flags) || flags.length === 0) return false;
  return flags.some((f) => (ALERT_TRIGGERING_FLAGS as readonly string[]).includes(f));
}

export const PUNCH_FLAG_LABELS: Record<PunchFlagValue, string> = {
  [PUNCH_FLAGS.FACE_MISMATCH]: 'Rostro no coincide',
  [PUNCH_FLAGS.NO_FACE]: 'Sin rostro detectado',
  [PUNCH_FLAGS.NO_REFERENCE]: 'Sin foto de legajo',
  [PUNCH_FLAGS.INCOMPLETE_SHIFT]: 'Turno incompleto',
  [PUNCH_FLAGS.OFFLINE_SYNC]: 'Sincronizado offline',
  [PUNCH_FLAGS.LONG_SHIFT]: 'Jornada extensa',
  [PUNCH_FLAGS.LATE_IN]: 'Llegada tarde',
  [PUNCH_FLAGS.EARLY_IN]: 'Entrada anticipada',
  [PUNCH_FLAGS.LATE_OUT]: 'Salida tardía',
};

export const PAY_PERIODS = {
  SEMANAL: 'semanal',
  QUINCENAL: 'quincenal',
  MENSUAL: 'mensual',
} as const;

export const PAY_PERIOD_LABELS = {
  [PAY_PERIODS.SEMANAL]: 'Semanal',
  [PAY_PERIODS.QUINCENAL]: 'Quincenal',
  [PAY_PERIODS.MENSUAL]: 'Mensual',
} as const;

export const BASE_MODES = {
  POR_HORA: 'POR_HORA',
  SUELDO_FIJO: 'SUELDO_FIJO',
} as const;

export const BASE_MODE_LABELS = {
  [BASE_MODES.POR_HORA]: 'Por hora',
  [BASE_MODES.SUELDO_FIJO]: 'Sueldo fijo',
} as const;

export const OVERTIME_TRIGGERS = {
  NINGUNO: 'NINGUNO',
  TOPE_DIARIO: 'TOPE_DIARIO',
  TOPE_SEMANAL: 'TOPE_SEMANAL',
} as const;

export const OVERTIME_TRIGGER_LABELS = {
  [OVERTIME_TRIGGERS.NINGUNO]: 'Sin extras',
  [OVERTIME_TRIGGERS.TOPE_DIARIO]: 'Tope diario',
  [OVERTIME_TRIGGERS.TOPE_SEMANAL]: 'Tope semanal',
} as const;

export const OVERTIME_ROUNDING = {
  EXACTO: 'EXACTO',
  BLOQUE_15_MIN: 'BLOQUE_15_MIN',
  BLOQUE_30_MIN: 'BLOQUE_30_MIN',
  HORA_ENTERA_DESDE_30_MIN: 'HORA_ENTERA_DESDE_30_MIN',
} as const;

export const OVERTIME_ROUNDING_LABELS = {
  [OVERTIME_ROUNDING.EXACTO]: 'Exacto (minuto a minuto)',
  [OVERTIME_ROUNDING.BLOQUE_15_MIN]: 'Bloque de 15 min cumplidos',
  [OVERTIME_ROUNDING.BLOQUE_30_MIN]: 'Bloque de 30 min cumplidos',
  [OVERTIME_ROUNDING.HORA_ENTERA_DESDE_30_MIN]: 'Hora entera desde minuto 30',
} as const;

export const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: 'Lunes',
  tue: 'Martes',
  wed: 'Miércoles',
  thu: 'Jueves',
  fri: 'Viernes',
  sat: 'Sábado',
  sun: 'Domingo',
};

export const DEFAULT_SCHEDULE_REF = {
  openTime: '08:00',
  closeTime: '19:00',
  toleranceMinutes: 15,
  maxDailyHoursAlert: 10,
} as const;

export const DEFAULT_PAYROLL_RULES = {
  payPeriod: PAY_PERIODS.MENSUAL,
  baseMode: BASE_MODES.POR_HORA,
  baseAmount: 0,
  overtimeTrigger: OVERTIME_TRIGGERS.TOPE_SEMANAL,
  overtimeLimitHours: 48,
  overtimeRate: 0,
  sundayHolidayRate: 0,
  overtimeRounding: OVERTIME_ROUNDING.BLOQUE_15_MIN,
} as const;

export const HOLIDAY_KINDS = {
  FERIADO: 'FERIADO',
  NO_LABORABLE: 'NO_LABORABLE',
  LABORAL: 'LABORAL',
} as const;

export const HOLIDAY_KIND_LABELS = {
  [HOLIDAY_KINDS.FERIADO]: 'Feriado',
  [HOLIDAY_KINDS.NO_LABORABLE]: 'Día no laborable',
  [HOLIDAY_KINDS.LABORAL]: 'Día laboral',
} as const;
