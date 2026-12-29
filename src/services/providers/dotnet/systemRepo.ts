import { apiRequest } from './apiClient';
import type { GlobalBranchTerminal, SystemRepo } from '../../contracts';
import { nowTucumanISO } from '../../../utils/timezone';

export const systemRepo: SystemRepo = {
  async checkHealth() {
    const start = performance.now();
    const apiBase =
      import.meta.env.VITE_DOTNET_API_URL || 'http://localhost:5000/api/v1';
    try {
      await apiRequest<{ ok: boolean }>('/health');
      const latency = Math.round(performance.now() - start);
      return {
        provider: 'dotnet',
        authOk: true,
        databaseOk: true,
        databaseLatencyMs: latency,
        checkedAt: nowTucumanISO(),
        targetLabel: `ASP.NET Core API (${apiBase})`,
      };
    } catch (err) {
      return {
        provider: 'dotnet',
        authOk: false,
        databaseOk: false,
        databaseLatencyMs: null,
        checkedAt: nowTucumanISO(),
        targetLabel: `ASP.NET Core API (${apiBase})`,
        errorMessage:
          err instanceof Error ? err.message : 'Error consultando /health',
      };
    }
  },

  async listAllTerminals() {
    return apiRequest<GlobalBranchTerminal[]>('/superadmin/terminals');
  },
};
