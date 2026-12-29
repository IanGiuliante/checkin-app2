import type { Employee, PayrollRules } from '../../domain/models';

export interface BulkPayrollRuleUpdate {
  employeeId: string;
  payrollRules: PayrollRules;
}

export interface EmployeeRepo {
  listByCompany(
    companyId: string,
    options?: { onlyActive?: boolean }
  ): Promise<Employee[]>;
  getById(companyId: string, employeeId: string): Promise<Employee | null>;
  create(companyId: string, employee: Employee): Promise<Employee>;
  update(
    companyId: string,
    employeeId: string,
    patch: Partial<Employee>
  ): Promise<Employee>;
  remove(companyId: string, employeeId: string): Promise<void>;
  bulkUpdatePayrollRules(
    companyId: string,
    updates: BulkPayrollRuleUpdate[]
  ): Promise<void>;
}
