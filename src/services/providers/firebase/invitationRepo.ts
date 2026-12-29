import { createUserWithEmailAndPassword } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { firebaseAuth, firebaseDb } from './firebaseApp';
import { mapInvitation } from './mappers';
import type { InvitationRepo } from '../../contracts';
import {
  DEFAULT_FACE_MATCH_THRESHOLD,
  DEFAULT_ORPHAN_SHIFT_HOURS,
  DEFAULT_TIMEZONE,
  ROLES,
} from '../../../domain/constants';
import {
  createCompanyDTO,
  generateId,
  type Invitation,
  type UserProfile,
} from '../../../domain/models';
import { nowTucumanISO } from '../../../utils/timezone';

export const invitationRepo: InvitationRepo = {
  async listAll() {
    const snap = await getDocs(collection(firebaseDb, 'invitations'));
    return snap.docs
      .map((d) => mapInvitation(d.id, d.data()))
      .filter((inv): inv is Invitation => inv !== null)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  },

  async getByToken(token) {
    const cleanToken = token.trim();
    if (!cleanToken) return null;
    const snap = await getDoc(doc(firebaseDb, 'invitations', cleanToken));
    if (!snap.exists()) return null;
    return mapInvitation(snap.id, snap.data());
  },

  async create(invitationDTO) {
    const createdAtISO = invitationDTO.createdAt || nowTucumanISO();
    const expiresDate = new Date(invitationDTO.expiresAt);
    const firestorePayload = {
      ...invitationDTO,
      id: invitationDTO.token,
      createdAt: createdAtISO,
      // Guardar expiresAt como Timestamp para validación server-side (request.time <= expiresAt) en firestore.rules
      expiresAt: Number.isNaN(expiresDate.getTime())
        ? invitationDTO.expiresAt
        : Timestamp.fromDate(expiresDate),
    };
    await setDoc(doc(firebaseDb, 'invitations', invitationDTO.token), firestorePayload);
    return {
      ...invitationDTO,
      id: invitationDTO.token,
      createdAt: createdAtISO,
    };
  },

  async revoke(token) {
    await updateDoc(doc(firebaseDb, 'invitations', token), {
      status: 'revoked',
    });
  },

  async remove(token) {
    await deleteDoc(doc(firebaseDb, 'invitations', token));
  },

  async completeOnboarding({
    token,
    businessName,
    adminName,
    email,
    password,
    defaults,
  }) {
    const cleanToken = token.trim();
    const invite = await this.getByToken(cleanToken);
    if (!invite) {
      throw new Error('La invitación no existe o fue eliminada.');
    }
    if (invite.status !== 'pending') {
      throw new Error('Esta invitación ya fue utilizada o revocada.');
    }
    if (
      invite.expiresAt &&
      new Date(invite.expiresAt).getTime() < Date.now()
    ) {
      throw new Error('Esta invitación se encuentra vencida.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const cred = await createUserWithEmailAndPassword(
      firebaseAuth,
      normalizedEmail,
      password
    );
    const uid = cred.user.uid;
    const nowISO = nowTucumanISO();
    const companyId = generateId();

    const company = createCompanyDTO({
      id: companyId,
      name: businessName.trim(),
      active: true,
      plan: {
        maxBranches: invite.plan.maxBranches,
        maxEmployees: invite.plan.maxEmployees,
      },
      timezone: defaults?.timezone || DEFAULT_TIMEZONE,
      faceMatchThreshold:
        defaults?.faceMatchThreshold ?? DEFAULT_FACE_MATCH_THRESHOLD,
      orphanShiftHours:
        defaults?.orphanShiftHours ?? DEFAULT_ORPHAN_SHIFT_HOURS,
      createdAt: nowISO,
      invitationToken: cleanToken,
    });

    const user: UserProfile = {
      id: uid,
      email: normalizedEmail,
      displayName: adminName.trim(),
      role: ROLES.ADMIN,
      companyId,
      branchId: null,
      active: true,
    };

    try {
      const batch = writeBatch(firebaseDb);
      batch.update(doc(firebaseDb, 'invitations', cleanToken), {
        status: 'used',
        usedAt: nowISO,
        usedByUid: uid,
        createdCompanyId: companyId,
      });
      batch.set(doc(firebaseDb, 'companies', companyId), company);
      batch.set(doc(firebaseDb, 'users', uid), user);
      await batch.commit();

      return { user, company };
    } catch (err) {
      // Revertir cuenta Auth creada si falló el writeBatch (evita cuentas huérfanas)
      try {
        await cred.user.delete();
      } catch {
        // Ignorar si no se pudo eliminar
      }
      throw err;
    }
  },
};
