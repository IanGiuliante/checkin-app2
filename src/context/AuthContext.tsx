import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { authRepo, companyRepo } from '../services';
import { ROLES } from '../domain/constants';
import type { Company, UserProfile } from '../domain/models';
import { loadKioskOfflineSnapshot } from '../services/offline/syncWorker';

export interface AuthContextValue {
  user: UserProfile | null;
  company: Company | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshCompany: () => Promise<Company | null>;
  reauthenticate: (password: string) => Promise<boolean>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);

  const loadCompanyForUser = useCallback(async (profile: UserProfile | null) => {
    if (!profile || profile.role === ROLES.SUPERADMIN || !profile.companyId) {
      setCompany(null);
      return null;
    }

    try {
      const comp = await companyRepo.getById(profile.companyId);
      setCompany(comp);
      return comp;
    } catch {
      if (profile.role === ROLES.KIOSK) {
        const snapshot = await loadKioskOfflineSnapshot();
        if (snapshot?.company) {
          setCompany(snapshot.company);
          return snapshot.company;
        }
      }
      setCompany(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = authRepo.onAuthStateChanged(async (profile) => {
      if (!active) return;
      setUser(profile);
      await loadCompanyForUser(profile);
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadCompanyForUser]);

  const login = useCallback(
    async (email: string, password: string) => {
      const profile = await authRepo.login(email, password);
      setUser(profile);
      await loadCompanyForUser(profile);
      return profile;
    },
    [loadCompanyForUser]
  );

  const logout = useCallback(async () => {
    await authRepo.logout();
    setUser(null);
    setCompany(null);
  }, []);

  const refreshCompany = useCallback(async () => {
    if (user) {
      return loadCompanyForUser(user);
    }
    return null;
  }, [user, loadCompanyForUser]);

  return (
    <AuthContext.Provider
      value={{
        user,
        company,
        loading,
        login,
        logout,
        refreshCompany,
        reauthenticate: authRepo.reauthenticateCurrentUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  }
  return ctx;
}
