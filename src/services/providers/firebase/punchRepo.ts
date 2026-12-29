import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { firebaseDb } from './firebaseApp';
import { mapPunch } from './mappers';
import { nowTucumanISO, toTucumanISO } from '../../../utils/timezone';
import { hasAlertTriggeringFlag } from '../../../domain/constants';
import type { PunchRepo } from '../../contracts';
import type { Punch } from '../../../domain/models';

function isoToTimestamp(iso: string): Timestamp {
  return Timestamp.fromDate(new Date(iso));
}

export const punchRepo: PunchRepo = {
  /**
   * Crea (o reintenta idempotentemente) un fichaje usando `clientPunchId` como ID de documento.
   *
   * Regla cerrada Online vs Offline:
   * - Online (`offlineSync === false` y sin edición manual): `effectiveTimestamp = serverTimestamp()`
   *   (inmune a manipulación del reloj de la tablet, validado en firestore.rules).
   * - Offline (`offlineSync === true`) o cierre manual de Admin: `effectiveTimestamp = Timestamp(deviceTimestamp/effectiveTimestamp)`.
   *
   * En Firestore `effectiveTimestamp` se persiste SIEMPRE como `Timestamp` para garantizar orden y rangos
   * homogéneos, y `mapPunch()` lo convierte a ISO-8601 Tucumán al salir del repositorio.
   */
  async createIdempotent(companyId, punchDTO, options = {}) {
    const docId = punchDTO.clientPunchId || punchDTO.id;
    const ref = doc(firebaseDb, 'companies', companyId, 'punches', docId);

    const useServerEffectiveTime =
      options.useServerEffectiveTime ??
      (!punchDTO.offlineSync && (punchDTO.auditLog?.length ?? 0) === 0);

    const fallbackIso =
      punchDTO.effectiveTimestamp || punchDTO.deviceTimestamp || nowTucumanISO();

    const payload: DocumentData = {
      ...punchDTO,
      id: docId,
      clientPunchId: docId,
      companyId,
      serverTimestamp: serverTimestamp(),
      effectiveTimestamp: useServerEffectiveTime
        ? serverTimestamp()
        : isoToTimestamp(fallbackIso),
    };

    await setDoc(ref, payload, { merge: true });
    const saved = await getDoc(ref);
    const mapped = mapPunch(saved.id, saved.data());
    if (!mapped) throw new Error('Error leyendo fichaje guardado.');
    return mapped;
  },

  async update(companyId, punchId, patch) {
    const ref = doc(firebaseDb, 'companies', companyId, 'punches', punchId);
    const firestorePatch: DocumentData = { ...patch };
    if (typeof patch.effectiveTimestamp === 'string' && patch.effectiveTimestamp) {
      firestorePatch.effectiveTimestamp = isoToTimestamp(patch.effectiveTimestamp);
    }
    await updateDoc(ref, firestorePatch);
    const saved = await getDoc(ref);
    const mapped = mapPunch(saved.id, saved.data());
    if (!mapped) throw new Error('Fichaje no encontrado tras actualizar.');
    return mapped;
  },

  async getByRange(companyId, { fromISO, toISO, branchId = '', employeeId = '' }) {
    const colRef = collection(firebaseDb, 'companies', companyId, 'punches');
    const q = query(
      colRef,
      where('effectiveTimestamp', '>=', isoToTimestamp(fromISO)),
      where('effectiveTimestamp', '<=', isoToTimestamp(toISO)),
      orderBy('effectiveTimestamp', 'desc')
    );
    const snap = await getDocs(q);
    let results = snap.docs
      .map((d) => mapPunch(d.id, d.data()))
      .filter((p): p is Punch => p !== null);

    if (branchId) {
      results = results.filter((p) => p.branchId === branchId);
    }
    if (employeeId) {
      results = results.filter((p) => p.employeeId === employeeId);
    }
    return results;
  },

  async getRecentByCompany(companyId, hoursBack = 24) {
    const fromDate = new Date(Date.now() - hoursBack * 60 * 60 * 1000);
    const fromISO = toTucumanISO(fromDate);
    const colRef = collection(firebaseDb, 'companies', companyId, 'punches');
    const q = query(
      colRef,
      where('effectiveTimestamp', '>=', isoToTimestamp(fromISO)),
      orderBy('effectiveTimestamp', 'desc')
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapPunch(d.id, d.data()))
      .filter((p): p is Punch => p !== null);
  },

  async getPendingAlerts(
    companyId,
    { fromISO = '', toISO = '', branchId = '', employeeId = '', flag = '' } = {}
  ) {
    const colRef = collection(firebaseDb, 'companies', companyId, 'punches');
    const q = query(colRef, where('alertResolved', '==', false));
    const snap = await getDocs(q);

    // Regla cerrada: solo los flags disparadores de alerta abren alerta pendiente
    // (EARLY_IN y LATE_OUT son solo etiquetas informativas)
    let results = snap.docs
      .map((d) => mapPunch(d.id, d.data()))
      .filter((p): p is Punch => p !== null && hasAlertTriggeringFlag(p.flags));

    if (fromISO) results = results.filter((p) => p.effectiveTimestamp >= fromISO);
    if (toISO) results = results.filter((p) => p.effectiveTimestamp <= toISO);
    if (branchId) results = results.filter((p) => p.branchId === branchId);
    if (employeeId) results = results.filter((p) => p.employeeId === employeeId);
    if (flag) results = results.filter((p) => p.flags.includes(flag));

    results.sort((a, b) => b.effectiveTimestamp.localeCompare(a.effectiveTimestamp));
    return results;
  },
};
