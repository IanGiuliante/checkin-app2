import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged as fbOnAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { firebaseAuth, firebaseDb, withSecondaryAuth } from './firebaseApp';
import { mapUserProfile } from './mappers';
import type { AuthRepo, CreateManagedUserParams } from '../../contracts';
import type { UserProfile } from '../../../domain/models';

async function fetchProfileByUid(uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(firebaseDb, 'users', uid));
  if (!snap.exists()) return null;
  return mapUserProfile(snap.id, snap.data());
}

export const authRepo: AuthRepo = {
  async login(email, password) {
    const cred = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
    const profile = await fetchProfileByUid(cred.user.uid);
    if (!profile) {
      await signOut(firebaseAuth);
      throw new Error('Tu usuario no tiene un perfil asignado en la plataforma.');
    }
    if (!profile.active) {
      await signOut(firebaseAuth);
      throw new Error('Tu cuenta de usuario se encuentra desactivada.');
    }
    return profile;
  },

  async logout() {
    await signOut(firebaseAuth);
  },

  async getCurrentUserProfile() {
    const user = firebaseAuth.currentUser;
    if (!user) return null;
    return fetchProfileByUid(user.uid);
  },

  onAuthStateChanged(callback) {
    return fbOnAuthStateChanged(firebaseAuth, async (user) => {
      if (!user) {
        callback(null);
        return;
      }
      try {
        const profile = await fetchProfileByUid(user.uid);
        callback(profile);
      } catch (err) {
        console.error('Error cargando perfil de usuario:', err);
        callback(null);
      }
    });
  },

  async reauthenticateCurrentUser(password) {
    const user = firebaseAuth.currentUser;
    if (!user || !user.email) return false;
    try {
      const credential = EmailAuthProvider.credential(user.email, password);
      await reauthenticateWithCredential(user, credential);
      return true;
    } catch {
      return false;
    }
  },

  async createManagedUser({
    email,
    password,
    displayName,
    role,
    companyId,
    branchId = null,
  }: CreateManagedUserParams) {
    const normalizedEmail = email.trim().toLowerCase();

    const newUid = await withSecondaryAuth(async (secondaryAuth) => {
      const cred = await createUserWithEmailAndPassword(
        secondaryAuth,
        normalizedEmail,
        password
      );
      return cred.user.uid;
    });

    const profileData: UserProfile = {
      id: newUid,
      email: normalizedEmail,
      displayName: displayName.trim(),
      role,
      companyId: companyId ?? null,
      branchId: role === 'kiosk' ? branchId ?? null : null,
      active: true,
    };

    await setDoc(doc(firebaseDb, 'users', newUid), profileData);

    // Vincular cuenta Kiosco en la sucursal (habilitado para SuperAdmin y Admin)
    if (role === 'kiosk' && companyId && branchId) {
      await updateDoc(doc(firebaseDb, 'companies', companyId, 'branches', branchId), {
        kioskUid: newUid,
        kioskEmail: normalizedEmail,
      });
    }

    return profileData;
  },

  async listUsersByCompany(companyId) {
    const q = query(
      collection(firebaseDb, 'users'),
      where('companyId', '==', companyId)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapUserProfile(d.id, d.data()))
      .filter((u): u is UserProfile => u !== null);
  },

  async updateUserActive(uid, active) {
    await updateDoc(doc(firebaseDb, 'users', uid), { active: Boolean(active) });
  },
};
