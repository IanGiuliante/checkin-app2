import { v4 as uuidv4 } from 'uuid';
import {
  BASE_MODES,
  DEFAULT_FACE_MATCH_THRESHOLD,
  DEFAULT_ORPHAN_SHIFT_HOURS,
  DEFAULT_PAYROLL_RULES,
  DEFAULT_SCHEDULE_REF,
  DEFAULT_TIMEZONE,
  FACE_MATCH_STATUS,
  HOLIDAY_KINDS,
  OVERTIME_ROUNDING,
  OVERTIME_TRIGGERS,
  PAY_PERIODS,
  PUNCH_TYPES,
  ROLES,
  WEEKDAY_KEYS,
  type PunchFlagValue,
  type WeekdayKey,
} from './constants';

export type UserRole = (typeof ROLES)[keyof typeof ROLES];
export type PunchType = (typeof PUNCH_TYPES)[keyof typeof PUNCH_TYPES];
export type FaceMatchStatus = (typeof FACE_MATCH_STATUS)[keyof typeof FACE_MATCH_STATUS];
export type PunchFlag = PunchFlagValue;
export type PayPeriod = (typeof PAY_PERIODS)[keyof typeof PAY_PERIODS];
export type BaseMode = (typeof BASE_MODES)[keyof typeof BASE_MODES];
export type OvertimeTrigger = (typeof OVERTIME_TRIGGERS)[keyof typeof OVERTIME_TRIGGERS];
export type OvertimeRounding = (typeof OVERTIME_ROUNDING)[keyof typeof OVERTIME_ROUNDING];
export type HolidayKind = (typeof HOLIDAY_KINDS)[keyof typeof HOLIDAY_KINDS];
export type HolidayScope = 'global' | 'company';

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  companyId: string | null;
  branchId: string | null;
  active: boolean;
}

export interface CompanyPlan {
  maxBranches: number;
  maxEmployees: number;
}

export interface Company {
  id: string;
  name: string;
  active: boolean;
  plan: CompanyPlan;
  timezone: string;
  faceMatchThreshold: number;
  orphanShiftHours: number;
  createdAt: string; // ISO-8601
}

export interface ScheduleRef {
  openTime: string; // HH:mm
  closeTime: string; // HH:mm
  toleranceMinutes: number;
  maxDailyHoursAlert: number;
}

export interface Branch {
  id: string;
  companyId: string;
  name: string;
  address: string;
  kioskUid: string | null;
  kioskEmail: string | null;
  lastSeen: string | null; // ISO-8601
  scheduleRef: ScheduleRef;
  active: boolean;
}

export interface ScheduleSlot {
  start: string; // HH:mm
  end: string; // HH:mm
}

export type WeeklySchedule = Record<WeekdayKey, ScheduleSlot[]>;

export interface PayrollRules {
  payPeriod: PayPeriod;
  baseMode: BaseMode;
  baseAmount: number;
  overtimeTrigger: OvertimeTrigger;
  overtimeLimitHours: number;
  overtimeRate: number;
  sundayHolidayRate: number;
  overtimeRounding: OvertimeRounding;
}

export interface Employee {
  id: string;
  companyId: string;
  fullName: string;
  nickname?: string;
  dni: string;
  cuil?: string;
  address?: string;
  phone?: string;
  email?: string;
  jobTitle?: string;
  defaultBranchId: string;
  pinHash: string;
  photoUrl: string | null;
  faceDescriptor: number[] | null;
  active: boolean;
  payrollRules: PayrollRules;
  weeklySchedule: WeeklySchedule | null;
}

export interface CachedEmployee extends Employee {
  cachedPhotoDataUrl?: string | null;
}

export interface Holiday {
  id: string; // YYYY-MM-DD
  companyId: string | null; // null cuando corresponde al calendario global de SuperAdmin
  date: string; // YYYY-MM-DD
  name: string;
  kind?: HolidayKind;
  scope?: HolidayScope;
}

export interface PunchAuditEntry {
  editedBy: string;
  editedAt: string; // ISO-8601
  previousTimestamp: string; // ISO-8601 or ''
  newTimestamp: string; // ISO-8601
  reason: string;
}

export interface Punch {
  id: string;
  clientPunchId: string;
  companyId: string;
  branchId: string;
  branchName: string;
  employeeId: string;
  employeeName: string;
  shiftId: string;
  type: PunchType;
  deviceTimestamp: string; // ISO-8601
  serverTimestamp: string | null; // ISO-8601
  effectiveTimestamp: string; // ISO-8601
  offlineSync: boolean;
  photoUrl: string | null;
  photoPending: boolean;
  faceMatchStatus: FaceMatchStatus;
  faceMatchDistance: number | null;
  flags: PunchFlag[];
  alertResolved: boolean;
  payrollSnapshot: PayrollRules;
  auditLog: PunchAuditEntry[];
}

export function generateId(): string {
  return uuidv4();
}

export function createEmptyWeeklySchedule(): WeeklySchedule {
  return {
    mon: [],
    tue: [],
    wed: [],
    thu: [],
    fri: [],
    sat: [],
    sun: [],
  };
}

export function createDefaultWeeklySchedule(
  scheduleRef: ScheduleRef = DEFAULT_SCHEDULE_REF
): WeeklySchedule {
  const slot: ScheduleSlot = {
    start: scheduleRef.openTime || '08:00',
    end: scheduleRef.closeTime || '19:00',
  };
  return {
    mon: [{ ...slot }],
    tue: [{ ...slot }],
    wed: [{ ...slot }],
    thu: [{ ...slot }],
    fri: [{ ...slot }],
    sat: [{ start: scheduleRef.openTime || '08:00', end: '13:00' }],
    sun: [],
  };
}

export function cloneWeeklySchedule(
  schedule?: Partial<WeeklySchedule> | null
): WeeklySchedule | null {
  if (!schedule) return null;
  const out = createEmptyWeeklySchedule();
  for (const day of WEEKDAY_KEYS) {
    const rawSlots = schedule[day];
    if (Array.isArray(rawSlots)) {
      out[day] = rawSlots.slice(0, 2).map((s) => ({
        start: String(s.start || '08:00'),
        end: String(s.end || '12:00'),
      }));
    }
  }
  return out;
}

export function clonePayrollRules(rules?: Partial<PayrollRules> | null): PayrollRules {
  return {
    payPeriod: rules?.payPeriod ?? DEFAULT_PAYROLL_RULES.payPeriod,
    baseMode: rules?.baseMode ?? DEFAULT_PAYROLL_RULES.baseMode,
    baseAmount: Number(rules?.baseAmount ?? DEFAULT_PAYROLL_RULES.baseAmount),
    overtimeTrigger: rules?.overtimeTrigger ?? DEFAULT_PAYROLL_RULES.overtimeTrigger,
    overtimeLimitHours: Number(
      rules?.overtimeLimitHours ?? DEFAULT_PAYROLL_RULES.overtimeLimitHours
    ),
    overtimeRate: Number(rules?.overtimeRate ?? DEFAULT_PAYROLL_RULES.overtimeRate),
    sundayHolidayRate: Number(
      rules?.sundayHolidayRate ?? DEFAULT_PAYROLL_RULES.sundayHolidayRate
    ),
    overtimeRounding: rules?.overtimeRounding ?? DEFAULT_PAYROLL_RULES.overtimeRounding,
  };
}

export function createCompanyDTO(input: Partial<Company> = {}): Company {
  return {
    id: input.id || generateId(),
    name: (input.name || '').trim(),
    active: input.active ?? true,
    plan: {
      maxBranches: Number(input.plan?.maxBranches ?? 3),
      maxEmployees: Number(input.plan?.maxEmployees ?? 30),
    },
    timezone: input.timezone || DEFAULT_TIMEZONE,
    faceMatchThreshold: Number(input.faceMatchThreshold ?? DEFAULT_FACE_MATCH_THRESHOLD),
    orphanShiftHours: Number(input.orphanShiftHours ?? DEFAULT_ORPHAN_SHIFT_HOURS),
    createdAt: input.createdAt || new Date().toISOString(),
  };
}

export function createBranchDTO(
  input: Partial<Branch> & { companyId: string }
): Branch {
  return {
    id: input.id || generateId(),
    companyId: input.companyId,
    name: (input.name || '').trim(),
    address: (input.address || '').trim(),
    kioskUid: input.kioskUid ?? null,
    kioskEmail: input.kioskEmail ?? null,
    lastSeen: input.lastSeen ?? null,
    scheduleRef: {
      openTime: input.scheduleRef?.openTime || DEFAULT_SCHEDULE_REF.openTime,
      closeTime: input.scheduleRef?.closeTime || DEFAULT_SCHEDULE_REF.closeTime,
      toleranceMinutes: Number(
        input.scheduleRef?.toleranceMinutes ?? DEFAULT_SCHEDULE_REF.toleranceMinutes
      ),
      maxDailyHoursAlert: Number(
        input.scheduleRef?.maxDailyHoursAlert ?? DEFAULT_SCHEDULE_REF.maxDailyHoursAlert
      ),
    },
    active: input.active ?? true,
  };
}

export function createEmployeeDTO(
  input: Partial<Employee> & { companyId: string }
): Employee {
  return {
    id: input.id || generateId(),
    companyId: input.companyId,
    fullName: (input.fullName || '').trim(),
    nickname: (input.nickname || '').trim(),
    dni: String(input.dni || '').trim(),
    cuil: (input.cuil || '').trim(),
    address: (input.address || '').trim(),
    phone: (input.phone || '').trim(),
    email: (input.email || '').trim().toLowerCase(),
    jobTitle: (input.jobTitle || '').trim(),
    defaultBranchId: input.defaultBranchId || '',
    pinHash: input.pinHash || '',
    photoUrl: input.photoUrl ?? null,
    faceDescriptor: Array.isArray(input.faceDescriptor)
      ? input.faceDescriptor.map(Number)
      : null,
    active: input.active ?? true,
    payrollRules: clonePayrollRules(input.payrollRules),
    weeklySchedule: cloneWeeklySchedule(input.weeklySchedule),
  };
}

export function createHolidayDTO(
  input: Partial<Holiday> & { companyId: string | null }
): Holiday {
  const date = String(input.date || '').trim();
  const isGlobal = input.companyId === null || input.scope === 'global';
  return {
    id: input.id || date,
    companyId: isGlobal ? null : input.companyId,
    date,
    name: (input.name || '').trim(),
    kind: input.kind || HOLIDAY_KINDS.FERIADO,
    scope: isGlobal ? 'global' : 'company',
  };
}

export function createPunchDTO(
  input: Partial<Punch> & {
    companyId: string;
    branchId: string;
    employeeId: string;
    type: PunchType;
  }
): Punch {
  const id = input.id || generateId();
  const clientPunchId = input.clientPunchId || id;
  const deviceTimestamp = input.deviceTimestamp || new Date().toISOString();
  return {
    id,
    clientPunchId,
    companyId: input.companyId,
    branchId: input.branchId,
    branchName: input.branchName || '',
    employeeId: input.employeeId,
    employeeName: input.employeeName || '',
    shiftId: input.shiftId || generateId(),
    type: input.type,
    deviceTimestamp,
    serverTimestamp: input.serverTimestamp ?? null,
    effectiveTimestamp: input.effectiveTimestamp || deviceTimestamp,
    offlineSync: Boolean(input.offlineSync),
    photoUrl: input.photoUrl ?? null,
    photoPending: Boolean(input.photoPending),
    faceMatchStatus: input.faceMatchStatus || FACE_MATCH_STATUS.PENDING,
    faceMatchDistance:
      input.faceMatchDistance !== undefined ? input.faceMatchDistance : null,
    flags: Array.isArray(input.flags) ? Array.from(new Set(input.flags)) : [],
    alertResolved: Boolean(input.alertResolved),
    payrollSnapshot: clonePayrollRules(input.payrollSnapshot),
    auditLog: Array.isArray(input.auditLog) ? [...input.auditLog] : [],
  };
}
