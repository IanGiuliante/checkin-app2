import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertTriangle,
  ChevronDown,
  CloudUpload,
  Lock,
  LogOut,
  MapPin,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { branchRepo, companyRepo, employeeRepo, punchRepo } from '../../services';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../shared/components/ToastProvider';
import Modal from '../../shared/components/Modal';
import Button from '../../shared/components/Button';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import { OperatorPunchModal } from '../components/OperatorPunchModal';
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
  subscribePendingFaceChecks,
  waitForPendingFaceChecks,
} from '../../services/face/faceService';

const ALL_BRANCHES_VALUE = '__ALL__';

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function OperatorMainPage() {
  const { user, company: authCompany, logout, reauthenticate } = useAuth();
  const { showToast } = useToast();

  const [company, setCompany] = useState<Company | null>(authCompany);
  const [branch, setBranch] = useState<Branch | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<CachedEmployee[]>([]);
  const [recentPunches, setRecentPunches] = useState<Punch[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>(
    () => user?.branchId || ALL_BRANCHES_VALUE
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedEmployee, setSelectedEmployee] =
    useState<CachedEmployee | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [syncState, setSyncState] = useState<SyncStatusState>({
    pendingCount: 0,
    queuedPunches: 0,
    queuedPatches: 0,
    isSyncing: false,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  });
  const [pendingFaceChecks, setPendingFaceChecks] = useState(0);

  // Modal protegido de cierre de sesión + advertencia Dexie
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [logoutPassword, setLogoutPassword] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const [confirmExitWithPending, setConfirmExitWithPending] = useState(false);
  const [checkingLogout, setCheckingLogout] = useState(false);

  const flaggedExpiredIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedEmployeesRef = useRef(false);

  // Reloj en vivo Tucumán
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Worker offline + precarga silenciosa de modelos faciales
  useEffect(() => {
    startOfflineSyncWorker();
    const unsubSync = subscribeSyncStatus(setSyncState);
    const unsubFace = subscribePendingFaceChecks(setPendingFaceChecks);
    loadFaceModels().catch(() => {
      // No bloquea el kiosco si los pesos locales no están disponibles
    });
    return () => {
      unsubSync();
      unsubFace();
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
      setSelectedBranchFilter(cached.branch.id);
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
          setSelectedBranchFilter(resolvedBranch.id);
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

  // Detección inteligente de turnos abiertos (corte 03:00 AM + 16h)
  const minuteBucket = Math.floor(now.getTime() / 60000);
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

  // Vencimiento automático de turnos al cruzar 03:00 AM o superar orphanShiftHours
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

  const handleManualSync = async () => {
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

  const handleProtectedLogout = async (e: FormEvent) => {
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

  const branchNameById = useMemo(
    () => Object.fromEntries(branches.map((b) => [b.id, b.name])),
    [branches]
  );

  const visibleEmployees = useMemo(() => {
    let list = employees.filter((e) => e.active !== false);
    if (selectedBranchFilter !== ALL_BRANCHES_VALUE) {
      list = list.filter((e) => e.defaultBranchId === selectedBranchFilter);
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
  }, [employees, selectedBranchFilter, searchTerm]);

  const handlePunchRegistered = (newPunch: Punch) => {
    setRecentPunches((prev) => [
      newPunch,
      ...prev.filter((p) => p.id !== newPunch.id),
    ]);
  };

  const handleClosePunchModal = () => {
    setSelectedEmployee(null);
    if (branch) {
      setSelectedBranchFilter(branch.id);
      setSearchTerm('');
    }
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

  const dateDisplay = formatTucumanDate(now);
  const capitalizedDate =
    dateDisplay.charAt(0).toUpperCase() + dateDisplay.slice(1);
  const timeDisplay = formatTucumanClock(now);
  const tabletBranchName = branch?.name || 'Sucursal';

  return (
    <div className="kiosk-touch min-h-screen flex flex-col bg-canvas text-prussian select-none">
      {/* Top Bar */}
      <header className="bg-prussian text-white px-5 sm:px-8 py-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            {company?.name || 'LABORO'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
            Registro
          </h1>
          <p className="text-xs text-slate-300 mt-0.5">
            Tablet asignada a{' '}
            <span className="font-semibold text-white">{tabletBranchName}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-4">
          {/* Estado Online/Offline + Cola Dexie */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                syncState.online
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
              }`}
            >
              {syncState.online ? (
                <>
                  <Wifi className="w-3.5 h-3.5" /> Online
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5" /> Offline
                </>
              )}
            </div>

            {(syncState.pendingCount > 0 || pendingFaceChecks > 0) && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1.5 text-xs font-bold text-prussian">
                <CloudUpload className="w-3.5 h-3.5" />
                {pendingFaceChecks > 0
                  ? `Verificando ${pendingFaceChecks} rostro${
                      pendingFaceChecks > 1 ? 's' : ''
                    }...`
                  : `${syncState.pendingCount} pendiente${
                      syncState.pendingCount > 1 ? 's' : ''
                    }`}
              </span>
            )}

            <button
              type="button"
              onClick={() => void handleManualSync()}
              disabled={syncState.isSyncing}
              title="Sincronizar ahora"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50 transition cursor-pointer"
            >
              <RefreshCw
                className={`w-4 h-4 ${syncState.isSyncing ? 'animate-spin' : ''}`}
              />
              <span className="hidden md:inline">Sincronizar</span>
            </button>
          </div>

          {/* Reloj Tucumán */}
          <div className="text-right">
            <p className="text-xs text-slate-300 font-medium">
              {capitalizedDate}
            </p>
            <p className="text-2xl sm:text-3xl font-bold tabular-nums leading-tight">
              {timeDisplay}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            aria-label="Pantalla completa"
            title="Pantalla completa"
            className="p-2.5 rounded-xl bg-white/10 border border-white/15 text-slate-300 hover:text-white hover:bg-white/20 transition cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-5 h-5" />
            ) : (
              <Maximize2 className="w-5 h-5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setLogoutPassword('');
              setLogoutError('');
              setConfirmExitWithPending(false);
              setLogoutModalOpen(true);
            }}
            aria-label="Cerrar sesión de tablet (protegido)"
            title="Cerrar sesión (protegido)"
            className="p-2.5 rounded-xl bg-white/10 border border-white/15 text-slate-300 hover:text-white hover:bg-rose-500/40 transition cursor-pointer"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Selector de sucursal + buscador */}
      <div className="px-6 sm:px-8 pt-6 pb-2 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative inline-flex items-center min-w-[220px] max-w-xs flex-1">
            <MapPin className="w-4 h-4 text-slate-500 absolute left-3.5 pointer-events-none" />
            <select
              value={selectedBranchFilter}
              onChange={(e) => setSelectedBranchFilter(e.target.value)}
              aria-label="Buscar operarios por sucursal"
              className="w-full appearance-none bg-card border border-border rounded-xl pl-10 pr-10 py-3 text-sm font-medium text-prussian shadow-xs focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent cursor-pointer"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.id === branch?.id ? ' (Esta sucursal)' : ''}
                </option>
              ))}
              <option value={ALL_BRANCHES_VALUE}>
                Ver todas las sucursales
              </option>
            </select>
            <ChevronDown className="w-4 h-4 text-slate-500 absolute right-3.5 pointer-events-none" />
          </div>

          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              name="kiosk_employee_filter"
              autoComplete="off"
              data-lpignore="true"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar nombre o DNI..."
              className="w-full bg-card border border-border rounded-xl pl-10 pr-3.5 py-3 text-sm text-prussian placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-accent/25 focus:border-accent"
            />
          </div>

          {branch && selectedBranchFilter !== branch.id && (
            <span className="text-xs text-slate-500">
              Buscando en otra sucursal (el fichaje se guardará en{' '}
              <strong>{tabletBranchName}</strong>)
            </span>
          )}
        </div>

        <span className="hidden sm:inline-block text-xs font-medium text-slate-500">
          {visibleEmployees.length}{' '}
          {visibleEmployees.length === 1 ? 'operario' : 'operarios'}
        </span>
      </div>

      {/* Grilla de operarios */}
      <main className="flex-1 px-6 sm:px-8 py-5 overflow-y-auto">
        {visibleEmployees.length === 0 ? (
          <div className="max-w-md mx-auto mt-12 text-center bg-card border border-border rounded-2xl p-8">
            <p className="text-sm font-medium text-prussian">
              No hay operarios para mostrar en esta vista
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Probá seleccionando &ldquo;Ver todas las sucursales&rdquo; en el
              filtro superior.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5 max-w-6xl mx-auto">
            {visibleEmployees.map((emp) => {
              const shiftInfo =
                openShiftByEmployee.get(emp.id) || fallbackShiftInfo;
              const imgSrc = emp.cachedPhotoDataUrl || emp.photoUrl;
              const homeBranchName =
                branchNameById[emp.defaultBranchId] ||
                (emp.defaultBranchId === branch?.id
                  ? tabletBranchName
                  : 'Otra sucursal');

              return (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => setSelectedEmployee(emp)}
                  className="group relative bg-card border border-border rounded-2xl p-5 flex flex-col items-center gap-3.5 shadow-[0_1px_3px_rgba(32,44,57,0.06)] hover:border-prussian/40 hover:shadow-md active:scale-[0.98] transition cursor-pointer"
                >
                  {shiftInfo.hasOpenShift && (
                    <span className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      En turno
                    </span>
                  )}

                  <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-accent-soft border border-border flex items-center justify-center overflow-hidden group-hover:bg-prussian/10 transition">
                    {imgSrc ? (
                      <img
                        src={imgSrc}
                        alt={emp.fullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-2xl sm:text-3xl font-bold text-prussian">
                        {getInitials(emp.fullName)}
                      </span>
                    )}
                  </div>

                  <div className="text-center leading-tight">
                    <p className="text-base sm:text-lg font-semibold text-prussian line-clamp-2">
                      {emp.fullName}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {homeBranchName}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </main>

      {/* Modal real de fichaje (cámara + PIN auto-submit + Entrada/Salida + Dexie + face 1:1) */}
      {selectedEmployee && branch && company && (
        <OperatorPunchModal
          key={selectedEmployee.id}
          employee={selectedEmployee}
          homeBranchName={
            branchNameById[selectedEmployee.defaultBranchId] || tabletBranchName
          }
          branch={branch}
          company={company}
          shiftInfo={
            openShiftByEmployee.get(selectedEmployee.id) || fallbackShiftInfo
          }
          onClose={handleClosePunchModal}
          onPunchRegistered={handlePunchRegistered}
        />
      )}

      {/* Modal protegido de cierre de sesión con advertencia Dexie */}
      <Modal
        isOpen={logoutModalOpen}
        onClose={() => setLogoutModalOpen(false)}
        title="Cerrar sesión de la tablet"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleProtectedLogout} className="space-y-4">
          {syncState.pendingCount > 0 && (
            <div className="space-y-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
              <div className="flex items-start gap-2 font-bold">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  ¡Advertencia! Quedan {syncState.pendingCount} elemento(s)
                  pendiente(s) en la cola offline (Dexie) sin subir al servidor.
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    syncState.isSyncing ? 'animate-spin' : ''
                  }`}
                />
                Intentar sincronizar ahora
              </button>
              <label className="flex items-start gap-2 pt-1 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmExitWithPending}
                  onChange={(e) => setConfirmExitWithPending(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-amber-400"
                />
                <span>
                  Entiendo que existen fichajes pendientes en esta tablet y
                  deseo cerrar sesión igualmente.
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
              className="w-full rounded-lg border border-border py-2.5 pl-9 pr-3 text-sm text-prussian"
            />
          </div>

          {logoutError && (
            <p className="text-xs font-semibold text-rose-600">{logoutError}</p>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setLogoutModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={
                checkingLogout ||
                (syncState.pendingCount > 0 && !confirmExitWithPending)
              }
            >
              {checkingLogout ? 'Verificando...' : 'Confirmar salida'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default OperatorMainPage;
