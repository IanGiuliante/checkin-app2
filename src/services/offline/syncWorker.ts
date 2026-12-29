import { offlineDb } from './db';
import { punchRepo, storageRepo } from '../index';
import { PUNCH_FLAGS } from '../../domain/constants';
import { blobToDataURL } from '../../utils/imageUtils';
import type {
  Branch,
  CachedEmployee,
  Company,
  Employee,
  Punch,
  PunchFlag,
} from '../../domain/models';

export interface SyncStatusState {
  pendingCount: number;
  queuedPunches: number;
  queuedPatches: number;
  isSyncing: boolean;
  online: boolean;
}

let isSyncing = false;
let syncAgainRequested = false;
let inFlightPunchId: string | null = null;
let autoSyncStarted = false;
let periodicTimer: number | null = null;
const listeners = new Set<(state: SyncStatusState) => void>();

function isBrowserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

async function emitStatus(extra: Partial<SyncStatusState> = {}): Promise<SyncStatusState> {
  const [queued, patches] = await Promise.all([
    offlineDb.punchQueue.count(),
    offlineDb.punchPatchQueue.count(),
  ]);
  const state: SyncStatusState = {
    pendingCount: queued + patches,
    queuedPunches: queued,
    queuedPatches: patches,
    isSyncing,
    online: isBrowserOnline(),
    ...extra,
  };
  for (const cb of listeners) {
    try {
      cb(state);
    } catch {
      // Ignorar errores de suscriptores UI
    }
  }
  return state;
}

export function subscribeSyncStatus(
  callback: (state: SyncStatusState) => void
): () => void {
  listeners.add(callback);
  void emitStatus();
  return () => {
    listeners.delete(callback);
  };
}

export async function getPendingQueueCount(): Promise<number> {
  const [queued, patches] = await Promise.all([
    offlineDb.punchQueue.count(),
    offlineDb.punchPatchQueue.count(),
  ]);
  return queued + patches;
}

function mergeFlags(
  existing?: readonly PunchFlag[],
  incoming?: readonly PunchFlag[]
): PunchFlag[] {
  return Array.from(new Set<PunchFlag>([...(existing || []), ...(incoming || [])]));
}

/**
 * Encola un fichaje + Blob de foto en Dexie inmediatamente y actualiza el caché local.
 * Regla cerrada Online vs Offline:
 * - Si está offline al fichar: `offlineSync = true`, `effectiveTimestamp = deviceTimestamp`,
 *   agrega flag `OFFLINE_SYNC` y deja `alertResolved = false` para revisión del Admin.
 * - Si está online: `offlineSync = false` y al subir inmediatamente el servidor fija
 *   `effectiveTimestamp = serverTimestamp` (inmune a reloj alterado de la tablet).
 */
export async function enqueuePunch({
  companyId,
  punch,
  photoBlob = null,
}: {
  companyId: string;
  punch: Punch;
  photoBlob?: Blob | null;
}): Promise<Punch> {
  const isOfflineNow = !isBrowserOnline();
  const isOfflinePunch = Boolean(punch.offlineSync || isOfflineNow);
  const flags = new Set<PunchFlag>(punch.flags || []);
  if (isOfflinePunch) {
    flags.add(PUNCH_FLAGS.OFFLINE_SYNC);
  }

  const enrichedPunch: Punch = {
    ...punch,
    offlineSync: isOfflinePunch,
    effectiveTimestamp: punch.deviceTimestamp,
    photoPending: Boolean(photoBlob),
    flags: Array.from(flags),
    alertResolved: false,
  };

  await offlineDb.transaction('rw', offlineDb.punchQueue, offlineDb.cachedPunches, async () => {
    await offlineDb.punchQueue.put({
      clientPunchId: enrichedPunch.clientPunchId,
      companyId,
      punch: enrichedPunch,
      photoBlob,
      status: 'pending',
      retries: 0,
      lastError: null,
      createdAt: new Date().toISOString(),
    });
    await offlineDb.cachedPunches.put(enrichedPunch);
  });

  await emitStatus();

  if (isBrowserOnline()) {
    void syncNow();
  }

  return enrichedPunch;
}

/**
 * Aplica un patch (resultado facial, marca INCOMPLETE_SHIFT, etc.) de forma libre de
 * condiciones de carrera:
 * - Si el fichaje sigue en `punchQueue` y TODAVÍA NO arrancó a subirse (`inFlightPunchId !== punchId`
 *   y `status !== 'syncing'`), parchea directamente el registro en `punchQueue`.
 * - Si el fichaje ya se subió O está actualmente en vuelo (`inFlightPunchId === punchId`),
 *   encola el patch de forma atómica en `punchPatchQueue` y dispara `syncNow()`,
 *   garantizando que el resultado facial NUNCA se pierda ni quede en `PENDING`.
 */
export async function applyPunchPatch(
  companyId: string,
  punchId: string,
  patch: Partial<Punch>
): Promise<void> {
  let mergedFlagsForPatch = patch.flags;

  const cached = await offlineDb.cachedPunches.get(punchId);
  if (cached) {
    mergedFlagsForPatch = patch.flags
      ? mergeFlags(cached.flags, patch.flags)
      : cached.flags;
    await offlineDb.cachedPunches.put({
      ...cached,
      ...patch,
      flags: mergedFlagsForPatch,
    });
  }

  const queuedItem = await offlineDb.punchQueue.get(punchId);
  const canPatchQueueDirectly =
    Boolean(queuedItem) &&
    queuedItem!.status !== 'syncing' &&
    inFlightPunchId !== punchId;

  if (canPatchQueueDirectly && queuedItem) {
    const nextFlags = patch.flags
      ? mergeFlags(queuedItem.punch.flags, patch.flags)
      : queuedItem.punch.flags;
    await offlineDb.punchQueue.update(punchId, {
      punch: {
        ...queuedItem.punch,
        ...patch,
        flags: nextFlags,
      },
    });
    await emitStatus();
    if (isBrowserOnline()) {
      void syncNow();
    }
    return;
  }

  // Encolar SIEMPRE en `punchPatchQueue` para serializar la escritura con `syncNow()`
  // (evita que un `createIdempotent` en vuelo pise el resultado facial o que `updateDoc` falle antes de crearse el doc).
  const safePatch: Partial<Punch> = {
    ...patch,
    ...(mergedFlagsForPatch ? { flags: mergedFlagsForPatch } : {}),
  };

  await offlineDb.punchPatchQueue.add({
    companyId,
    punchId,
    patch: safePatch,
    createdAt: new Date().toISOString(),
  });
  await emitStatus();

  if (isBrowserOnline()) {
    void syncNow();
  }
}

export async function syncNow(): Promise<SyncStatusState> {
  if (isSyncing) {
    // Nunca descartar llamadas concurrentes: forzar una nueva pasada apenas termine el ciclo actual
    syncAgainRequested = true;
    return emitStatus();
  }
  if (!isBrowserOnline()) {
    return emitStatus();
  }

  isSyncing = true;
  await emitStatus();

  try {
    let safetyPasses = 0;
    do {
      syncAgainRequested = false;
      safetyPasses += 1;

      // 1. Procesar cola de fichajes
      const items = await offlineDb.punchQueue.orderBy('createdAt').toArray();
      for (const item of items) {
        inFlightPunchId = item.clientPunchId;
        try {
          await offlineDb.punchQueue.update(item.clientPunchId, { status: 'syncing' });

          let latestItem = await offlineDb.punchQueue.get(item.clientPunchId);
          if (!latestItem) continue;

          let photoUrl = latestItem.punch.photoUrl || null;
          let photoPending = Boolean(latestItem.punch.photoPending);

          if (latestItem.photoBlob && !photoUrl) {
            photoUrl = await storageRepo.uploadPunchPhoto(
              latestItem.companyId,
              latestItem.clientPunchId,
              latestItem.photoBlob
            );
            photoPending = false;
            // Releer antes de actualizar para no pisar ningún campo modificado
            const refreshed = await offlineDb.punchQueue.get(item.clientPunchId);
            if (refreshed) {
              await offlineDb.punchQueue.update(item.clientPunchId, {
                photoBlob: null,
                punch: {
                  ...refreshed.punch,
                  photoUrl,
                  photoPending: false,
                },
              });
            }
          }

          // Releer justo antes de crear en Firestore para tomar el último estado en Dexie
          latestItem = await offlineDb.punchQueue.get(item.clientPunchId);
          if (!latestItem) continue;

          // Si un fichaje que parecía online demoró > 2 min o falló y se reintentó,
          // pasa a modo offlineSync para preservar deviceTimestamp y alertar al Admin.
          const ageMs = Date.now() - new Date(latestItem.punch.deviceTimestamp).getTime();
          const promotedToOffline =
            !latestItem.punch.offlineSync &&
            (latestItem.retries > 0 || ageMs > 2 * 60 * 1000);

          const nextOfflineSync = latestItem.punch.offlineSync || promotedToOffline;
          const nextFlags = new Set<PunchFlag>(latestItem.punch.flags || []);
          if (nextOfflineSync) {
            nextFlags.add(PUNCH_FLAGS.OFFLINE_SYNC);
          }

          const punchToSave: Punch = {
            ...latestItem.punch,
            offlineSync: nextOfflineSync,
            flags: Array.from(nextFlags),
            alertResolved: nextOfflineSync ? false : latestItem.punch.alertResolved,
            photoUrl,
            photoPending,
          };

          const saved = await punchRepo.createIdempotent(
            latestItem.companyId,
            punchToSave,
            { useServerEffectiveTime: !nextOfflineSync }
          );

          await offlineDb.transaction(
            'rw',
            offlineDb.punchQueue,
            offlineDb.cachedPunches,
            async () => {
              await offlineDb.punchQueue.delete(latestItem!.clientPunchId);
              await offlineDb.cachedPunches.put(saved);
            }
          );
        } catch (err) {
          console.warn('Error sincronizando fichaje offline:', item.clientPunchId, err);
          await offlineDb.punchQueue.update(item.clientPunchId, {
            status: 'failed',
            retries: (item.retries || 0) + 1,
            lastError: err instanceof Error ? err.message : 'Error de red',
          });
        } finally {
          inFlightPunchId = null;
        }
      }

      // 2. Procesar cola de patches (resultados faciales o marcas INCOMPLETE_SHIFT)
      const patches = await offlineDb.punchPatchQueue.orderBy('seq').toArray();
      for (const p of patches) {
        if (p.seq === undefined) continue;
        try {
          // Si el fichaje falló al subir y todavía está en `punchQueue`, fusionar allí
          // en vez de intentar hacer `update` sobre un documento que aún no existe en Firestore
          const stillQueued = await offlineDb.punchQueue.get(p.punchId);
          if (stillQueued) {
            const mergedFlags = p.patch.flags
              ? mergeFlags(stillQueued.punch.flags, p.patch.flags)
              : stillQueued.punch.flags;
            await offlineDb.punchQueue.update(p.punchId, {
              punch: {
                ...stillQueued.punch,
                ...p.patch,
                flags: mergedFlags,
              },
            });
            await offlineDb.punchPatchQueue.delete(p.seq);
            continue;
          }

          // Fusionar flags con el último estado cacheado para nunca perder LATE_IN / OFFLINE_SYNC
          const cached = await offlineDb.cachedPunches.get(p.punchId);
          const finalPatch: Partial<Punch> = {
            ...p.patch,
            ...(p.patch.flags
              ? { flags: mergeFlags(cached?.flags, p.patch.flags) }
              : {}),
          };

          const updated = await punchRepo.update(p.companyId, p.punchId, finalPatch);
          await offlineDb.transaction(
            'rw',
            offlineDb.punchPatchQueue,
            offlineDb.cachedPunches,
            async () => {
              await offlineDb.punchPatchQueue.delete(p.seq!);
              await offlineDb.cachedPunches.put(updated);
            }
          );
        } catch (err) {
          console.warn('Error sincronizando patch de fichaje:', p.punchId, err);
        }
      }
    } while (syncAgainRequested && safetyPasses < 10);
  } finally {
    inFlightPunchId = null;
    isSyncing = false;
    await emitStatus();
  }

  return emitStatus();
}

export function startOfflineSyncWorker(): void {
  if (autoSyncStarted || typeof window === 'undefined') return;
  autoSyncStarted = true;

  window.addEventListener('online', () => {
    void emitStatus({ online: true });
    void syncNow();
  });

  window.addEventListener('offline', () => {
    void emitStatus({ online: false });
  });

  periodicTimer = window.setInterval(async () => {
    if (!navigator.onLine) return;
    const pending = await getPendingQueueCount();
    if (pending > 0) {
      void syncNow();
    }
  }, 30000);
}

export function stopOfflineSyncWorker(): void {
  if (periodicTimer !== null) {
    clearInterval(periodicTimer);
    periodicTimer = null;
  }
  autoSyncStarted = false;
}

export async function saveKioskOfflineSnapshot({
  company,
  branch,
  branches,
  employees,
  recentPunches,
}: {
  company: Company | null;
  branch: Branch | null;
  branches?: Branch[];
  employees: Employee[];
  recentPunches: Punch[];
}): Promise<void> {
  const existingEmps = await offlineDb.cachedEmployees.toArray();
  const existingPhotoMap = new Map(
    existingEmps.map((e) => [e.id, { url: e.photoUrl, dataUrl: e.cachedPhotoDataUrl }])
  );

  const enrichedEmployees: CachedEmployee[] = await Promise.all(
    (employees || []).map(async (emp) => {
      const prev = existingPhotoMap.get(emp.id);
      let cachedPhotoDataUrl = prev?.url === emp.photoUrl ? prev?.dataUrl : null;

      if (emp.photoUrl && !cachedPhotoDataUrl) {
        if (emp.photoUrl.startsWith('data:')) {
          cachedPhotoDataUrl = emp.photoUrl;
        } else if (emp.photoUrl.startsWith('media://')) {
          try {
            cachedPhotoDataUrl = await storageRepo.resolvePhotoUrl(
              emp.companyId,
              emp.photoUrl
            );
          } catch {
            // Ignorar si sin red
          }
        } else {
          try {
            const resp = await fetch(emp.photoUrl, { mode: 'cors' });
            if (resp.ok) {
              const blob = await resp.blob();
              cachedPhotoDataUrl = await blobToDataURL(blob);
            }
          } catch {
            // Workbox igualmente cachea imágenes en runtime
          }
        }
      }

      return {
        ...emp,
        cachedPhotoDataUrl: cachedPhotoDataUrl || null,
      };
    })
  );

  const pendingQueue = await offlineDb.punchQueue.toArray();
  const pendingPunches = pendingQueue.map((q) => q.punch);

  await offlineDb.transaction(
    'rw',
    offlineDb.kioskMeta,
    offlineDb.cachedEmployees,
    offlineDb.cachedPunches,
    async () => {
      if (company) await offlineDb.kioskMeta.put({ key: 'company', value: company });
      if (branch) await offlineDb.kioskMeta.put({ key: 'branch', value: branch });
      if (branches) await offlineDb.kioskMeta.put({ key: 'branches', value: branches });
      await offlineDb.kioskMeta.put({
        key: 'lastSyncedAt',
        value: new Date().toISOString(),
      });

      await offlineDb.cachedEmployees.clear();
      if (enrichedEmployees.length > 0) {
        await offlineDb.cachedEmployees.bulkPut(enrichedEmployees);
      }

      await offlineDb.cachedPunches.clear();
      const merged = new Map<string, Punch>();
      for (const p of recentPunches || []) merged.set(p.id, p);
      for (const p of pendingPunches) merged.set(p.id, p);
      if (merged.size > 0) {
        await offlineDb.cachedPunches.bulkPut(Array.from(merged.values()));
      }
    }
  );
}

export interface KioskOfflineSnapshot {
  company: Company | null;
  branch: Branch | null;
  branches: Branch[];
  lastSyncedAt: string | null;
  employees: CachedEmployee[];
  recentPunches: Punch[];
}

export async function loadKioskOfflineSnapshot(): Promise<KioskOfflineSnapshot> {
  const [companyRow, branchRow, branchesRow, lastSyncRow, employees, punches] =
    await Promise.all([
      offlineDb.kioskMeta.get('company'),
      offlineDb.kioskMeta.get('branch'),
      offlineDb.kioskMeta.get('branches'),
      offlineDb.kioskMeta.get('lastSyncedAt'),
      offlineDb.cachedEmployees.toArray(),
      offlineDb.cachedPunches.toArray(),
    ]);

  return {
    company: (companyRow?.value as Company | undefined) || null,
    branch: (branchRow?.value as Branch | undefined) || null,
    branches: (branchesRow?.value as Branch[] | undefined) || [],
    lastSyncedAt: (lastSyncRow?.value as string | undefined) || null,
    employees,
    recentPunches: punches,
  };
}
