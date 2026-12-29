/**
 * Punto único de exportación (Service Factory) controlado por `VITE_BACKEND_PROVIDER`.
 * Todos los componentes, hooks, contextos y workers importan EXCLUSIVAMENTE desde aquí.
 */
import { firebaseServices } from './providers/firebase';
import { dotnetServices } from './providers/dotnet';
import type { BackendServices } from './contracts';

export const BACKEND_PROVIDER: 'firebase' | 'dotnet' =
  (import.meta.env.VITE_BACKEND_PROVIDER || 'firebase').toLowerCase() === 'dotnet'
    ? 'dotnet'
    : 'firebase';

const provider: BackendServices =
  BACKEND_PROVIDER === 'dotnet' ? dotnetServices : firebaseServices;

export const authRepo = provider.authRepo;
export const companyRepo = provider.companyRepo;
export const branchRepo = provider.branchRepo;
export const employeeRepo = provider.employeeRepo;
export const punchRepo = provider.punchRepo;
export const holidayRepo = provider.holidayRepo;
export const storageRepo = provider.storageRepo;
