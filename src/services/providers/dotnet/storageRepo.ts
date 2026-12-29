import { apiRequest } from './apiClient';
import type { StorageRepo } from '../../contracts';

/**
 * Stub Fase 2 (.NET 8 + Cloudflare R2).
 * Mantiene el mismo contrato `StorageRepo` incluyendo `resolvePhotoUrl`.
 */
export const storageRepo: StorageRepo = {
  // POST /api/v1/companies/{companyId}/storage/employees/{employeeId} -> { url: string }
  async uploadEmployeePhoto(companyId, employeeId, blob) {
    const formData = new FormData();
    formData.append('file', blob, `${employeeId}.jpg`);
    const res = await apiRequest<{ url: string }>(
      `/companies/${companyId}/storage/employees/${employeeId}`,
      { method: 'POST', body: formData, isFormData: true }
    );
    return res.url;
  },

  // POST /api/v1/companies/{companyId}/storage/punches/{punchId} -> { url: string }
  async uploadPunchPhoto(companyId, punchId, blob) {
    const formData = new FormData();
    formData.append('file', blob, `${punchId}.jpg`);
    const res = await apiRequest<{ url: string }>(
      `/companies/${companyId}/storage/punches/${punchId}`,
      { method: 'POST', body: formData, isFormData: true }
    );
    return res.url;
  },

  async resolvePhotoUrl(_companyId, photoUrl) {
    if (!photoUrl) return null;
    return photoUrl;
  },
};
