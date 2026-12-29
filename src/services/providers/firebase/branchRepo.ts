import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { firebaseDb } from './firebaseApp';
import { mapBranch } from './mappers';
import { nowTucumanISO } from '../../../utils/timezone';
import type { BranchRepo } from '../../contracts';
import type { Branch } from '../../../domain/models';

export const branchRepo: BranchRepo = {
  async listByCompany(companyId) {
    const snap = await getDocs(
      collection(firebaseDb, 'companies', companyId, 'branches')
    );
    return snap.docs
      .map((d) => mapBranch(d.id, d.data()))
      .filter((b): b is Branch => b !== null)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  },

  async getById(companyId, branchId) {
    if (!companyId || !branchId) return null;
    const snap = await getDoc(
      doc(firebaseDb, 'companies', companyId, 'branches', branchId)
    );
    if (!snap.exists()) return null;
    return mapBranch(snap.id, snap.data());
  },

  async create(companyId, branchDTO) {
    const payload: Branch = {
      ...branchDTO,
      id: branchDTO.id,
      companyId,
    };
    await setDoc(
      doc(firebaseDb, 'companies', companyId, 'branches', payload.id),
      payload
    );
    return payload;
  },

  async update(companyId, branchId, patch) {
    const ref = doc(firebaseDb, 'companies', companyId, 'branches', branchId);
    await updateDoc(ref, { ...patch, companyId });
    const snap = await getDoc(ref);
    const mapped = mapBranch(snap.id, snap.data());
    if (!mapped) throw new Error('Sucursal no encontrada tras actualizar.');
    return mapped;
  },

  async remove(companyId, branchId) {
    // Eliminación física para liberar cupo del plan; los fichajes históricos se conservan intactos
    await deleteDoc(doc(firebaseDb, 'companies', companyId, 'branches', branchId));
  },

  async updateHeartbeat(companyId, branchId) {
    const nowISO = nowTucumanISO();
    const ref = doc(firebaseDb, 'companies', companyId, 'branches', branchId);
    await updateDoc(ref, { lastSeen: nowISO });
    return nowISO;
  },
};
