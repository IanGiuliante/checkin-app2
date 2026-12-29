import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { firebaseDb } from './firebaseApp';
import { mapCompany } from './mappers';
import { nowTucumanISO } from '../../../utils/timezone';
import type { CompanyRepo } from '../../contracts';
import type { Company } from '../../../domain/models';

export const companyRepo: CompanyRepo = {
  async getAll() {
    const snap = await getDocs(collection(firebaseDb, 'companies'));
    return snap.docs
      .map((d) => mapCompany(d.id, d.data()))
      .filter((c): c is Company => c !== null)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  },

  async getById(companyId) {
    if (!companyId) return null;
    const snap = await getDoc(doc(firebaseDb, 'companies', companyId));
    if (!snap.exists()) return null;
    return mapCompany(snap.id, snap.data());
  },

  async create(companyDTO) {
    const payload: Company = {
      ...companyDTO,
      id: companyDTO.id,
      createdAt: companyDTO.createdAt || nowTucumanISO(),
    };
    await setDoc(doc(firebaseDb, 'companies', payload.id), payload);
    return payload;
  },

  async update(companyId, patch) {
    const ref = doc(firebaseDb, 'companies', companyId);
    await updateDoc(ref, patch);
    const snap = await getDoc(ref);
    const mapped = mapCompany(snap.id, snap.data());
    if (!mapped) throw new Error('Empresa no encontrada tras actualizar.');
    return mapped;
  },

  async getUsageCounts(companyId) {
    // Los cupos cuentan TODOS los registros creados (activos + inactivos)
    const [branchesSnap, employeesSnap] = await Promise.all([
      getCountFromServer(collection(firebaseDb, 'companies', companyId, 'branches')),
      getCountFromServer(collection(firebaseDb, 'companies', companyId, 'employees')),
    ]);
    return {
      branchesCount: branchesSnap.data().count,
      employeesCount: employeesSnap.data().count,
    };
  },
};
