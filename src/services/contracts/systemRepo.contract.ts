import type { Branch, Company } from '../../domain/models';

export interface SystemHealthCheck {
  provider: 'firebase' | 'dotnet';
  authOk: boolean;
  databaseOk: boolean;
  databaseLatencyMs: number | null;
  checkedAt: string; // ISO-8601
  targetLabel: string;
  errorMessage?: string;
}

export interface GlobalBranchTerminal {
  company: Company;
  branch: Branch;
}

export interface SystemRepo {
  checkHealth(): Promise<SystemHealthCheck>;
  listAllTerminals(companies: readonly Company[]): Promise<GlobalBranchTerminal[]>;
}
