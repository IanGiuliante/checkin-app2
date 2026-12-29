import type { Punch, PunchFlag } from '../../domain/models';

export interface PunchRangeFilters {
  fromISO: string;
  toISO: string;
  branchId?: string;
  employeeId?: string;
}

export interface PendingAlertsFilters {
  fromISO?: string;
  toISO?: string;
  branchId?: string;
  employeeId?: string;
  flag?: PunchFlag | '';
}

export interface CreatePunchOptions {
  useServerEffectiveTime?: boolean;
}

export interface PunchRepo {
  createIdempotent(
    companyId: string,
    punch: Punch,
    options?: CreatePunchOptions
  ): Promise<Punch>;
  update(
    companyId: string,
    punchId: string,
    patch: Partial<Punch>
  ): Promise<Punch>;
  getByRange(companyId: string, filters: PunchRangeFilters): Promise<Punch[]>;
  getRecentByCompany(companyId: string, hoursBack?: number): Promise<Punch[]>;
  getPendingAlerts(
    companyId: string,
    filters?: PendingAlertsFilters
  ): Promise<Punch[]>;
}
