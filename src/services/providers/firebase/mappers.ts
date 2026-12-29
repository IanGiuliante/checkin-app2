import { Timestamp, type DocumentData } from 'firebase/firestore';
import { toTucumanISO } from '../../../utils/timezone';
import {
  clonePayrollRules,
  cloneWeeklySchedule,
  type Branch,
  type Company,
  type Employee,
  type FaceMatchStatus,
  type Holiday,
  type HolidayKind,
  type HolidayScope,
  type Punch,
  type PunchAuditEntry,
  type PunchFlag,
  type PunchType,
  type UserProfile,
  type UserRole,
} from '../../../domain/models';

export function toIsoOrNull(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Timestamp) {
    return toTucumanISO(val.toDate());
  }
  if (
    typeof val === 'object' &&
    val !== null &&
    'toDate' in val &&
    typeof (val as { toDate: unknown }).toDate === 'function'
  ) {
    return toTucumanISO((val as { toDate: () => Date }).toDate());
  }
  if (val instanceof Date) {
    return toTucumanISO(val);
  }
  if (typeof val === 'string') {
    if (!val.trim()) return null;
    return toTucumanISO(val);
  }
  return null;
}

export function mapUserProfile(id: string, data?: DocumentData): UserProfile | null {
  if (!data) return null;
  return {
    id,
    email: String(data.email || ''),
    displayName: String(data.displayName || ''),
    role: data.role as UserRole,
    companyId: (data.companyId as string | null) ?? null,
    branchId: (data.branchId as string | null) ?? null,
    active: Boolean(data.active ?? true),
  };
}

export function mapCompany(id: string, data?: DocumentData): Company | null {
  if (!data) return null;
  return {
    id,
    name: String(data.name || ''),
    active: Boolean(data.active ?? true),
    plan: {
      maxBranches: Number(data.plan?.maxBranches ?? 3),
      maxEmployees: Number(data.plan?.maxEmployees ?? 30),
    },
    timezone: String(data.timezone || 'America/Argentina/Tucuman'),
    faceMatchThreshold: Number(data.faceMatchThreshold ?? 0.55),
    orphanShiftHours: Number(data.orphanShiftHours ?? 16),
    createdAt: toIsoOrNull(data.createdAt) || toTucumanISO(new Date()),
  };
}

export function mapBranch(id: string, data?: DocumentData): Branch | null {
  if (!data) return null;
  return {
    id,
    companyId: String(data.companyId || ''),
    name: String(data.name || ''),
    address: String(data.address || ''),
    kioskUid: (data.kioskUid as string | null) ?? null,
    kioskEmail: (data.kioskEmail as string | null) ?? null,
    lastSeen: toIsoOrNull(data.lastSeen),
    scheduleRef: {
      openTime: String(data.scheduleRef?.openTime || '08:00'),
      closeTime: String(data.scheduleRef?.closeTime || '19:00'),
      toleranceMinutes: Number(data.scheduleRef?.toleranceMinutes ?? 15),
      maxDailyHoursAlert: Number(data.scheduleRef?.maxDailyHoursAlert ?? 10),
    },
    active: Boolean(data.active ?? true),
  };
}

export function mapEmployee(id: string, data?: DocumentData): Employee | null {
  if (!data) return null;
  return {
    id,
    companyId: String(data.companyId || ''),
    fullName: String(data.fullName || ''),
    nickname: String(data.nickname || ''),
    dni: String(data.dni || ''),
    cuil: String(data.cuil || ''),
    address: String(data.address || ''),
    phone: String(data.phone || ''),
    email: String(data.email || ''),
    jobTitle: String(data.jobTitle || ''),
    defaultBranchId: String(data.defaultBranchId || ''),
    pinHash: String(data.pinHash || ''),
    photoUrl: (data.photoUrl as string | null) ?? null,
    faceDescriptor: Array.isArray(data.faceDescriptor)
      ? data.faceDescriptor.map(Number)
      : null,
    active: Boolean(data.active ?? true),
    payrollRules: clonePayrollRules(data.payrollRules),
    weeklySchedule: cloneWeeklySchedule(data.weeklySchedule),
  };
}

export function mapHoliday(
  id: string,
  data?: DocumentData,
  defaultScope: HolidayScope = 'company'
): Holiday | null {
  if (!data) return null;
  const scope: HolidayScope =
    data.scope === 'global' || data.companyId === null ? 'global' : defaultScope;
  const rawKind = String(data.kind || 'FERIADO');
  const kind: HolidayKind =
    rawKind === 'NO_LABORABLE' || rawKind === 'LABORAL' ? rawKind : 'FERIADO';
  return {
    id,
    companyId: scope === 'global' ? null : String(data.companyId || ''),
    date: String(data.date || id),
    name: String(data.name || ''),
    kind,
    scope,
  };
}

export function mapPunch(id: string, data?: DocumentData): Punch | null {
  if (!data) return null;
  const deviceTs = toIsoOrNull(data.deviceTimestamp) || toTucumanISO(new Date());
  const serverTs = toIsoOrNull(data.serverTimestamp);
  const effectiveTs = toIsoOrNull(data.effectiveTimestamp) || serverTs || deviceTs;

  const auditLog: PunchAuditEntry[] = Array.isArray(data.auditLog)
    ? data.auditLog.map((entry: DocumentData) => ({
        editedBy: String(entry.editedBy || ''),
        editedAt: toIsoOrNull(entry.editedAt) || '',
        previousTimestamp: toIsoOrNull(entry.previousTimestamp) || '',
        newTimestamp: toIsoOrNull(entry.newTimestamp) || '',
        reason: String(entry.reason || ''),
      }))
    : [];

  return {
    id,
    clientPunchId: String(data.clientPunchId || id),
    companyId: String(data.companyId || ''),
    branchId: String(data.branchId || ''),
    branchName: String(data.branchName || ''),
    employeeId: String(data.employeeId || ''),
    employeeName: String(data.employeeName || ''),
    shiftId: String(data.shiftId || ''),
    type: data.type as PunchType,
    deviceTimestamp: deviceTs,
    serverTimestamp: serverTs,
    effectiveTimestamp: effectiveTs,
    offlineSync: Boolean(data.offlineSync),
    photoUrl: (data.photoUrl as string | null) ?? null,
    photoPending: Boolean(data.photoPending),
    faceMatchStatus: (data.faceMatchStatus as FaceMatchStatus) || 'PENDING',
    faceMatchDistance:
      data.faceMatchDistance !== undefined && data.faceMatchDistance !== null
        ? Number(data.faceMatchDistance)
        : null,
    flags: Array.isArray(data.flags) ? (data.flags as PunchFlag[]) : [],
    alertResolved: Boolean(data.alertResolved),
    payrollSnapshot: clonePayrollRules(data.payrollSnapshot),
    auditLog,
  };
}
