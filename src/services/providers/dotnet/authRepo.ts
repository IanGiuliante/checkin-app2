import { apiRequest, tokenStore } from './apiClient';
import type { AuthRepo, CreateManagedUserParams } from '../../contracts';
import type { UserProfile } from '../../../domain/models';

const authListeners = new Set<(profile: UserProfile | null) => void>();

function notifyListeners(profile: UserProfile | null): void {
  for (const cb of authListeners) cb(profile);
}

interface LoginResponse {
  accessToken: string;
  refreshToken?: string;
  user: UserProfile;
}

/**
 * Stub Fase 2 (.NET 8 ASP.NET Core Identity + JWT).
 * Alta de cuentas `kiosk` habilitada tanto para `superadmin` como para `admin`
 * mediante POST /api/v1/companies/{companyId}/users (validando rol y empresa en backend).
 */
export const authRepo: AuthRepo = {
  // POST /api/v1/auth/login -> { accessToken, refreshToken, user: UserProfile }
  async login(email, password) {
    const res = await apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    tokenStore.setTokens(res.accessToken, res.refreshToken);
    notifyListeners(res.user);
    return res.user;
  },

  // POST /api/v1/auth/logout -> 204
  async logout() {
    try {
      await apiRequest<void>('/auth/logout', { method: 'POST' });
    } finally {
      tokenStore.clear();
      notifyListeners(null);
    }
  },

  // GET /api/v1/auth/me -> UserProfile
  async getCurrentUserProfile() {
    if (!tokenStore.getAccessToken()) return null;
    try {
      return await apiRequest<UserProfile>('/auth/me');
    } catch {
      return null;
    }
  },

  onAuthStateChanged(callback) {
    authListeners.add(callback);
    void this.getCurrentUserProfile().then(callback);
    return () => {
      authListeners.delete(callback);
    };
  },

  // POST /api/v1/auth/verify-password -> { valid: boolean }
  async reauthenticateCurrentUser(password) {
    const res = await apiRequest<{ valid: boolean }>('/auth/verify-password', {
      method: 'POST',
      body: { password },
    });
    return Boolean(res?.valid);
  },

  // POST /api/v1/companies/{companyId}/users -> UserProfile
  // (SuperAdmin puede crear admin/kiosk; Admin solo role === 'kiosk' para su propia companyId)
  async createManagedUser(payload: CreateManagedUserParams) {
    return apiRequest<UserProfile>(`/companies/${payload.companyId}/users`, {
      method: 'POST',
      body: payload,
    });
  },

  // GET /api/v1/companies/{companyId}/users -> UserProfile[]
  async listUsersByCompany(companyId) {
    return apiRequest<UserProfile[]>(`/companies/${companyId}/users`);
  },

  // PATCH /api/v1/superadmin/users/{uid}/active -> 204
  async updateUserActive(uid, active) {
    await apiRequest<void>(`/superadmin/users/${uid}/active`, {
      method: 'PATCH',
      body: { active },
    });
  },
};
