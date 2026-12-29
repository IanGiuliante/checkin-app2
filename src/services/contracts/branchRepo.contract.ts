import type { Branch } from '../../domain/models';

export interface BranchRepo {
  listByCompany(companyId: string): Promise<Branch[]>;
  getById(companyId: string, branchId: string): Promise<Branch | null>;
  create(companyId: string, branch: Branch): Promise<Branch>;
  update(companyId: string, branchId: string, patch: Partial<Branch>): Promise<Branch>;
  remove(companyId: string, branchId: string): Promise<void>;
  updateHeartbeat(companyId: string, branchId: string): Promise<string>;
}
