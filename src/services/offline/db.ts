import Dexie, { type Table } from 'dexie';
import type {
  Branch,
  CachedEmployee,
  Company,
  Punch,
} from '../../domain/models';

export interface QueuedPunchRecord {
  clientPunchId: string;
  companyId: string;
  punch: Punch;
  photoBlob: Blob | null;
  status: 'pending' | 'syncing' | 'failed';
  retries: number;
  lastError: string | null;
  createdAt: string;
}

export interface QueuedPunchPatchRecord {
  seq?: number;
  companyId: string;
  punchId: string;
  patch: Partial<Punch>;
  createdAt: string;
}

export interface KioskMetaRecord {
  key: 'company' | 'branch' | 'branches' | 'lastSyncedAt';
  value: Company | Branch | Branch[] | string;
}

/**
 * Base IndexedDB (Dexie) tipada y completamente agnóstica del backend.
 */
class CheckInOfflineDB extends Dexie {
  punchQueue!: Table<QueuedPunchRecord, string>;
  punchPatchQueue!: Table<QueuedPunchPatchRecord, number>;
  kioskMeta!: Table<KioskMetaRecord, string>;
  cachedEmployees!: Table<CachedEmployee, string>;
  cachedPunches!: Table<Punch, string>;

  constructor() {
    super('CheckInKioscoOfflineDB');
    this.version(1).stores({
      punchQueue: 'clientPunchId, companyId, status, createdAt',
      punchPatchQueue: '++seq, companyId, punchId, createdAt',
      kioskMeta: 'key',
      cachedEmployees: 'id, companyId, defaultBranchId, active',
      cachedPunches: 'id, companyId, employeeId, shiftId, type, effectiveTimestamp',
    });
  }
}

export const offlineDb = new CheckInOfflineDB();
