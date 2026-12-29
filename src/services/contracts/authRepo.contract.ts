import type { UserProfile } from '../../domain/models';

export interface CreateManagedUserParams {
  email: string;
  password: string;
  displayName: string;
  role: 'admin' | 'kiosk';
  companyId: string;
  branchId?: string | null;
}

export interface AuthRepo {
  login(email: string, password: string): Promise<UserProfile>;
  logout(): Promise<void>;
  getCurrentUserProfile(): Promise<UserProfile | null>;
  onAuthStateChanged(callback: (profile: UserProfile | null) => void): () => void;
  reauthenticateCurrentUser(password: string): Promise<boolean>;
  createManagedUser(params: CreateManagedUserParams): Promise<UserProfile>;
  listUsersByCompany(companyId: string): Promise<UserProfile[]>;
  updateUserActive(uid: string, active: boolean): Promise<void>;
}
