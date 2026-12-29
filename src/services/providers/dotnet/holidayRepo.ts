import { apiRequest } from './apiClient';
import type { HolidayRepo } from '../../contracts';
import type { Holiday } from '../../../domain/models';

export const holidayRepo: HolidayRepo = {
  // GET /api/v1/holidays/global -> Holiday[]
  async listGlobal() {
    return apiRequest<Holiday[]>('/holidays/global');
  },

  // GET /api/v1/companies/{companyId}/holidays -> Holiday[] (incluye globales + especiales)
  async listByCompany(companyId) {
    return apiRequest<Holiday[]>(`/companies/${companyId}/holidays`);
  },

  // PUT /api/v1/companies/{companyId}/holidays/{date} -> Holiday
  async upsert(companyId, holidayDTO) {
    const id = holidayDTO.date || holidayDTO.id;
    return apiRequest<Holiday>(`/companies/${companyId}/holidays/${id}`, {
      method: 'PUT',
      body: holidayDTO,
    });
  },

  // DELETE /api/v1/companies/{companyId}/holidays/{holidayId} -> 204
  async remove(companyId, holidayId) {
    await apiRequest<void>(`/companies/${companyId}/holidays/${holidayId}`, {
      method: 'DELETE',
    });
  },

  // PUT /api/v1/holidays/global/{date} -> Holiday
  async upsertGlobal(holidayDTO) {
    const id = holidayDTO.date || holidayDTO.id;
    return apiRequest<Holiday>(`/holidays/global/${id}`, {
      method: 'PUT',
      body: holidayDTO,
    });
  },

  // DELETE /api/v1/holidays/global/{holidayId} -> 204
  async removeGlobal(holidayId) {
    await apiRequest<void>(`/holidays/global/${holidayId}`, {
      method: 'DELETE',
    });
  },
};
