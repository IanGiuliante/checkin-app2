import { apiRequest } from './apiClient';
import type { BranchRepo } from '../../contracts';
import type { Branch } from '../../../domain/models';

export const branchRepo: BranchRepo = {
  // GET /api/v1/companies/{companyId}/branches -> Branch[]
  async listByCompany(companyId) {
    return apiRequest<Branch[]>(`/companies/${companyId}/branches`);
  },

  // GET /api/v1/companies/{companyId}/branches/{branchId} -> Branch
  async getById(companyId, branchId) {
    return apiRequest<Branch>(`/companies/${companyId}/branches/${branchId}`);
  },

  // POST /api/v1/companies/{companyId}/branches -> Branch
  async create(companyId, branchDTO) {
    return apiRequest<Branch>(`/companies/${companyId}/branches`, {
      method: 'POST',
      body: branchDTO,
    });
  },

  // PATCH /api/v1/companies/{companyId}/branches/{branchId} -> Branch
  async update(companyId, branchId, patch) {
    return apiRequest<Branch>(`/companies/${companyId}/branches/${branchId}`, {
      method: 'PATCH',
      body: patch,
    });
  },

  // DELETE /api/v1/companies/{companyId}/branches/{branchId} -> 204 (conserva punches históricos)
  async remove(companyId, branchId) {
    await apiRequest<void>(`/companies/${companyId}/branches/${branchId}`, {
      method: 'DELETE',
    });
  },

  // POST /api/v1/companies/{companyId}/branches/{branchId}/heartbeat -> { lastSeen: ISO }
  async updateHeartbeat(companyId, branchId) {
    const res = await apiRequest<{ lastSeen: string }>(
      `/companies/${companyId}/branches/${branchId}/heartbeat`,
      { method: 'POST' }
    );
    return res.lastSeen;
  },
};
