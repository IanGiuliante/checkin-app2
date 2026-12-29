import { apiRequest } from './apiClient';
import type { PunchRepo } from '../../contracts';
import type { Punch } from '../../../domain/models';

export const punchRepo: PunchRepo = {
  // PUT /api/v1/companies/{companyId}/punches/{clientPunchId} (idempotente) -> Punch
  // Online (offlineSync=false): el backend .NET asigna effectiveTimestamp = serverTimestamp
  // Offline (offlineSync=true): el backend .NET conserva effectiveTimestamp = deviceTimestamp + flag OFFLINE_SYNC
  async createIdempotent(companyId, punchDTO) {
    const id = punchDTO.clientPunchId || punchDTO.id;
    return apiRequest<Punch>(`/companies/${companyId}/punches/${id}`, {
      method: 'PUT',
      body: punchDTO,
    });
  },

  // PATCH /api/v1/companies/{companyId}/punches/{punchId} -> Punch
  async update(companyId, punchId, patch) {
    return apiRequest<Punch>(`/companies/${companyId}/punches/${punchId}`, {
      method: 'PATCH',
      body: patch,
    });
  },

  // GET /api/v1/companies/{companyId}/punches?from=...&to=...&branchId=...&employeeId=...
  async getByRange(companyId, { fromISO, toISO, branchId = '', employeeId = '' }) {
    const params = new URLSearchParams({ from: fromISO, to: toISO });
    if (branchId) params.set('branchId', branchId);
    if (employeeId) params.set('employeeId', employeeId);
    return apiRequest<Punch[]>(
      `/companies/${companyId}/punches?${params.toString()}`
    );
  },

  // GET /api/v1/companies/{companyId}/punches/recent?hoursBack=24
  async getRecentByCompany(companyId, hoursBack = 24) {
    return apiRequest<Punch[]>(
      `/companies/${companyId}/punches/recent?hoursBack=${hoursBack}`
    );
  },

  // GET /api/v1/companies/{companyId}/punches/alerts?from=...&to=...&branchId=...&employeeId=...&flag=...
  async getPendingAlerts(companyId, filters = {}) {
    const params = new URLSearchParams();
    if (filters.fromISO) params.set('from', filters.fromISO);
    if (filters.toISO) params.set('to', filters.toISO);
    if (filters.branchId) params.set('branchId', filters.branchId);
    if (filters.employeeId) params.set('employeeId', filters.employeeId);
    if (filters.flag) params.set('flag', filters.flag);
    return apiRequest<Punch[]>(
      `/companies/${companyId}/punches/alerts?${params.toString()}`
    );
  },
};
