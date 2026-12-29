import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  setDoc,
} from 'firebase/firestore';
import { firebaseDb } from './firebaseApp';
import { mapHoliday } from './mappers';
import { HOLIDAY_KINDS } from '../../../domain/constants';
import type { HolidayRepo } from '../../contracts';
import type { Holiday } from '../../../domain/models';

export const holidayRepo: HolidayRepo = {
  async listGlobal() {
    const snap = await getDocs(collection(firebaseDb, 'globalHolidays'));
    return snap.docs
      .map((d) => mapHoliday(d.id, d.data(), 'global'))
      .filter((h): h is Holiday => h !== null)
      .sort((a, b) => a.date.localeCompare(b.date));
  },

  async listByCompany(companyId) {
    const [globalList, companySnap] = await Promise.all([
      this.listGlobal().catch(() => [] as Holiday[]),
      getDocs(collection(firebaseDb, 'companies', companyId, 'holidays')),
    ]);

    const companyList = companySnap.docs
      .map((d) => mapHoliday(d.id, d.data(), 'company'))
      .filter((h): h is Holiday => h !== null);

    // Combinar calendario global (SuperAdmin) + fechas especiales del cliente;
    // si la empresa definió una fecha especial sobre el mismo día, prevalece la especial.
    const byDate = new Map<string, Holiday>();
    for (const g of globalList) {
      byDate.set(g.date, g);
    }
    for (const c of companyList) {
      byDate.set(c.date, c);
    }

    return Array.from(byDate.values()).sort((a, b) =>
      a.date.localeCompare(b.date)
    );
  },

  async upsert(companyId, holidayDTO) {
    const id = holidayDTO.date || holidayDTO.id;
    const payload: Holiday = {
      id,
      companyId,
      date: id,
      name: holidayDTO.name.trim(),
      kind: holidayDTO.kind || HOLIDAY_KINDS.FERIADO,
      scope: 'company',
    };
    await setDoc(doc(firebaseDb, 'companies', companyId, 'holidays', id), payload);
    return payload;
  },

  async remove(companyId, holidayId) {
    await deleteDoc(doc(firebaseDb, 'companies', companyId, 'holidays', holidayId));
  },

  async upsertGlobal(holidayDTO) {
    const id = holidayDTO.date || holidayDTO.id;
    const payload: Holiday = {
      id,
      companyId: null,
      date: id,
      name: holidayDTO.name.trim(),
      kind: holidayDTO.kind || HOLIDAY_KINDS.FERIADO,
      scope: 'global',
    };
    await setDoc(doc(firebaseDb, 'globalHolidays', id), payload);
    return payload;
  },

  async removeGlobal(holidayId) {
    await deleteDoc(doc(firebaseDb, 'globalHolidays', holidayId));
  },
};
