import { authRepo } from './authRepo';
import { companyRepo } from './companyRepo';
import { branchRepo } from './branchRepo';
import { employeeRepo } from './employeeRepo';
import { punchRepo } from './punchRepo';
import { holidayRepo } from './holidayRepo';
import { storageRepo } from './storageRepo';
import type { BackendServices } from '../../contracts';

export const dotnetServices: BackendServices = {
  authRepo,
  companyRepo,
  branchRepo,
  employeeRepo,
  punchRepo,
  holidayRepo,
  storageRepo,
};

export {
  authRepo,
  companyRepo,
  branchRepo,
  employeeRepo,
  punchRepo,
  holidayRepo,
  storageRepo,
};
