import { apiRequest } from './apiClient';
import type { EmployeeRepo } from '../../contracts';
import type { Employee } from '../../../domain/models';

export const employeeRepo: EmployeeRepo = {
  // GET /api/v1/companies/{companyId}/employees?onlyActive=true -> Employee[]
  async listByCompany(companyId, { onlyActive = false } = {}) {
    const qs = onlyActive ? '?onlyActive=true' : '';
    return apiRequest<Employee[]>(`/companies/${companyId}/employees${qs}`);
  },

  // GET /api/v1/companies/{companyId}/employees/{employeeId} -> Employee
  async getById(companyId, employeeId) {
    return apiRequest<Employee>(`/companies/${companyId}/employees/${employeeId}`);
  },

  // POST /api/v1/companies/{companyId}/employees -> Employee
  async create(companyId, employeeDTO) {
    return apiRequest<Employee>(`/companies/${companyId}/employees`, {
      method: 'POST',
      body: employeeDTO,
    });
  },

  // PATCH /api/v1/companies/{companyId}/employees/{employeeId} -> Employee
  async update(companyId, employeeId, patch) {
    return apiRequest<Employee>(`/companies/${companyId}/employees/${employeeId}`, {
      method: 'PATCH',
      body: patch,
    });
  },

  // DELETE /api/v1/companies/{companyId}/employees/{employeeId} -> 204 (conserva punches históricos)
  async remove(companyId, employeeId) {
    await apiRequest<void>(`/companies/${companyId}/employees/${employeeId}`, {
      method: 'DELETE',
    });
  },

  // POST /api/v1/companies/{companyId}/employees/bulk-payroll-rules -> 204
  async bulkUpdatePayrollRules(companyId, updates) {
    await apiRequest<void>(`/companies/${companyId}/employees/bulk-payroll-rules`, {
      method: 'POST',
      body: { updates },
    });
  },
};
