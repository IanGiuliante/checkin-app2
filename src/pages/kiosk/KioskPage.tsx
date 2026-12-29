import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Lock,
  LogOut,
  MapPin,
  Maximize2,
  Minimize2,
  Moon,
  RefreshCw,
  Search,
  Sun,
  User,
  Users,
} from 'lucide-react';
import { branchRepo, companyRepo, employeeRepo, punchRepo } from '../../services';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/ToastProvider';
import { Modal } from '../../components/Modal';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { HoldToConfirmButton } from '../../components/HoldToConfirmButton';
import { KioskPunchModal } from './KioskPunchModal';
import {
  DEFAULT_ORPHAN_SHIFT_HOURS,
  HEARTBEAT_INTERVAL_MS,
  PUNCH_FLAGS,
  PUNCH_TYPES,
} from '../../domain/constants';
import type {
  Branch,
  CachedEmployee,
  Company,
  Punch,
  PunchFlag,
} from '../../domain/models';
import {
  detectOpenShift,
  type OpenShiftDetectionResult,
} from '../../domain/shiftDetector';
import {
  formatTucumanClock,
  formatTucumanDate,
  nowTucumanISO,
} from '../../utils/timezone';
import {
  applyPunchPatch,
  loadKioskOfflineSnapshot,
  saveKioskOfflineSnapshot,
  startOfflineSyncWorker,
  stopOfflineSyncWorker,
  subscribeSyncStatus,
  syncNow,
  type SyncStatusState,
} from '../../services/offline/syncWorker';
import {
  loadFaceModels,
  waitForPendingFaceChecks,
} from '../../services/face/faceService';

const ALL_BRANCHES_ID = '__ALL__';
const KIOSK_THEME_STORAGE_KEY = 'laboro_kiosk_theme';
const MAGNIFY_RADIUS_PX = 230;
const MAGNIFY_MAX_EXTRA_SCALE = 0.24;

type KioskTheme = 'dark' | 'light';

function readInitialKioskTheme(): KioskTheme {
  try {
    const saved = window.localStorage.getItem(KIOSK_THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Sin acceso a localStorage
  }
  return 'dark';
}

interface BubbleVisualTransform {
  scale: number;
  liftY: number;
  opacity: number;
  zIndex: number;
  isPrimary: boolean;
}

export function KioskPage() {
  const { user, company: authCompany, logout, reauthenticate } = useAuth();
  const { showToast } = useToast();

  const [company, setCompany] = useState<Company | null>(authCompany);
  const [branch, setBranch] = useState<Branch | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<CachedEmployee[]>([]);
  const [recentPunches, setRecentPunches] = useState<Punch[]>([]);
  const [loading, setLoading] = useState(true);

  const [clock, setClock] = useState(() => new Date());
  const [syncState, setSyncState] = useState<SyncStatusState>({
    pendingCount: 0,
    queuedPunches: 0,
    queuedPatches: 0,
    isSyncing: false,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  });

  // Selector de sucursal con Crossfade (fuera del header)
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    () => user?.branchId || ALL_BRANCHES_ID
  );
  const [exitingBranchId, setExitingBranchId] = useState<string | null>(null);
  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const crossfadeTimerRef = useRef<number | null>(null);
  const branchMenuRef = useRef<HTMLDivElement | null>(null);

  // Origin-Aware Menu en botón glassmorph + tema Claro/Oscuro
  const [originMenuOpen, setOriginMenuOpen] = useState(false);
  const originMenuRef = useRef<HTMLDivElement | null>(null);
  const [theme, setTheme] = useState<KioskTheme>(readInitialKioskTheme);

  // Magnification en las burbujas de personas (desktop hover + mobile touch/drag/scroll)
  const bubbleRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [bubbleTransforms, setBubbleTransforms] = useState<
    Record<string, BubbleVisualTransform>
  >({});
  const lastPointerTypeRef = useRef<string>('mouse');
  const touchActiveRef = useRef(false);
  const touchOpenTimerRef = useRef<number | null>(null);
  const scrollResetTimerRef = useRef<number | null>(null);

  const [selectedEmployee, setSelectedEmployee] =
    useState<CachedEmployee | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Modal de cierre de sesión protegido + advertencia Dexie
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [logoutPassword, setLogoutPassword] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const [confirmExitWithPending, setConfirmExitWithPending] = useState(false);
  const [checkingLogout, setCheckingLogout] = useState(false);

  const flaggedExpiredIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedEmployeesRef = useRef(false);

  // Persistir preferencia de tema del Kiosco
  useEffect(() => {
    try {
      window.localStorage.setItem(KIOSK_THEME_STORAGE_KEY, theme);
    } catch {
      // Sin acceso a localStorage
    }
  }, [theme]);

  // Sincronizar estado de pantalla completa si se sale con Escape
  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Reloj en vivo (Tucumán)
  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // Limpiar timers de crossfade y magnification móvil al desmontar
  useEffect(() => {
    return () => {
      if (crossfadeTimerRef.current !== null) {
        clearTimeout(crossfadeTimerRef.current);
      }
      if (touchOpenTimerRef.current !== null) {
        clearTimeout(touchOpenTimerRef.current);
      }
      if (scrollResetTimerRef.current !== null) {
        clearTimeout(scrollResetTimerRef.current);
      }
    };
  }, []);

  // Cerrar menús desplegables al tocar fuera o pulsar Escape
  useEffect(() => {
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        originMenuOpen &&
        originMenuRef.current &&
        !originMenuRef.current.contains(target)
      ) {
        setOriginMenuOpen(false);
      }
      if (
        branchMenuOpen &&
        branchMenuRef.current &&
        !branchMenuRef.current.contains(target)
      ) {
        setBranchMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOriginMenuOpen(false);
        setBranchMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [originMenuOpen, branchMenuOpen]);

  // Worker offline + precarga silenciosa de modelos faciales (sin avisos visuales)
  useEffect(() => {
    startOfflineSyncWorker();
    const unsubSync = subscribeSyncStatus(setSyncState);
    loadFaceModels().catch(() => {
      // No bloquea el kiosco si aún no se copiaron los pesos locales
    });
    return () => {
      unsubSync();
      stopOfflineSyncWorker();
    };
  }, []);

  const syncCatalogFromServer = useCallback(async () => {
    if (!user?.companyId || !user?.branchId) return;

    const cached = await loadKioskOfflineSnapshot();
    if (cached.branch && !hasLoadedEmployeesRef.current) {
      if (cached.company) setCompany(cached.company);
      setBranch(cached.branch);
      setBranches(
        cached.branches.length > 0 ? cached.branches : [cached.branch]
      );
      setEmployees(cached.employees || []);
      setRecentPunches(cached.recentPunches || []);
      setSelectedBranchId(cached.branch.id);
      hasLoadedEmployeesRef.current = (cached.employees || []).length > 0;
      setLoading(false);
    }

    if (navigator.onLine) {
      try {
        const [compData, brData, allBranches, empList, punchList] =
          await Promise.all([
            companyRepo.getById(user.companyId),
            branchRepo.getById(user.companyId, user.branchId),
            branchRepo.listByCompany(user.companyId).catch(() => [] as Branch[]),
            employeeRepo.listByCompany(user.companyId, { onlyActive: true }),
            punchRepo.getRecentByCompany(user.companyId, 36),
          ]);

        const resolvedBranches =
          allBranches.length > 0 ? allBranches : brData ? [brData] : [];

        await saveKioskOfflineSnapshot({
          company: compData || authCompany,
          branch: brData,
          branches: resolvedBranches,
          employees: empList,
          recentPunches: punchList,
        });

        const fresh = await loadKioskOfflineSnapshot();
        const resolvedBranch = fresh.branch || brData;
        setCompany(fresh.company || compData || authCompany);
        setBranch(resolvedBranch);
        setBranches(
          fresh.branches.length > 0 ? fresh.branches : resolvedBranches
        );
        setEmployees(fresh.employees || empList);
        setRecentPunches(fresh.recentPunches || punchList);
        if (resolvedBranch && !hasLoadedEmployeesRef.current) {
          setSelectedBranchId(resolvedBranch.id);
        }
        hasLoadedEmployeesRef.current = (fresh.employees || empList).length > 0;
      } catch (err) {
        if (!cached.branch) {
          showToast(
            err instanceof Error
              ? err.message
              : 'Sin conexión y sin caché previo disponible.',
            'error'
          );
        }
      }
    }

    setLoading(false);
  }, [user, authCompany, showToast]);

  useEffect(() => {
    void syncCatalogFromServer();
  }, [syncCatalogFromServer]);

  // Heartbeat cada 3 minutos
  useEffect(() => {
    if (!user?.companyId || !user?.branchId) return;
    const companyId = user.companyId;
    const branchId = user.branchId;
    const sendHeartbeat = () => {
      if (navigator.onLine) {
        branchRepo.updateHeartbeat(companyId, branchId).catch(() => {});
      }
    };
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [user?.companyId, user?.branchId]);

  // Estado de turnos abiertos por empleado (corte 03:00 AM + 16h)
  const minuteBucket = Math.floor(clock.getTime() / 60000);
  const openShiftByEmployee = useMemo(() => {
    void minuteBucket;
    const byEmp = new Map<string, Punch[]>();
    for (const p of recentPunches) {
      const list = byEmp.get(p.employeeId) ?? [];
      list.push(p);
      byEmp.set(p.employeeId, list);
    }
    const nowISO = nowTucumanISO();
    const orphanHours = company?.orphanShiftHours ?? DEFAULT_ORPHAN_SHIFT_HOURS;
    const result = new Map<string, OpenShiftDetectionResult>();
    for (const emp of employees) {
      result.set(
        emp.id,
        detectOpenShift(byEmp.get(emp.id) || [], nowISO, orphanHours)
      );
    }
    return result;
  }, [employees, recentPunches, company?.orphanShiftHours, minuteBucket]);

  // Vencimiento automático de turnos al cruzar 03:00 AM o superar 16 hs
  useEffect(() => {
    if (!company?.id) return;
    const toMark: Punch[] = [];
    for (const info of openShiftByEmployee.values()) {
      for (const expired of info.expiredOrphanInPunches) {
        if (
          !(expired.flags || []).includes(PUNCH_FLAGS.INCOMPLETE_SHIFT) &&
          !flaggedExpiredIdsRef.current.has(expired.id)
        ) {
          flaggedExpiredIdsRef.current.add(expired.id);
          toMark.push(expired);
        }
      }
    }
    if (toMark.length === 0) return;

    for (const p of toMark) {
      const nextFlags = Array.from(
        new Set<PunchFlag>([...(p.flags || []), PUNCH_FLAGS.INCOMPLETE_SHIFT])
      );
      void applyPunchPatch(company.id, p.id, {
        flags: nextFlags,
        alertResolved: false,
      });
    }

    setRecentPunches((prev) =>
      prev.map((p) => {
        const match = toMark.find((m) => m.id === p.id);
        if (!match) return p;
        return {
          ...p,
          flags: Array.from(
            new Set<PunchFlag>([...(p.flags || []), PUNCH_FLAGS.INCOMPLETE_SHIFT])
          ),
          alertResolved: false,
        };
      })
    );
  }, [openShiftByEmployee, company?.id]);

  // Transición CROSSFADE al cambiar de sucursal
  const handleSelectBranch = useCallback(
    (nextBranchId: string) => {
      setBranchMenuOpen(false);
      if (nextBranchId === selectedBranchId) return;

      setBubbleTransforms({});
      setExitingBranchId(selectedBranchId);
      setSelectedBranchId(nextBranchId);
      if (nextBranchId !== ALL_BRANCHES_ID) {
        setSearchTerm('');
      }

      if (crossfadeTimerRef.current !== null) {
        clearTimeout(crossfadeTimerRef.current);
      }
      crossfadeTimerRef.current = window.setTimeout(() => {
        setExitingBranchId(null);
        crossfadeTimerRef.current = null;
      }, 280);
    },
    [selectedBranchId]
  );

  // Magnification continua estilo Dock/VisionOS al pasar por las burbujas (desktop y mobile)
  const updateMagnificationAt = useCallback((clientX: number, clientY: number) => {
    const next: Record<string, BubbleVisualTransform> = {};
    let closestId: string | null = null;
    let closestDist = Infinity;

    const isCompactViewport =
      typeof window !== 'undefined' && window.innerWidth < 640;
    const radiusPx = isCompactViewport ? 155 : MAGNIFY_RADIUS_PX;
    const primaryDistThreshold = isCompactViewport ? 88 : 115;
    const maxExtraScale = isCompactViewport ? 0.22 : MAGNIFY_MAX_EXTRA_SCALE;

    const distances: Array<{ id: string; dist: number }> = [];
    for (const [id, el] of bubbleRefs.current.entries()) {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dist = Math.hypot(clientX - cx, clientY - cy);
      distances.push({ id, dist });
      if (dist < closestDist) {
        closestDist = dist;
        closestId = id;
      }
    }

    const hasActiveHover = closestDist < radiusPx;

    for (const { id, dist } of distances) {
      if (!hasActiveHover) {
        next[id] = { scale: 1, liftY: 0, opacity: 1, zIndex: 1, isPrimary: false };
        continue;
      }
      const norm = Math.min(1, dist / radiusPx);
      const influence = Math.cos(norm * (Math.PI / 2));
      const isPrimary = id === closestId && dist < primaryDistThreshold;
      const scale =
        influence > 0.05
          ? 1 + maxExtraScale * Math.pow(influence, 1.45)
          : isCompactViewport
            ? 0.91
            : 0.94;
      const liftY = -10 * Math.pow(influence, 1.8);
      const opacity = isPrimary ? 1 : 0.78 + 0.22 * influence;
      const zIndex = isPrimary ? 30 : Math.round(10 + influence * 15);
      next[id] = { scale, liftY, opacity, zIndex, isPrimary };
    }

    setBubbleTransforms(next);
  }, []);

  const focusSingleBubble = useCallback((targetId: string) => {
    const el = bubbleRefs.current.get(targetId);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    updateMagnificationAt(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    );
  }, [updateMagnificationAt]);

  const resetMagnification = useCallback(() => {
    setBubbleTransforms({});
  }, []);

  // Magnification sutil al hacer scroll en dispositivos táctiles / mobile con listas largas
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isCoarsePointer = window.matchMedia?.(
      '(hover: none), (pointer: coarse)'
    ).matches;
    if (!isCoarsePointer) return;

    let rafId = 0;
    const handleScroll = () => {
      if (touchActiveRef.current || selectedEmployee || logoutModalOpen) return;
      if (window.scrollY <= 10) {
        resetMagnification();
        return;
      }
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        updateMagnificationAt(
          window.innerWidth / 2,
          window.innerHeight * 0.44
        );
      });
      if (scrollResetTimerRef.current !== null) {
        clearTimeout(scrollResetTimerRef.current);
      }
      scrollResetTimerRef.current = window.setTimeout(() => {
        if (!touchActiveRef.current) {
          resetMagnification();
        }
        scrollResetTimerRef.current = null;
      }, 450);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll);
    };
  }, [updateMagnificationAt, resetMagnification, selectedEmployee, logoutModalOpen]);

  const handleSelectEmployeeBubble = useCallback(
    (emp: CachedEmployee) => {
      if (touchOpenTimerRef.current !== null) {
        clearTimeout(touchOpenTimerRef.current);
        touchOpenTimerRef.current = null;
      }
      if (lastPointerTypeRef.current === 'touch') {
        // Breve pulso de magnification visible en mobile antes de abrir Stage the Focus
        focusSingleBubble(emp.id);
        touchOpenTimerRef.current = window.setTimeout(() => {
          resetMagnification();
          setSelectedEmployee(emp);
          touchOpenTimerRef.current = null;
        }, 145);
      } else {
        resetMagnification();
        setSelectedEmployee(emp);
      }
    },
    [focusSingleBubble, resetMagnification]
  );

  const handleManualSync = async () => {
    setOriginMenuOpen(false);
    if (!navigator.onLine) {
      showToast(
        'Sin conexión a internet. Los fichajes siguen seguros en la tablet.',
        'error'
      );
      return;
    }
    await syncNow();
    await syncCatalogFromServer();
    showToast('Sincronización completada.', 'success');
  };

  const toggleFullscreen = async () => {
    setOriginMenuOpen(false);
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Algunos navegadores restringen fullscreen
    }
  };

  const openProtectedLogoutModal = () => {
    setOriginMenuOpen(false);
    setLogoutPassword('');
    setLogoutError('');
    setConfirmExitWithPending(false);
    setLogoutModalOpen(true);
  };

  const handleProtectedLogout = async (e: React.FormEvent) => {
    e.preventDefault();
    setLogoutError('');

    if (syncState.pendingCount > 0 && !confirmExitWithPending) {
      setLogoutError(
        'Confirmá la advertencia de fichajes pendientes o sincronizá antes de salir.'
      );
      return;
    }

    setCheckingLogout(true);
    try {
      const ok = await reauthenticate(logoutPassword);
      if (!ok) {
        setLogoutError('Contraseña incorrecta.');
        setCheckingLogout(false);
        return;
      }
      await waitForPendingFaceChecks(8000);
      if (navigator.onLine) {
        await syncNow();
      }
      await logout();
    } catch {
      setLogoutError('No se pudo verificar la contraseña.');
      setCheckingLogout(false);
    }
  };

  const filterEmployeesForBranch = useCallback(
    (branchFilterId: string) => {
      let list = employees.filter((e) => e.active !== false);
      if (branchFilterId !== ALL_BRANCHES_ID) {
        list = list.filter((e) => e.defaultBranchId === branchFilterId);
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        list = list.filter(
          (e) =>
            e.fullName.toLowerCase().includes(q) ||
            String(e.dni || '').includes(q)
        );
      }
      return list;
    },
    [employees, searchTerm]
  );

  const visibleEmployees = useMemo(
    () => filterEmployeesForBranch(selectedBranchId),
    [filterEmployeesForBranch, selectedBranchId]
  );

  const exitingEmployees = useMemo(
    () => (exitingBranchId ? filterEmployeesForBranch(exitingBranchId) : []),
    [exitingBranchId, filterEmployeesForBranch]
  );

  const handlePunchRegistered = (newPunch: Punch) => {
    setRecentPunches((prev) => [
      newPunch,
      ...prev.filter((p) => p.id !== newPunch.id),
    ]);
  };

  if (loading) {
    return <LoadingSpinner fullScreen label="Preparando terminal Kiosco..." />;
  }

  const fallbackShiftInfo: OpenShiftDetectionResult = {
    hasOpenShift: false,
    openInPunch: null,
    expiredOrphanInPunch: null,
    expiredOrphanInPunches: [],
    suggestedType: PUNCH_TYPES.IN,
  };

  const otherBranches = branches.filter((b) => b.id !== branch?.id);
  const hasSwitchableBranches = branches.length > 1 || employees.some(
    (e) => e.defaultBranchId && e.defaultBranchId !== branch?.id
  );
  const activeBranchLabel =
    selectedBranchId === ALL_BRANCHES_ID
      ? 'Todas las sucursales'
      : branches.find((b) => b.id === selectedBranchId)?.name ||
        branch?.name ||
        'Sucursal';

  const isFocusStaged = Boolean(selectedEmployee || logoutModalOpen);
  const isLight = theme === 'light';

  const renderEmployeeBubbles = (
    list: CachedEmployee[],
    interactive: boolean
  ) => {
    if (list.length === 0) {
      return (
        <div className="mt-10 rounded-3xl border border-slate-800 bg-slate-900/60 p-12 text-center text-slate-400">
          <Users className="mx-auto h-12 w-12 opacity-40" />
          <p className="mt-3 text-base font-semibold">
            No hay empleados para mostrar en esta sucursal.
          </p>
          {selectedBranchId !== ALL_BRANCHES_ID && (
            <p className="mt-1 text-xs">
              Tocá el nombre de la sucursal arriba para cambiar de sucursal o ver
              toda la empresa.
            </p>
          )}
        </div>
      );
    }

    return (
      <div
        onPointerMove={
          interactive
            ? (e) => {
                lastPointerTypeRef.current = e.pointerType;
                updateMagnificationAt(e.clientX, e.clientY);
              }
            : undefined
        }
        onPointerLeave={interactive ? resetMagnification : undefined}
        onTouchStart={
          interactive
            ? (e) => {
                lastPointerTypeRef.current = 'touch';
                touchActiveRef.current = true;
                const touch = e.touches[0];
                if (touch) {
                  updateMagnificationAt(touch.clientX, touch.clientY);
                }
              }
            : undefined
        }
        onTouchMove={
          interactive
            ? (e) => {
                lastPointerTypeRef.current = 'touch';
                touchActiveRef.current = true;
                const touch = e.touches[0];
                if (touch) {
                  updateMagnificationAt(touch.clientX, touch.clientY);
                }
              }
            : undefined
        }
        onTouchEnd={
          interactive
            ? () => {
                touchActiveRef.current = false;
                if (touchOpenTimerRef.current === null) {
                  window.setTimeout(() => {
                    if (!touchActiveRef.current && touchOpenTimerRef.current === null) {
                      resetMagnification();
                    }
                  }, 180);
                }
              }
            : undefined
        }
        onTouchCancel={
          interactive
            ? () => {
                touchActiveRef.current = false;
                resetMagnification();
              }
            : undefined
        }
        className="mx-auto flex max-w-6xl flex-wrap items-start justify-center gap-x-8 gap-y-10 px-4 py-8 sm:gap-x-12 sm:gap-y-12"
      >
        {list.map((emp) => {
          const shiftInfo =
            openShiftByEmployee.get(emp.id) || fallbackShiftInfo;
          const imgSrc = emp.cachedPhotoDataUrl || emp.photoUrl;
          const tf = interactive ? bubbleTransforms[emp.id] : undefined;
          const scale = tf?.scale ?? 1;
          const liftY = tf?.liftY ?? 0;
          const opacity = tf?.opacity ?? 1;
          const zIndex = tf?.zIndex ?? 1;
          const isPrimary = tf?.isPrimary ?? false;

          return (
            <button
              key={emp.id}
              ref={
                interactive
                  ? (node) => {
                      if (node) bubbleRefs.current.set(emp.id, node);
                      else bubbleRefs.current.delete(emp.id);
                    }
                  : undefined
              }
              type="button"
              onClick={
                interactive
                  ? () => handleSelectEmployeeBubble(emp)
                  : undefined
              }
              onFocus={interactive ? () => focusSingleBubble(emp.id) : undefined}
              onBlur={interactive ? resetMagnification : undefined}
              onPointerDown={
                interactive
                  ? (e) => {
                      lastPointerTypeRef.current = e.pointerType;
                      if (e.pointerType === 'touch') {
                        touchActiveRef.current = true;
                        focusSingleBubble(emp.id);
                      }
                    }
                  : undefined
              }
              style={{
                transform: `translate3d(0, ${liftY}px, 0) scale(${scale})`,
                opacity,
                zIndex,
              }}
              className="kiosk-bubble group relative flex w-36 flex-col items-center text-center focus:outline-none sm:w-40"
            >
              {/* Burbuja circular principal */}
              <div
                className={`relative flex h-28 w-28 items-center justify-center rounded-full p-1 transition-shadow duration-200 sm:h-32 sm:w-32 ${
                  isPrimary
                    ? 'bg-gradient-to-tr from-sky-400 via-cyan-300 to-indigo-400 shadow-[0_22px_55px_rgba(56,189,248,0.42)]'
                    : shiftInfo.hasOpenShift
                    ? 'bg-gradient-to-tr from-emerald-400/80 via-teal-400/60 to-sky-400/70 shadow-[0_14px_34px_rgba(16,185,129,0.22)]'
                    : 'bg-slate-700/80 shadow-[0_14px_32px_rgba(0,0,0,0.45)] group-hover:bg-sky-400/70'
                }`}
              >
                <div className="h-full w-full overflow-hidden rounded-full bg-slate-900 ring-2 ring-slate-950">
                  {imgSrc ? (
                    <img
                      src={imgSrc}
                      alt={emp.fullName}
                      draggable={false}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-slate-800 text-slate-400">
                      <User className="h-12 w-12" />
                    </div>
                  )}
                </div>

                {/* Indicador discreto "En turno" sobre el borde de la burbuja */}
                {shiftInfo.hasOpenShift && (
                  <span className="absolute -bottom-1 right-1 inline-flex items-center gap-1 rounded-full bg-slate-950/95 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 shadow-lg ring-1 ring-emerald-400/60">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    En turno
                  </span>
                )}
              </div>

              <span
                className={`mt-3.5 line-clamp-2 text-sm font-bold leading-snug transition-colors sm:text-base ${
                  isPrimary
                    ? 'text-white'
                    : 'text-slate-200 group-hover:text-white'
                }`}
              >
                {emp.fullName}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div
      data-theme={theme}
      className="kiosk-shell kiosk-touch relative flex min-h-screen flex-col overflow-x-hidden bg-slate-950 text-white"
    >
      {/* Stage background: se desenfoca suavemente (Stage the Focus) al abrir el modal de fichaje */}
      <div
        className={`kiosk-stage-bg flex min-h-screen flex-col ${
          isFocusStaged ? 'kiosk-stage-bg-blurred' : ''
        }`}
      >
        {/* Header minimalista: [Botón Glassmorph Origin-Aware + Logo LABORO estático] | Reloj | Círculo Online/Offline */}
        <header className="kiosk-header sticky top-0 z-30 border-b border-slate-800/80 bg-slate-900/90 px-4 py-3 backdrop-blur-xl">
          <div className="mx-auto grid max-w-7xl grid-cols-3 items-center gap-3">
            {/* Izquierda: Botón relieve Glassmorph (Origin-Aware Menu) + Logo LABORO no interactuable */}
            <div className="flex items-center gap-3 justify-self-start sm:gap-3.5">
              <div ref={originMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setBranchMenuOpen(false);
                    setOriginMenuOpen((prev) => !prev);
                  }}
                  aria-expanded={originMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Abrir menú de terminal Kiosco"
                  title="Opciones de terminal Kiosco"
                  className="admin-glass-btn relative flex h-10 w-10 items-center justify-center rounded-2xl text-slate-100 sm:h-11 sm:w-11"
                >
                  <span className="relative flex h-4 w-5 flex-col items-center justify-between">
                    <span
                      className={`block h-[2px] w-5 rounded-full bg-current transition-all duration-300 ease-out ${
                        originMenuOpen
                          ? `translate-y-[7px] rotate-45 ${
                              isLight ? 'bg-sky-600' : 'bg-sky-300'
                            }`
                          : ''
                      }`}
                    />
                    <span
                      className={`block h-[2px] w-3.5 self-start rounded-full bg-current transition-all duration-200 ease-out ${
                        originMenuOpen ? 'scale-x-0 opacity-0' : 'opacity-85'
                      }`}
                    />
                    <span
                      className={`block h-[2px] w-5 rounded-full bg-current transition-all duration-300 ease-out ${
                        originMenuOpen
                          ? `-translate-y-[7px] -rotate-45 ${
                              isLight ? 'bg-sky-600' : 'bg-sky-300'
                            }`
                          : ''
                      }`}
                    />
                  </span>
                </button>

                {/* Origin-Aware Menu con color sólido opaco + marco sutil de 2px */}
                <div
                  role="menu"
                  aria-hidden={!originMenuOpen}
                  data-open={originMenuOpen}
                  className="admin-origin-menu absolute left-0 top-full z-40 mt-3 w-72 overflow-hidden rounded-3xl p-2.5"
                >
                  <div className="mb-2 border-b border-slate-800 px-3 pb-2.5 pt-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-sky-400">
                      Terminal Kiosco
                    </p>
                    <p className="truncate text-sm font-bold text-white">
                      {company?.name || 'LABORO'}
                    </p>
                    <p className="truncate text-[11px] text-slate-400">
                      {branch?.name || 'Sucursal'}
                    </p>
                  </div>

                  {/* Sincronizar ahora */}
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={originMenuOpen ? 0 : -1}
                    disabled={syncState.isSyncing}
                    onClick={() => void handleManualSync()}
                    className="flex w-full items-center justify-between rounded-2xl px-3 py-2.5 text-left text-xs font-semibold text-slate-100 transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800/90 text-sky-400">
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            syncState.isSyncing ? 'animate-spin' : ''
                          }`}
                        />
                      </span>
                      Sincronizar ahora
                    </span>
                    {syncState.pendingCount > 0 && (
                      <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-slate-950">
                        {syncState.pendingCount}
                      </span>
                    )}
                  </button>

                  {/* Toggle Switch: Tema Claro / Oscuro */}
                  <div className="mt-1 flex items-center justify-between rounded-2xl px-3 py-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800/90 text-sky-400">
                        {isLight ? (
                          <Sun className="h-3.5 w-3.5 text-amber-500" />
                        ) : (
                          <Moon className="h-3.5 w-3.5 text-sky-300" />
                        )}
                      </span>
                      <span className="text-xs font-semibold text-slate-200">
                        {isLight ? 'Tema claro' : 'Tema oscuro'}
                      </span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isLight}
                      aria-label="Cambiar entre tema oscuro y tema claro"
                      tabIndex={originMenuOpen ? 0 : -1}
                      onClick={() =>
                        setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
                      }
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-300 ${
                        isLight
                          ? 'border-sky-500/60 bg-sky-500/25'
                          : 'border-slate-600 bg-slate-800'
                      }`}
                    >
                      <span
                        className={`inline-flex items-center justify-center rounded-full shadow-md transition-transform duration-300 ease-out ${
                          isLight
                            ? 'translate-x-5 bg-amber-400 text-slate-950'
                            : 'translate-x-0.5 bg-sky-400 text-slate-950'
                        }`}
                        style={{ height: '18px', width: '18px' }}
                      >
                        {isLight ? (
                          <Sun className="h-2.5 w-2.5" />
                        ) : (
                          <Moon className="h-2.5 w-2.5" />
                        )}
                      </span>
                    </button>
                  </div>

                  {/* Pantalla completa */}
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={originMenuOpen ? 0 : -1}
                    onClick={() => void toggleFullscreen()}
                    className="mt-1 flex w-full items-center gap-2.5 rounded-2xl px-3 py-2.5 text-left text-xs font-semibold text-slate-100 transition hover:bg-slate-800"
                  >
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-800/90 text-sky-400">
                      {isFullscreen ? (
                        <Minimize2 className="h-3.5 w-3.5" />
                      ) : (
                        <Maximize2 className="h-3.5 w-3.5" />
                      )}
                    </span>
                    {isFullscreen
                      ? 'Salir de pantalla completa'
                      : 'Pantalla completa'}
                  </button>

                  <div className="my-2 border-t border-slate-800" />

                  <HoldToConfirmButton
                    onConfirm={openProtectedLogoutModal}
                    durationMs={1200}
                    label="Cerrar sesión"
                    holdingLabel="Manteniendo para salir..."
                    hint="Mantené presionado (requiere clave)"
                    icon={<LogOut className="h-4 w-4 shrink-0 text-rose-400" />}
                    className={`w-full rounded-2xl border px-3 py-2.5 text-xs ${
                      isLight
                        ? 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                        : 'border-rose-500/30 bg-rose-950/40 text-rose-200 hover:bg-rose-950/70'
                    }`}
                  />
                </div>
              </div>

              {/* Logo LABORO estático (no interactuable; se adapta al tema) */}
              <img
                src={
                  isLight
                    ? '/icons/laboro-logo.png'
                    : '/icons/laboro-logo-white.png'
                }
                alt="LABORO"
                draggable={false}
                className="pointer-events-none h-8 w-auto select-none object-contain sm:h-10"
              />
            </div>

            {/* Centro: Reloj en vivo (Tucumán) */}
            <div className="justify-self-center text-center">
              <div className="font-mono text-2xl font-black tracking-widest text-white sm:text-4xl">
                {formatTucumanClock(clock)}
              </div>
              <p className="text-[11px] font-medium text-slate-400 sm:text-xs">
                {formatTucumanDate(clock)}
              </p>
            </div>

            {/* Derecha: Círculo verde Online / rojo Offline (verificación facial y sync silenciosos en segundo plano) */}
            <div className="flex items-center gap-3 justify-self-end">
              <div
                role="status"
                title={syncState.online ? 'Conectado (Online)' : 'Sin conexión (Offline)'}
                aria-label={syncState.online ? 'En línea' : 'Sin conexión'}
                className="relative flex h-6 w-6 items-center justify-center"
              >
                {syncState.online && (
                  <span className="absolute inline-flex h-4 w-4 animate-ping rounded-full bg-emerald-400/50" />
                )}
                <span
                  className={`relative inline-flex h-3.5 w-3.5 rounded-full transition-colors duration-300 ${
                    syncState.online
                      ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)]'
                      : 'bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.9)]'
                  }`}
                />
              </div>
            </div>
          </div>
        </header>

        {/* Selector de sucursal fuera del header + búsqueda rápida */}
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pt-6">
          <div ref={branchMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                if (hasSwitchableBranches) {
                  setBranchMenuOpen((prev) => !prev);
                }
              }}
              aria-expanded={branchMenuOpen}
              className={`inline-flex items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-left transition ${
                hasSwitchableBranches
                  ? branchMenuOpen
                    ? 'border-sky-400/60 bg-slate-800 text-white shadow-lg'
                    : 'border-slate-800 bg-slate-900/90 text-white hover:border-slate-700 hover:bg-slate-800'
                  : 'cursor-default border-slate-800/70 bg-slate-900/70 text-white'
              }`}
            >
              <MapPin className="h-4 w-4 shrink-0 text-sky-400" />
              <span
                key={selectedBranchId}
                className="kiosk-crossfade-in text-base font-extrabold tracking-tight sm:text-lg"
              >
                {activeBranchLabel}
              </span>
              {hasSwitchableBranches && (
                <ChevronDown
                  className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${
                    branchMenuOpen ? 'rotate-180 text-sky-400' : ''
                  }`}
                />
              )}
            </button>

            {branchMenuOpen && hasSwitchableBranches && (
              <div className="kiosk-popover-in absolute left-0 top-full z-20 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-700/80 bg-slate-900/95 p-1.5 shadow-2xl backdrop-blur-xl">
                <p className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Cambiar sucursal visible
                </p>

                {branch && (
                  <button
                    type="button"
                    onClick={() => handleSelectBranch(branch.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
                      selectedBranchId === branch.id
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{branch.name}</span>
                      <span className="rounded-md bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                        Esta sucursal
                      </span>
                    </span>
                    {selectedBranchId === branch.id && (
                      <Check className="h-4 w-4 shrink-0 text-sky-400" />
                    )}
                  </button>
                )}

                {otherBranches.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => handleSelectBranch(b.id)}
                    className={`mt-0.5 flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
                      selectedBranchId === b.id
                        ? 'bg-sky-500/20 text-sky-300'
                        : 'text-slate-200 hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <MapPin className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      <span className="truncate">{b.name}</span>
                    </span>
                    {selectedBranchId === b.id && (
                      <Check className="h-4 w-4 shrink-0 text-sky-400" />
                    )}
                  </button>
                ))}

                <div className="my-1.5 border-t border-slate-800" />

                <button
                  type="button"
                  onClick={() => handleSelectBranch(ALL_BRANCHES_ID)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-semibold transition ${
                    selectedBranchId === ALL_BRANCHES_ID
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    Todas las sucursales
                  </span>
                  {selectedBranchId === ALL_BRANCHES_ID && (
                    <Check className="h-4 w-4 shrink-0 text-sky-400" />
                  )}
                </button>
              </div>
            )}
          </div>

          {selectedBranchId === ALL_BRANCHES_ID && (
            <div className="kiosk-crossfade-in relative min-w-[240px] max-w-md flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                autoComplete="off"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar empleado por nombre o DNI..."
                className="w-full rounded-2xl border border-slate-800 bg-slate-900 py-2.5 pl-10 pr-4 text-sm text-white placeholder-slate-400 outline-none focus:border-sky-400"
              />
            </div>
          )}
        </div>

        {/* Grilla de burbujas con Crossfade real al cambiar de sucursal + Magnification */}
        <main className="relative mx-auto w-full max-w-7xl flex-1 px-4 pb-10 pt-2">
          {exitingBranchId && (
            <div
              key={`exit-${exitingBranchId}`}
              aria-hidden="true"
              className="kiosk-crossfade-out pointer-events-none absolute inset-x-4 top-2"
            >
              {renderEmployeeBubbles(exitingEmployees, false)}
            </div>
          )}

          <div key={`active-${selectedBranchId}`} className="kiosk-crossfade-in">
            {renderEmployeeBubbles(visibleEmployees, true)}
          </div>
        </main>
      </div>

      {/* Modal de fichaje en primer plano (Stage the Focus) */}
      {selectedEmployee && branch && company && (
        <KioskPunchModal
          key={selectedEmployee.id}
          employee={selectedEmployee}
          branch={branch}
          company={company}
          shiftInfo={
            openShiftByEmployee.get(selectedEmployee.id) || fallbackShiftInfo
          }
          onClose={() => setSelectedEmployee(null)}
          onPunchRegistered={handlePunchRegistered}
        />
      )}

      {/* Modal protegido de cierre de sesión con advertencia explícita de cola Dexie */}
      <Modal
        open={logoutModalOpen}
        onClose={() => setLogoutModalOpen(false)}
        title="Cerrar sesión del Kiosco"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleProtectedLogout} className="space-y-4">
          {syncState.pendingCount > 0 && (
            <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
              <div className="flex items-start gap-2 font-bold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  ¡Advertencia! Quedan {syncState.pendingCount} elemento(s)
                  pendiente(s) en la cola offline (Dexie) de esta tablet sin subir
                  al servidor.
                </span>
              </div>
              <p className="text-amber-800">
                Recomendamos sincronizar con Wi-Fi antes de cerrar sesión para
                evitar demoras en la liquidación.
              </p>
              <button
                type="button"
                disabled={syncState.isSyncing}
                onClick={() => void handleManualSync()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    syncState.isSyncing ? 'animate-spin' : ''
                  }`}
                />
                Intentar sincronizar ahora
              </button>
              <label className="flex items-start gap-2 pt-1 font-semibold">
                <input
                  type="checkbox"
                  checked={confirmExitWithPending}
                  onChange={(e) => setConfirmExitWithPending(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400"
                />
                <span>
                  Entiendo que existen fichajes pendientes en esta tablet y deseo
                  cerrar sesión igualmente.
                </span>
              </label>
            </div>
          )}

          <p className="text-sm text-slate-600">
            Ingresá la contraseña de la cuenta Kiosco (
            <strong>{user?.email}</strong>) para salir del modo terminal.
          </p>

          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="password"
              required
              value={logoutPassword}
              onChange={(e) => setLogoutPassword(e.target.value)}
              placeholder="Contraseña de la cuenta Kiosco"
              className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm"
            />
          </div>

          {logoutError && (
            <p className="text-xs font-semibold text-rose-600">{logoutError}</p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setLogoutModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                checkingLogout ||
                (syncState.pendingCount > 0 && !confirmExitWithPending)
              }
              className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {checkingLogout ? 'Verificando...' : 'Confirmar salida'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
