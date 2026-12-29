import { apiRequest } from './apiClient';
import type { CompanyRepo, CompanyUsageCounts } from '../../contracts';
import type { Company } from '../../../domain/models';

export const companyRepo: CompanyRepo = {
  // GET /api/v1/companies -> Company[]
  async getAll() {
    return apiRequest<Company[]>('/companies');
  },

  // GET /api/v1/companies/{companyId} -> Company
  async getById(companyId) {
    return apiRequest<Company>(`/companies/${companyId}`);
  },

  // POST /api/v1/companies -> Company
  async create(companyDTO) {
    return apiRequest<Company>('/companies', { method: 'POST', body: companyDTO });
  },

  // PATCH /api/v1/companies/{companyId} -> Company
  async update(companyId, patch) {
    return apiRequest<Company>(`/companies/${companyId}`, {
      method: 'PATCH',
      body: patch,
    });
  },

  // GET /api/v1/companies/{companyId}/usage -> { branchesCount, employeesCount } (activos + inactivos)
  async getUsageCounts(companyId) {
    return apiRequest<CompanyUsageCounts>(`/companies/${companyId}/usage`);
  },
};
