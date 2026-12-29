import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { firebaseDb } from './firebaseApp';
import { mapEmployee } from './mappers';
import type { EmployeeRepo } from '../../contracts';
import type { Employee } from '../../../domain/models';

export const employeeRepo: EmployeeRepo = {
  async listByCompany(companyId, { onlyActive = false } = {}) {
    const colRef = collection(firebaseDb, 'companies', companyId, 'employees');
    const q = onlyActive ? query(colRef, where('active', '==', true)) : colRef;
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapEmployee(d.id, d.data()))
      .filter((e): e is Employee => e !== null)
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));
  },

  async getById(companyId, employeeId) {
    const snap = await getDoc(
      doc(firebaseDb, 'companies', companyId, 'employees', employeeId)
    );
    if (!snap.exists()) return null;
    return mapEmployee(snap.id, snap.data());
  },

  async create(companyId, employeeDTO) {
    const payload: Employee = {
      ...employeeDTO,
      id: employeeDTO.id,
      companyId,
    };
    await setDoc(
      doc(firebaseDb, 'companies', companyId, 'employees', payload.id),
      payload
    );
    return payload;
  },

  async update(companyId, employeeId, patch) {
    const ref = doc(firebaseDb, 'companies', companyId, 'employees', employeeId);
    await updateDoc(ref, { ...patch, companyId });
    const snap = await getDoc(ref);
    const mapped = mapEmployee(snap.id, snap.data());
    if (!mapped) throw new Error('Empleado no encontrado tras actualizar.');
    return mapped;
  },

  async remove(companyId, employeeId) {
    // Eliminación física para liberar cupo del plan; los fichajes históricos se conservan intactos
    await deleteDoc(doc(firebaseDb, 'companies', companyId, 'employees', employeeId));
  },

  async bulkUpdatePayrollRules(companyId, updates = []) {
    const chunkSize = 400;
    for (let i = 0; i < updates.length; i += chunkSize) {
      const chunk = updates.slice(i, i + chunkSize);
      const batch = writeBatch(firebaseDb);
      for (const item of chunk) {
        const ref = doc(
          firebaseDb,
          'companies',
          companyId,
          'employees',
          item.employeeId
        );
        batch.update(ref, { payrollRules: item.payrollRules });
      }
      await batch.commit();
    }
  },
};
