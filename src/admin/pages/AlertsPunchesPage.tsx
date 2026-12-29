import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Filter,
  Info,
  LogOut as CloseShiftIcon,
  RefreshCw,
  ScanFace,
  User,
} from 'lucide-react';
import { branchRepo, employeeRepo, punchRepo, storageRepo } from '../../services';
import { verifyFace1to1 } from '../../services/face/faceService';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../shared/components/ToastProvider';
import Modal from '../../shared/components/Modal';
import Button from '../../shared/components/Button';
import {
  StatusBadge,
  type BadgeVariant,
} from '../../shared/components/StatusBadge';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import { StoredPhoto } from '../../shared/components/StoredPhoto';
import {
  ALERT_TRIGGERING_FLAGS,
  FACE_MATCH_STATUS,
  INFO_ONLY_FLAGS,
  PUNCH_FLAGS,
  PUNCH_FLAG_LABELS,
  PUNCH_TYPES,
  hasAlertTriggeringFlag,
} from '../../domain/constants';
import {
  createPunchDTO,
  type Branch,
  type Employee,
  type Punch,
  type PunchFlag,
} from '../../domain/models';
import {
  buildOperationalRangeISO,
  buildTucumanISO,
  formatTucumanDateTime,
  formatTucumanTime,
  getDateRangePreset,
  getTucumanDateKey,
  nowTucumanISO,
} from '../../utils/timezone';
import type { AdminOutletContext } from '../layouts/AdminLayout';

function getFlagBadgeVariant(flag: PunchFlag): BadgeVariant {
  if ((INFO_ONLY_FLAGS as readonly string[]).includes(flag)) {
    return 'slate';
  }
  if (
    flag === PUNCH_FLAGS.FACE_MISMATCH ||
    flag === PUNCH_FLAGS.INCOMPLETE_SHIFT ||
    flag === PUNCH_FLAGS.NO_FACE
  ) {
    return 'red';
  }
  return 'amber';
}

function AlertsPunchesPage() {
  const { company } = useOutletContext<AdminOutletContext>();
  const { user } = useAuth();
  const { showToast } = useToast();

  const defaultRange = getDateRangePreset('this_week');
  const [subTab, setSubTab] = useState<'alerts' | 'all'>('alerts');
  const [fromDate, setFromDate] = useState(defaultRange.from);
  const [toDate, setToDate] = useState(defaultRange.to);
  const [branchFilter, setBranchFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [flagFilter, setFlagFilter] = useState<PunchFlag | ''>('');

  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [punches, setPunches] = useState<Punch[]>([]);
  const [loading, setLoading] = useState(true);

  const [editPunch, setEditPunch] = useState<Punch | null>(null);
  const [editMode, setEditMode] = useState<'edit_time' | 'close_orphan'>(
    'edit_time'
  );
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editReason, setEditReason] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [verifyingPunchIds, setVerifyingPunchIds] = useState<
    Record<string, boolean>
  >({});
  const [verifyingAllPending, setVerifyingAllPending] = useState(false);

  const loadCatalogs = useCallback(async () => {
    if (!company?.id) return;
    const [brs, emps] = await Promise.all([
      branchRepo.listByCompany(company.id),
      employeeRepo.listByCompany(company.id),
    ]);
    setBranches(brs);
    setEmployees(emps);
  }, [company?.id]);

  const loadPunches = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const { fromISO, toISO } = buildOperationalRangeISO(fromDate, toDate);
      if (subTab === 'alerts') {
        const list = await punchRepo.getPendingAlerts(company.id, {
          branchId: branchFilter,
          employeeId: employeeFilter,
          flag: flagFilter,
        });
        setPunches(list);
      } else {
        let list = await punchRepo.getByRange(company.id, {
          fromISO,
          toISO,
          branchId: branchFilter,
          employeeId: employeeFilter,
        });
        if (flagFilter) {
          list = list.filter((p) => (p.flags || []).includes(flagFilter));
        }
        setPunches(list);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al cargar fichajes',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [
    company?.id,
    subTab,
    fromDate,
    toDate,
    branchFilter,
    employeeFilter,
    flagFilter,
    showToast,
  ]);

  useEffect(() => {
    void loadCatalogs();
  }, [loadCatalogs]);

  useEffect(() => {
    void loadPunches();
  }, [loadPunches]);

  const employeeMap = Object.fromEntries(employees.map((e) => [e.id, e]));

  const handleResolveAlert = async (punch: Punch) => {
    try {
      await punchRepo.update(company.id, punch.id, { alertResolved: true });
      showToast('Alerta aprobada/descartada', 'success');
      await loadPunches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al resolver alerta',
        'error'
      );
    }
  };

  const runFaceReverification = async (
    punch: Punch,
    { silentToast = false } = {}
  ): Promise<boolean> => {
    const emp = employeeMap[punch.employeeId];
    if (!emp?.faceDescriptor || emp.faceDescriptor.length !== 128) {
      if (!silentToast) {
        showToast(
          'El empleado no tiene descriptor facial de legajo cargado.',
          'error'
        );
      }
      return false;
    }
    if (!punch.photoUrl) {
      if (!silentToast) {
        showToast('Este fichaje no tiene foto para analizar.', 'error');
      }
      return false;
    }

    setVerifyingPunchIds((prev) => ({ ...prev, [punch.id]: true }));
    try {
      const resolvedUrl = await storageRepo.resolvePhotoUrl(
        company.id,
        punch.photoUrl
      );
      if (!resolvedUrl) {
        if (!silentToast) {
          showToast('No se pudo cargar la foto del fichaje.', 'error');
        }
        return false;
      }

      const resp = await fetch(resolvedUrl);
      const blob = await resp.blob();
      const threshold = company.faceMatchThreshold ?? 0.55;
      const res = await verifyFace1to1({
        capturedBlob: blob,
        referenceDescriptor: emp.faceDescriptor,
        threshold,
      });

      const cleanedFlags = (punch.flags || []).filter(
        (f) =>
          f !== PUNCH_FLAGS.FACE_MISMATCH &&
          f !== PUNCH_FLAGS.NO_FACE &&
          f !== PUNCH_FLAGS.NO_REFERENCE
      );
      const nextFlags = new Set<PunchFlag>(cleanedFlags);
      let nextAlertResolved = punch.alertResolved;

      if (res.status === FACE_MATCH_STATUS.MISMATCH) {
        nextFlags.add(PUNCH_FLAGS.FACE_MISMATCH);
        nextAlertResolved = false;
      } else if (res.status === FACE_MATCH_STATUS.NO_FACE) {
        nextFlags.add(PUNCH_FLAGS.NO_FACE);
        nextAlertResolved = false;
      }

      await punchRepo.update(company.id, punch.id, {
        faceMatchStatus: res.status,
        faceMatchDistance: res.distance,
        flags: Array.from(nextFlags),
        alertResolved: nextAlertResolved,
      });

      if (!silentToast) {
        const distText =
          res.distance !== null ? ` (distancia: ${res.distance.toFixed(3)})` : '';
        showToast(
          `Chequeo facial actualizado: ${res.status}${distText}`,
          res.status === FACE_MATCH_STATUS.MATCH ? 'success' : 'info'
        );
      }
      return true;
    } catch (err) {
      if (!silentToast) {
        showToast(
          err instanceof Error ? err.message : 'Error al re-verificar rostro',
          'error'
        );
      }
      return false;
    } finally {
      setVerifyingPunchIds((prev) => ({ ...prev, [punch.id]: false }));
    }
  };

  const handleReverifySingle = async (punch: Punch) => {
    const ok = await runFaceReverification(punch);
    if (ok) await loadPunches();
  };

  const pendingOrNoFacePunches = punches.filter(
    (p) =>
      Boolean(p.photoUrl) &&
      Boolean(employeeMap[p.employeeId]?.faceDescriptor?.length === 128) &&
      (p.faceMatchStatus === FACE_MATCH_STATUS.PENDING ||
        p.faceMatchStatus === FACE_MATCH_STATUS.NO_FACE)
  );

  const handleReverifyAllPending = async () => {
    if (pendingOrNoFacePunches.length === 0) return;
    setVerifyingAllPending(true);
    let updatedCount = 0;
    try {
      for (const p of pendingOrNoFacePunches) {
        const ok = await runFaceReverification(p, { silentToast: true });
        if (ok) updatedCount += 1;
      }
      showToast(
        `Se re-verificaron ${updatedCount} de ${pendingOrNoFacePunches.length} fichaje(s).`,
        'success'
      );
      await loadPunches();
    } finally {
      setVerifyingAllPending(false);
    }
  };

  const openEditModal = (
    punch: Punch,
    mode: 'edit_time' | 'close_orphan' = 'edit_time'
  ) => {
    setEditPunch(punch);
    setEditMode(mode);
    setEditDate(getTucumanDateKey(punch.effectiveTimestamp));
    setEditTime(
      mode === 'close_orphan'
        ? '19:00'
        : formatTucumanTime(punch.effectiveTimestamp)
    );
    setEditReason('');
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editPunch) return;
    if (!editReason.trim() || editReason.trim().length < 4) {
      showToast(
        'Debés ingresar un motivo obligatorio (mín. 4 caracteres).',
        'error'
      );
      return;
    }

    setSavingEdit(true);
    try {
      const newISO = buildTucumanISO(editDate, editTime);
      const nowISO = nowTucumanISO();
      const editor = user?.email || user?.displayName || 'admin';

      if (editMode === 'edit_time') {
        const auditEntry = {
          editedBy: editor,
          editedAt: nowISO,
          previousTimestamp: editPunch.effectiveTimestamp,
          newTimestamp: newISO,
          reason: editReason.trim(),
        };
        await punchRepo.update(company.id, editPunch.id, {
          effectiveTimestamp: newISO,
          alertResolved: true,
          auditLog: [...(editPunch.auditLog || []), auditEntry],
        });
        showToast('Horario actualizado con registro en auditoría', 'success');
      } else {
        const emp = employeeMap[editPunch.employeeId];
        const outDTO = createPunchDTO({
          companyId: company.id,
          branchId: editPunch.branchId,
          branchName: editPunch.branchName,
          employeeId: editPunch.employeeId,
          employeeName: editPunch.employeeName,
          shiftId: editPunch.shiftId,
          type: PUNCH_TYPES.OUT,
          deviceTimestamp: newISO,
          effectiveTimestamp: newISO,
          offlineSync: false,
          photoUrl: null,
          photoPending: false,
          faceMatchStatus: FACE_MATCH_STATUS.NO_REFERENCE,
          flags: [],
          alertResolved: true,
          payrollSnapshot: editPunch.payrollSnapshot || emp?.payrollRules,
          auditLog: [
            {
              editedBy: editor,
              editedAt: nowISO,
              previousTimestamp: '',
              newTimestamp: newISO,
              reason: `Cierre manual de turno huérfano: ${editReason.trim()}`,
            },
          ],
        });

        await punchRepo.createIdempotent(company.id, outDTO, {
          useServerEffectiveTime: false,
        });

        const cleanedFlags = (editPunch.flags || []).filter(
          (f) => f !== PUNCH_FLAGS.INCOMPLETE_SHIFT
        );
        await punchRepo.update(company.id, editPunch.id, {
          flags: cleanedFlags,
          alertResolved: true,
          auditLog: [
            ...(editPunch.auditLog || []),
            {
              editedBy: editor,
              editedAt: nowISO,
              previousTimestamp: editPunch.effectiveTimestamp,
              newTimestamp: editPunch.effectiveTimestamp,
              reason: `Turno cerrado manualmente a las ${editTime}: ${editReason.trim()}`,
            },
          ],
        });
        showToast('Turno huérfano cerrado correctamente', 'success');
      }

      setEditPunch(null);
      await loadPunches();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando edición',
        'error'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const flagFilterOptions: readonly PunchFlag[] =
    subTab === 'alerts'
      ? ALERT_TRIGGERING_FLAGS
      : (Object.values(PUNCH_FLAGS) as PunchFlag[]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl bg-accent-soft border border-border p-1">
          <button
            type="button"
            onClick={() => {
              setSubTab('alerts');
              if (
                flagFilter &&
                !(ALERT_TRIGGERING_FLAGS as readonly string[]).includes(
                  flagFilter
                )
              ) {
                setFlagFilter('');
              }
            }}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition cursor-pointer ${
              subTab === 'alerts'
                ? 'bg-white text-prussian shadow-sm'
                : 'text-slate-600 hover:text-prussian'
            }`}
          >
            Alertas Pendientes
          </button>
          <button
            type="button"
            onClick={() => setSubTab('all')}
            className={`rounded-lg px-4 py-2 text-xs font-bold transition cursor-pointer ${
              subTab === 'all'
                ? 'bg-white text-prussian shadow-sm'
                : 'text-slate-600 hover:text-prussian'
            }`}
          >
            Todos los Fichajes
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {pendingOrNoFacePunches.length > 0 && (
            <Button
              type="button"
              disabled={verifyingAllPending}
              onClick={() => void handleReverifyAllPending()}
              className="bg-accent hover:bg-accent-hover text-white text-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  verifyingAllPending ? 'animate-spin' : ''
                }`}
              />
              Re-verificar rostros pendientes / sin rostro (
              {pendingOrNoFacePunches.length})
            </Button>
          )}
          <p className="text-[11px] text-slate-500">
            Alertas: Rostro, Sin foto, Turno incompleto, Offline, Jornada
            extensa, Llegada tarde.
          </p>
        </div>
      </div>

      <div className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(14,22,41,0.04)] sm:grid-cols-2 lg:grid-cols-5">
        {subTab === 'all' && (
          <>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Desde
              </label>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-1.5 text-xs text-prussian"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Hasta
              </label>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-1.5 text-xs text-prussian"
              />
            </div>
          </>
        )}

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            Sucursal
          </label>
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="w-full rounded-lg border border-border bg-white px-3 py-1.5 text-xs text-prussian"
          >
            <option value="">Todas</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            Empleado
          </label>
          <select
            value={employeeFilter}
            onChange={(e) => setEmployeeFilter(e.target.value)}
            className="w-full rounded-lg border border-border bg-white px-3 py-1.5 text-xs text-prussian"
          >
            <option value="">Todos</option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.fullName}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
            Etiqueta / Alerta
          </label>
          <select
            value={flagFilter}
            onChange={(e) => setFlagFilter(e.target.value as PunchFlag | '')}
            className="w-full rounded-lg border border-border bg-white px-3 py-1.5 text-xs text-prussian"
          >
            <option value="">Todas</option>
            {flagFilterOptions.map((f) => (
              <option key={f} value={f}>
                {PUNCH_FLAG_LABELS[f]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingSpinner label="Cargando eventos..." />
      ) : punches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white p-10 text-center text-sm text-slate-500">
          <Filter className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          {subTab === 'alerts'
            ? '¡Excelente! No hay alertas pendientes con los filtros aplicados.'
            : 'No se encontraron fichajes en el rango seleccionado.'}
        </div>
      ) : (
        <div className="space-y-3">
          {punches.map((punch) => {
            const emp = employeeMap[punch.employeeId];
            const hasPendingAlert =
              !punch.alertResolved && hasAlertTriggeringFlag(punch.flags);
            const isFaceAlert =
              (punch.flags || []).includes(PUNCH_FLAGS.FACE_MISMATCH) ||
              (punch.flags || []).includes(PUNCH_FLAGS.NO_FACE) ||
              (punch.flags || []).includes(PUNCH_FLAGS.NO_REFERENCE);
            const isIncomplete =
              punch.type === PUNCH_TYPES.IN &&
              (punch.flags || []).includes(PUNCH_FLAGS.INCOMPLETE_SHIFT);

            return (
              <div
                key={punch.id}
                className="rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(14,22,41,0.04)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge
                        variant={punch.type === PUNCH_TYPES.IN ? 'green' : 'blue'}
                      >
                        {punch.type === PUNCH_TYPES.IN ? 'ENTRADA' : 'SALIDA'}
                      </StatusBadge>
                      <h4 className="font-bold text-prussian">
                        {punch.employeeName}
                      </h4>
                      {!emp && <StatusBadge variant="slate">Baja</StatusBadge>}
                      <span className="text-xs text-slate-500">
                        · {punch.branchName}
                      </span>
                    </div>

                    <p className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-prussian">
                      <Clock className="h-3.5 w-3.5 text-slate-400" />
                      {formatTucumanDateTime(punch.effectiveTimestamp)}
                      {punch.offlineSync ? (
                        <span className="ml-1 text-[11px] font-normal text-amber-700">
                          (hora dispositivo offline · servidor:{' '}
                          {punch.serverTimestamp
                            ? formatTucumanTime(punch.serverTimestamp)
                            : 'pendiente'}
                          )
                        </span>
                      ) : (
                        <span className="ml-1 text-[11px] font-normal text-emerald-700">
                          (hora servidor verificada)
                        </span>
                      )}
                    </p>

                    {(punch.flags || []).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {punch.flags.map((flag) => {
                          const isInfoOnly = (
                            INFO_ONLY_FLAGS as readonly string[]
                          ).includes(flag);
                          return (
                            <StatusBadge
                              key={flag}
                              variant={getFlagBadgeVariant(flag)}
                            >
                              {isInfoOnly ? (
                                <Info className="h-3 w-3" />
                              ) : (
                                <AlertTriangle className="h-3 w-3" />
                              )}
                              {PUNCH_FLAG_LABELS[flag] || flag}
                            </StatusBadge>
                          );
                        })}
                        {punch.alertResolved &&
                          hasAlertTriggeringFlag(punch.flags) && (
                            <StatusBadge variant="green">Resuelta</StatusBadge>
                          )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {hasPendingAlert && (
                      <button
                        type="button"
                        onClick={() => void handleResolveAlert(punch)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Aprobar / Descartar
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => openEditModal(punch, 'edit_time')}
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar hora
                    </button>

                    {isIncomplete && (
                      <button
                        type="button"
                        onClick={() => openEditModal(punch, 'close_orphan')}
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-200 cursor-pointer"
                      >
                        <CloseShiftIcon className="h-3.5 w-3.5" />
                        Cerrar turno huérfano
                      </button>
                    )}
                  </div>
                </div>

                {(isFaceAlert || punch.photoUrl) && (
                  <div className="mt-3 flex flex-wrap items-center gap-4 rounded-xl bg-canvas border border-border p-3">
                    <div className="flex items-center gap-3">
                      <div className="text-center">
                        <p className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                          Foto Legajo
                        </p>
                        <StoredPhoto
                          companyId={company.id}
                          src={emp?.photoUrl}
                          alt="Legajo"
                          className="h-24 w-24 rounded-xl border border-border object-cover"
                          fallback={
                            <div className="flex h-24 w-24 items-center justify-center rounded-xl border border-border bg-white text-slate-300">
                              <User className="h-8 w-8" />
                            </div>
                          }
                        />
                      </div>

                      <div className="text-center">
                        <p className="mb-1 text-[10px] font-bold uppercase text-slate-500">
                          Foto Fichaje
                        </p>
                        <StoredPhoto
                          companyId={company.id}
                          src={punch.photoUrl}
                          alt="Fichaje"
                          className="h-24 w-32 rounded-xl border border-border object-cover"
                          fallback={
                            <div className="flex h-24 w-32 items-center justify-center rounded-xl border border-border bg-white text-xs text-slate-400">
                              {punch.photoPending ? 'Subiendo...' : 'Sin foto'}
                            </div>
                          }
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 text-xs text-slate-600">
                      <p className="flex items-center gap-1.5">
                        <strong>Estado facial:</strong>{' '}
                        <StatusBadge
                          variant={
                            punch.faceMatchStatus === FACE_MATCH_STATUS.MATCH
                              ? 'green'
                              : punch.faceMatchStatus ===
                                  FACE_MATCH_STATUS.MISMATCH ||
                                punch.faceMatchStatus ===
                                  FACE_MATCH_STATUS.NO_FACE
                              ? 'red'
                              : 'amber'
                          }
                        >
                          {punch.faceMatchStatus}
                        </StatusBadge>
                      </p>
                      {punch.faceMatchDistance !== null &&
                        punch.faceMatchDistance !== undefined && (
                          <p>
                            <strong>Distancia euclidiana:</strong>{' '}
                            {Number(punch.faceMatchDistance).toFixed(3)} (umbral:{' '}
                            {company.faceMatchThreshold ?? 0.55})
                          </p>
                        )}
                      {punch.photoUrl && emp?.faceDescriptor?.length === 128 && (
                        <button
                          type="button"
                          disabled={Boolean(verifyingPunchIds[punch.id])}
                          onClick={() => void handleReverifySingle(punch)}
                          className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-1 text-[11px] font-semibold text-prussian hover:bg-accent-soft disabled:opacity-50 cursor-pointer"
                        >
                          <ScanFace
                            className={`h-3.5 w-3.5 ${
                              verifyingPunchIds[punch.id] ? 'animate-pulse' : ''
                            }`}
                          />
                          {verifyingPunchIds[punch.id]
                            ? 'Verificando rostro...'
                            : 'Re-verificar rostro ahora'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {(punch.auditLog || []).length > 0 && (
                  <div className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-[11px] text-prussian">
                    <strong>Auditoría:</strong>{' '}
                    {punch.auditLog.map((a, i) => (
                      <span key={i}>
                        {i > 0 ? ' | ' : ''}
                        {a.reason} ({a.editedBy},{' '}
                        {formatTucumanDateTime(a.editedAt)})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={Boolean(editPunch)}
        onClose={() => setEditPunch(null)}
        title={
          editMode === 'close_orphan'
            ? `Cerrar turno huérfano — ${editPunch?.employeeName || ''}`
            : `Editar horario — ${editPunch?.employeeName || ''}`
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Fecha
              </label>
              <input
                type="date"
                required
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Hora ({editMode === 'close_orphan' ? 'Salida' : 'Efectiva'})
              </label>
              <input
                type="time"
                required
                value={editTime}
                onChange={(e) => setEditTime(e.target.value)}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Motivo obligatorio (se guarda en auditLog)
            </label>
            <textarea
              required
              rows={3}
              value={editReason}
              onChange={(e) => setEditReason(e.target.value)}
              placeholder="Ej. Empleado olvidó marcar salida, confirmado por encargado."
              className="w-full rounded-lg border border-border px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditPunch(null)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={savingEdit}
              className="bg-accent hover:bg-accent-hover text-white"
            >
              {savingEdit ? 'Guardando...' : 'Confirmar cambio'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default AlertsPunchesPage;
