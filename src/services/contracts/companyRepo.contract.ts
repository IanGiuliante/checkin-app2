import type { Company } from '../../domain/models';

export interface CompanyUsageCounts {
  branchesCount: number;
  employeesCount: number;
}

export interface CompanyRepo {
  getAll(): Promise<Company[]>;
  getById(companyId: string): Promise<Company | null>;
  create(company: Company): Promise<Company>;
  update(companyId: string, patch: Partial<Company>): Promise<Company>;
  getUsageCounts(companyId: string): Promise<CompanyUsageCounts>;
}
