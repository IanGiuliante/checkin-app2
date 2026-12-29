import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PAYROLL_RULES,
  FACE_MATCH_STATUS,
  PUNCH_FLAGS,
  PUNCH_TYPES,
} from '../../domain/constants';
import { createPunchDTO, type Punch } from '../../domain/models';
import type {
  QueuedPunchPatchRecord,
  QueuedPunchRecord,
} from './db';

// Almacenes en memoria para simular Dexie IndexedDB y Firestore en entorno Node
const memPunchQueue = new Map<string, QueuedPunchRecord>();
const memPatchQueue = new Map<number, QueuedPunchPatchRecord>();
const memCachedPunches = new Map<string, Punch>();
let patchSeq = 0;

const remotePunches = new Map<string, Punch>();

vi.mock('./db', () => ({
  offlineDb: {
    transaction: async (_mode: string, ...args: unknown[]) => {
      const fn = args[args.length - 1] as () => Promise<void>;
      return fn();
    },
    punchQueue: {
      count: async () => memPunchQueue.size,
      get: async (id: string) => {
        const rec = memPunchQueue.get(id);
        return rec ? { ...rec, punch: { ...rec.punch } } : undefined;
      },
      put: async (rec: QueuedPunchRecord) => {
        memPunchQueue.set(rec.clientPunchId, { ...rec, punch: { ...rec.punch } });
      },
      update: async (id: string, patch: Partial<QueuedPunchRecord>) => {
        const cur = memPunchQueue.get(id);
        if (cur) {
          memPunchQueue.set(id, {
            ...cur,
            ...patch,
            punch: patch.punch ? { ...patch.punch } : cur.punch,
          });
        }
      },
      delete: async (id: string) => {
        memPunchQueue.delete(id);
      },
      orderBy: () => ({
        toArray: async () =>
          Array.from(memPunchQueue.values()).sort((a, b) =>
            a.createdAt.localeCompare(b.createdAt)
          ),
      }),
      toArray: async () => Array.from(memPunchQueue.values()),
    },
    punchPatchQueue: {
      count: async () => memPatchQueue.size,
      add: async (rec: QueuedPunchPatchRecord) => {
        const seq = ++patchSeq;
        memPatchQueue.set(seq, { ...rec, seq });
        return seq;
      },
      delete: async (seq: number) => {
        memPatchQueue.delete(seq);
      },
      orderBy: () => ({
        toArray: async () =>
          Array.from(memPatchQueue.values()).sort(
            (a, b) => (a.seq ?? 0) - (b.seq ?? 0)
          ),
      }),
    },
    cachedPunches: {
      get: async (id: string) => {
        const p = memCachedPunches.get(id);
        return p ? { ...p } : undefined;
      },
      put: async (p: Punch) => {
        memCachedPunches.set(p.id, { ...p });
      },
    },
  },
}));

vi.mock('../index', () => ({
  storageRepo: {
    uploadPunchPhoto: vi.fn(async (_companyId: string, punchId: string) => {
      // Simular latencia de red al subir la foto a Firestore media/
      await new Promise((r) => setTimeout(r, 40));
      return `media://${punchId}`;
    }),
  },
  punchRepo: {
    createIdempotent: vi.fn(async (_companyId: string, punch: Punch) => {
      await new Promise((r) => setTimeout(r, 30));
      const saved: Punch = {
        ...punch,
        serverTimestamp: punch.deviceTimestamp,
      };
      remotePunches.set(saved.id, saved);
      return saved;
    }),
    update: vi.fn(
      async (_companyId: string, punchId: string, patch: Partial<Punch>) => {
        const existing = remotePunches.get(punchId);
        if (!existing) {
          throw new Error(`Documento ${punchId} no existe en remoto`);
        }
        const updated: Punch = { ...existing, ...patch };
        remotePunches.set(punchId, updated);
        return updated;
      }
    ),
  },
}));

import { applyPunchPatch, enqueuePunch, syncNow } from './syncWorker';

describe('syncWorker — Regresión de 2 fichajes seguidos y race condition PENDING', () => {
  beforeEach(() => {
    memPunchQueue.clear();
    memPatchQueue.clear();
    memCachedPunches.clear();
    remotePunches.clear();
    patchSeq = 0;
  });

  it('NO pierde el resultado facial (MISMATCH) cuando termina mientras el fichaje 1 se está subiendo y entra un fichaje 2 seguido', async () => {
    const p1 = createPunchDTO({
      id: 'punch-juan',
      clientPunchId: 'punch-juan',
      companyId: 'comp-1',
      branchId: 'br-1',
      branchName: 'virrey vertiz',
      employeeId: 'emp-juan',
      employeeName: 'juan perez',
      type: PUNCH_TYPES.IN,
      deviceTimestamp: '2026-12-17T23:13:00-03:00',
      faceMatchStatus: FACE_MATCH_STATUS.PENDING,
      flags: [PUNCH_FLAGS.LATE_IN],
      payrollSnapshot: { ...DEFAULT_PAYROLL_RULES },
    });

    const p2 = createPunchDTO({
      id: 'punch-chuchilo',
      clientPunchId: 'punch-chuchilo',
      companyId: 'comp-1',
      branchId: 'br-1',
      branchName: 'virrey vertiz',
      employeeId: 'emp-chuchilo',
      employeeName: 'chuchilo diaz',
      type: PUNCH_TYPES.IN,
      deviceTimestamp: '2026-12-17T23:13:05-03:00',
      faceMatchStatus: FACE_MATCH_STATUS.PENDING,
      flags: [PUNCH_FLAGS.LATE_IN],
      payrollSnapshot: { ...DEFAULT_PAYROLL_RULES },
    });

    const dummyBlob = new Blob(['fake-jpeg'], { type: 'image/jpeg' });

    // 1. Fichaje 1 (juan perez): arranca syncNow() en segundo plano (tarda ~70ms)
    await enqueuePunch({ companyId: 'comp-1', punch: p1, photoBlob: dummyBlob });

    // 2. A los 20ms (EN PLENO VUELO de uploadPunchPhoto de juan!), llega el patch facial MISMATCH
    await new Promise((r) => setTimeout(r, 20));
    await applyPunchPatch('comp-1', 'punch-juan', {
      faceMatchStatus: FACE_MATCH_STATUS.MISMATCH,
      faceMatchDistance: 0.782,
      flags: [PUNCH_FLAGS.LATE_IN, PUNCH_FLAGS.FACE_MISMATCH],
      alertResolved: false,
    });

    // 3. Inmediatamente entra el Fichaje 2 (chuchilo diaz) y su resultado facial MISMATCH
    await enqueuePunch({ companyId: 'comp-1', punch: p2, photoBlob: dummyBlob });
    await new Promise((r) => setTimeout(r, 15));
    await applyPunchPatch('comp-1', 'punch-chuchilo', {
      faceMatchStatus: FACE_MATCH_STATUS.MISMATCH,
      faceMatchDistance: 0.815,
      flags: [PUNCH_FLAGS.LATE_IN, PUNCH_FLAGS.FACE_MISMATCH],
      alertResolved: false,
    });

    // Esperar a que drene completamente la sincronización en segundo plano
    await new Promise((r) => setTimeout(r, 250));
    const status = await syncNow();

    expect(status.pendingCount).toBe(0);

    const savedJuan = remotePunches.get('punch-juan');
    const savedChuchilo = remotePunches.get('punch-chuchilo');

    expect(savedJuan).toBeDefined();
    expect(savedJuan!.faceMatchStatus).toBe(FACE_MATCH_STATUS.MISMATCH);
    expect(savedJuan!.faceMatchDistance).toBe(0.782);
    expect(savedJuan!.flags).toContain(PUNCH_FLAGS.LATE_IN);
    expect(savedJuan!.flags).toContain(PUNCH_FLAGS.FACE_MISMATCH);
    expect(savedJuan!.photoUrl).toBe('media://punch-juan');

    expect(savedChuchilo).toBeDefined();
    expect(savedChuchilo!.faceMatchStatus).toBe(FACE_MATCH_STATUS.MISMATCH);
    expect(savedChuchilo!.faceMatchDistance).toBe(0.815);
    expect(savedChuchilo!.flags).toContain(PUNCH_FLAGS.LATE_IN);
    expect(savedChuchilo!.flags).toContain(PUNCH_FLAGS.FACE_MISMATCH);
    expect(savedChuchilo!.photoUrl).toBe('media://punch-chuchilo');
  });
});
