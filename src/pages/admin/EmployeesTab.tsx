import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Edit3,
  KeyRound,
  Camera,
  Upload,
  CheckCircle2,
  AlertTriangle,
  User,
  Copy,
  TrendingUp,
  Trash2,
  Clock,
} from 'lucide-react';
import { branchRepo, employeeRepo, storageRepo } from '../../services';
import { useToast } from '../../components/ToastProvider';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { WeeklyScheduleCalendar } from '../../components/WeeklyScheduleCalendar';
import {
  BASE_MODES,
  BASE_MODE_LABELS,
  DEFAULT_PAYROLL_RULES,
  DEFAULT_SCHEDULE_REF,
  OVERTIME_ROUNDING,
  OVERTIME_ROUNDING_LABELS,
  OVERTIME_TRIGGERS,
  OVERTIME_TRIGGER_LABELS,
  PAY_PERIODS,
  PAY_PERIOD_LABELS,
} from '../../domain/constants';
import {
  clonePayrollRules,
  cloneWeeklySchedule,
  createDefaultWeeklySchedule,
  createEmployeeDTO,
  generateId,
  type BaseMode,
  type Branch,
  type Company,
  type Employee,
  type OvertimeRounding,
  type OvertimeTrigger,
  type PayPeriod,
  type PayrollRules,
  type WeeklySchedule,
} from '../../domain/models';
import { isValidPin, validateEmployee } from '../../domain/validators';
import { hashEmployeePin } from '../../utils/cryptoUtils';
import { captureVideoFrameBlob, compressImageFile } from '../../utils/imageUtils';
import { extractFaceDescriptor } from '../../services/face/faceService';

type FaceValidationStatus =
  | 'idle'
  | 'analyzing'
  | 'ok'
  | 'no_face'
  | 'multiple_faces'
  | 'error';

export function EmployeesTab({ company }: { company: Company }) {
  const { showToast } = useToast();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Modal Empleado (Alta/Edición)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<{
    fullName: string;
    nickname: string;
    dni: string;
    cuil: string;
    address: string;
    phone: string;
    email: string;
    jobTitle: string;
    defaultBranchId: string;
    rawPin: string;
    active: boolean;
    payrollRules: PayrollRules;
    useCustomSchedule: boolean;
    weeklySchedule: WeeklySchedule;
  }>({
    fullName: '',
    nickname: '',
    dni: '',
    cuil: '',
    address: '',
    phone: '',
    email: '',
    jobTitle: '',
    defaultBranchId: '',
    rawPin: '',
    active: true,
    payrollRules: clonePayrollRules(DEFAULT_PAYROLL_RULES),
    useCustomSchedule: false,
    weeklySchedule: createDefaultWeeklySchedule(DEFAULT_SCHEDULE_REF),
  });

  // Foto de legajo y descriptor facial (exige exactamente 1 rostro al subir/capturar)
  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [faceDescriptor, setFaceDescriptor] = useState<number[] | null>(null);
  const [faceStatus, setFaceStatus] = useState<FaceValidationStatus>('idle');
  const [detectedFacesCount, setDetectedFacesCount] = useState<number>(0);

  const [webcamActive, setWebcamActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Modal Blanqueo rápido de PIN
  const [pinModalEmp, setPinModalEmp] = useState<Employee | null>(null);
  const [newPin, setNewPin] = useState('');

  // Modal Eliminación física de empleado
  const [deletingEmp, setDeletingEmp] = useState<Employee | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);

  // Modal Actualización Masiva de Tarifas
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkMode, setBulkMode] = useState<'percent' | 'fixed'>('percent');
  const [bulkPercent, setBulkPercent] = useState<number>(10);
  const [bulkApplyBase, setBulkApplyBase] = useState(true);
  const [bulkApplyOvertime, setBulkApplyOvertime] = useState(true);
  const [bulkApplySunday, setBulkApplySunday] = useState(true);
  const [bulkFixedBase, setBulkFixedBase] = useState('');
  const [bulkFixedOvertime, setBulkFixedOvertime] = useState('');
  const [bulkFixedSunday, setBulkFixedSunday] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);

  const loadData = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const [emps, brs] = await Promise.all([
        employeeRepo.listByCompany(company.id),
        branchRepo.listByCompany(company.id),
      ]);
      setEmployees(emps);
      setBranches(brs);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al cargar empleados',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [company?.id, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const stopWebcam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setWebcamActive(false);
  }, []);

  useEffect(() => () => stopWebcam(), [stopWebcam]);

  // Los cupos cuentan TODOS los registros creados (activos + inactivos)
  const maxEmployees = company.plan?.maxEmployees ?? 1;
  const canCreate = employees.length < maxEmployees;

  const openNewEmployee = () => {
    if (!canCreate) {
      showToast(
        `Alcanzaste el cupo de ${maxEmployees} empleados (activos + inactivos). Eliminá un legajo o subí de plan.`,
        'error'
      );
      return;
    }
    stopWebcam();
    setEditingEmp(null);
    const defaultBranch = branches[0];
    setForm({
      fullName: '',
      nickname: '',
      dni: '',
      cuil: '',
      address: '',
      phone: '',
      email: '',
      jobTitle: '',
      defaultBranchId: defaultBranch?.id || '',
      rawPin: '',
      active: true,
      payrollRules: clonePayrollRules(DEFAULT_PAYROLL_RULES),
      useCustomSchedule: false,
      weeklySchedule: createDefaultWeeklySchedule(
        defaultBranch?.scheduleRef || DEFAULT_SCHEDULE_REF
      ),
    });
    setPhotoBlob(null);
    setPhotoPreviewUrl(null);
    setFaceDescriptor(null);
    setFaceStatus('idle');
    setDetectedFacesCount(0);
    setModalOpen(true);
  };

  const openEditEmployee = (emp: Employee) => {
    stopWebcam();
    setEditingEmp(emp);
    const empBranch = branches.find((b) => b.id === emp.defaultBranchId);
    const hasCustom = Boolean(emp.weeklySchedule);
    setForm({
      fullName: emp.fullName,
      nickname: emp.nickname || '',
      dni: emp.dni,
      cuil: emp.cuil || '',
      address: emp.address || '',
      phone: emp.phone || '',
      email: emp.email || '',
      jobTitle: emp.jobTitle || '',
      defaultBranchId: emp.defaultBranchId,
      rawPin: '',
      active: emp.active,
      payrollRules: clonePayrollRules(emp.payrollRules),
      useCustomSchedule: hasCustom,
      weeklySchedule:
        cloneWeeklySchedule(emp.weeklySchedule) ||
        createDefaultWeeklySchedule(empBranch?.scheduleRef || DEFAULT_SCHEDULE_REF),
    });
    setPhotoBlob(null);
    setPhotoPreviewUrl(emp.photoUrl || null);
    setFaceDescriptor(emp.faceDescriptor || null);
    setFaceStatus(emp.faceDescriptor ? 'ok' : 'idle');
    setDetectedFacesCount(emp.faceDescriptor ? 1 : 0);
    setModalOpen(true);
  };

  /**
   * Regla cerrada: al subir o capturar foto de legajo, exigir EXACTAMENTE 1 rostro claro.
   * Rechaza y descarta la foto si detecta 0 o > 1 rostro.
   */
  const processLegajoBlob = async (rawBlob: Blob) => {
    setFaceStatus('analyzing');
    setDetectedFacesCount(0);
    try {
      const compressed = await compressImageFile(rawBlob, {
        maxWidth: 480,
        maxHeight: 480,
        quality: 0.8,
      });

      const res = await extractFaceDescriptor(compressed);
      setDetectedFacesCount(res.faceCount);

      if (res.status === 'OK' && res.descriptor) {
        setPhotoBlob(compressed);
        setPhotoPreviewUrl(URL.createObjectURL(compressed));
        setFaceDescriptor(res.descriptor);
        setFaceStatus('ok');
        showToast('Rostro único validado y descriptor biométrico generado', 'success');
      } else if (res.status === 'MULTIPLE_FACES') {
        // Rechazar foto con más de 1 rostro
        setPhotoBlob(null);
        setFaceStatus('multiple_faces');
        showToast(
          `Foto rechazada: se detectaron ${res.faceCount} rostros. Subí una foto individual con exactamente 1 rostro.`,
          'error',
          5000
        );
      } else {
        // Rechazar foto con 0 rostros
        setPhotoBlob(null);
        setFaceStatus('no_face');
        showToast(
          'Foto rechazada: no se detectó ningún rostro claro. Probá de frente y con buena luz.',
          'error',
          5000
        );
      }
    } catch (err) {
      console.error(err);
      setPhotoBlob(null);
      setFaceStatus('error');
      showToast(
        'No se pudieron cargar los modelos faciales locales. Ejecutá `npm run download-models`.',
        'error'
      );
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processLegajoBlob(file);
  };

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setWebcamActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      showToast('No se pudo activar la cámara.', 'error');
    }
  };

  const takeWebcamPhoto = async () => {
    const blob = await captureVideoFrameBlob(videoRef.current, {
      width: 480,
      height: 480,
      quality: 0.85,
    });
    stopWebcam();
    if (blob) {
      await processLegajoBlob(blob);
    }
  };

  // UX: Copiar reglas de pago Y grilla semanal de otro empleado
  const handleCopyRulesAndScheduleFrom = (sourceEmpId: string) => {
    const src = employees.find((e) => e.id === sourceEmpId);
    if (!src) return;
    setForm((prev) => ({
      ...prev,
      payrollRules: clonePayrollRules(src.payrollRules),
      useCustomSchedule: Boolean(src.weeklySchedule),
      weeklySchedule:
        cloneWeeklySchedule(src.weeklySchedule) || prev.weeklySchedule,
    }));
    showToast(`Reglas y horarios copiados desde ${src.fullName}`, 'success');
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    const isNew = !editingEmp;
    const effectiveSchedule = form.useCustomSchedule
      ? cloneWeeklySchedule(form.weeklySchedule)
      : null;

    const errors = validateEmployee(
      {
        fullName: form.fullName,
        dni: form.dni,
        defaultBranchId: form.defaultBranchId,
        payrollRules: form.payrollRules,
        weeklySchedule: effectiveSchedule,
      },
      {
        requirePin: isNew,
        rawPin: form.rawPin,
      }
    );
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }

    setSaving(true);
    try {
      const employeeId = editingEmp?.id || generateId();
      let photoUrl = editingEmp?.photoUrl || null;
      if (photoBlob) {
        photoUrl = await storageRepo.uploadEmployeePhoto(
          company.id,
          employeeId,
          photoBlob
        );
      }

      const pinHash = isNew
        ? await hashEmployeePin(form.rawPin, employeeId)
        : editingEmp.pinHash;

      const dto = createEmployeeDTO({
        id: employeeId,
        companyId: company.id,
        fullName: form.fullName,
        nickname: form.nickname,
        dni: form.dni,
        cuil: form.cuil,
        address: form.address,
        phone: form.phone,
        email: form.email,
        jobTitle: form.jobTitle,
        defaultBranchId: form.defaultBranchId,
        pinHash,
        photoUrl,
        faceDescriptor,
        active: form.active,
        payrollRules: form.payrollRules,
        weeklySchedule: effectiveSchedule,
      });

      if (isNew) {
        await employeeRepo.create(company.id, dto);
        showToast(
          dto.faceDescriptor
            ? 'Empleado creado correctamente'
            : 'Empleado creado sin foto (sus fichajes abrirán alerta NO_REFERENCE hasta cargar foto válida)',
          'success',
          4500
        );
      } else {
        await employeeRepo.update(company.id, employeeId, {
          fullName: dto.fullName,
          nickname: dto.nickname,
          dni: dto.dni,
          cuil: dto.cuil,
          address: dto.address,
          phone: dto.phone,
          email: dto.email,
          jobTitle: dto.jobTitle,
          defaultBranchId: dto.defaultBranchId,
          photoUrl: dto.photoUrl,
          faceDescriptor: dto.faceDescriptor,
          active: dto.active,
          payrollRules: dto.payrollRules,
          weeklySchedule: dto.weeklySchedule,
        });
        showToast('Empleado actualizado correctamente', 'success');
      }

      stopWebcam();
      setModalOpen(false);
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando empleado',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinModalEmp) return;
    if (!isValidPin(newPin)) {
      showToast('El PIN debe tener exactamente 4 dígitos numéricos.', 'error');
      return;
    }
    try {
      const pinHash = await hashEmployeePin(newPin, pinModalEmp.id);
      await employeeRepo.update(company.id, pinModalEmp.id, { pinHash });
      showToast(`PIN blanqueado para ${pinModalEmp.fullName}`, 'success');
      setPinModalEmp(null);
      setNewPin('');
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error actualizando PIN',
        'error'
      );
    }
  };

  const handleDeleteEmployee = async () => {
    if (!deletingEmp) return;
    setConfirmDeleting(true);
    try {
      await employeeRepo.remove(company.id, deletingEmp.id);
      showToast(
        `Empleado "${deletingEmp.fullName}" eliminado físicamente (cupo liberado; fichajes históricos preservados).`,
        'success'
      );
      setDeletingEmp(null);
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error eliminando empleado',
        'error'
      );
    } finally {
      setConfirmDeleting(false);
    }
  };

  const openBulkModal = () => {
    setSelectedIds(employees.filter((e) => e.active).map((e) => e.id));
    setBulkMode('percent');
    setBulkPercent(10);
    setBulkApplyBase(true);
    setBulkApplyOvertime(true);
    setBulkApplySunday(true);
    setBulkFixedBase('');
    setBulkFixedOvertime('');
    setBulkFixedSunday('');
    setBulkModalOpen(true);
  };

  const toggleSelectEmp = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedIds.length === 0) {
      showToast('Seleccioná al menos un empleado.', 'error');
      return;
    }

    setSavingBulk(true);
    try {
      const updates = selectedIds
        .map((id) => employees.find((emp) => emp.id === id))
        .filter((emp): emp is Employee => Boolean(emp))
        .map((emp) => {
          const rules = clonePayrollRules(emp.payrollRules);
          if (bulkMode === 'percent') {
            const mult = 1 + Number(bulkPercent) / 100;
            if (bulkApplyBase) rules.baseAmount = Math.round(rules.baseAmount * mult);
            if (bulkApplyOvertime)
              rules.overtimeRate = Math.round(rules.overtimeRate * mult);
            if (bulkApplySunday)
              rules.sundayHolidayRate = Math.round(rules.sundayHolidayRate * mult);
          } else {
            if (bulkFixedBase !== '') rules.baseAmount = Number(bulkFixedBase);
            if (bulkFixedOvertime !== '')
              rules.overtimeRate = Number(bulkFixedOvertime);
            if (bulkFixedSunday !== '')
              rules.sundayHolidayRate = Number(bulkFixedSunday);
          }
          return { employeeId: emp.id, payrollRules: rules };
        });

      await employeeRepo.bulkUpdatePayrollRules(company.id, updates);
      showToast(
        `Tarifas actualizadas para ${updates.length} empleados (los fichajes pasados conservan su snapshot).`,
        'success'
      );
      setBulkModalOpen(false);
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error aplicando actualización masiva',
        'error'
      );
    } finally {
      setSavingBulk(false);
    }
  };

  const branchNameById = Object.fromEntries(branches.map((b) => [b.id, b.name]));
  const filteredEmployees = employees.filter((e) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      e.fullName.toLowerCase().includes(q) ||
      (e.nickname || '').toLowerCase().includes(q) ||
      String(e.dni).includes(q) ||
      (e.cuil || '').toLowerCase().includes(q) ||
      (e.jobTitle || '').toLowerCase().includes(q)
    );
  });

  if (loading) return <LoadingSpinner dark label="Cargando legajos de empleados..." />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">
            Empleados, Horarios y Reglas de Liquidación
          </h2>
          <p className="text-xs text-slate-400">
            Cupo utilizado: <strong className="text-white">{employees.length} / {maxEmployees}</strong> legajos
            (activos + inactivos).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar nombre o DNI..."
            className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={openBulkModal}
            disabled={employees.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <TrendingUp className="h-4 w-4" />
            Actualización Masiva de Tarifas
          </button>
          <button
            type="button"
            onClick={openNewEmployee}
            disabled={!canCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-sky-400 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Nuevo Empleado
          </button>
        </div>
      </div>

      <div className="admin-glass-card overflow-x-auto rounded-2xl">
        <table className="min-w-full divide-y divide-white/10 text-left text-sm">
          <thead className="bg-slate-950/45 text-xs uppercase text-slate-400">
            <tr>
              <th className="px-4 py-3">Empleado</th>
              <th className="px-4 py-3">Sucursal / Horario</th>
              <th className="px-4 py-3">Biometría</th>
              <th className="px-4 py-3">Reglas de pago</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {filteredEmployees.map((emp) => (
              <tr key={emp.id} className="hover:bg-slate-800/40">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    {emp.photoUrl ? (
                      <img
                        src={emp.photoUrl}
                        alt={emp.fullName}
                        className="h-10 w-10 rounded-full object-cover ring-1 ring-slate-700"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-800 text-slate-400">
                        <User className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <p className="font-semibold text-white">
                        {emp.fullName}
                        {emp.nickname ? (
                          <span className="ml-1.5 text-xs font-normal text-sky-300">
                            ({emp.nickname})
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-slate-400">
                        DNI {emp.dni}
                        {emp.jobTitle ? ` · ${emp.jobTitle}` : ''}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-200">
                  <p className="font-medium">
                    {branchNameById[emp.defaultBranchId] || 'Sucursal eliminada'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {emp.weeklySchedule ? 'Grilla semanal propia' : 'Hereda sucursal'}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {emp.faceDescriptor ? (
                    <StatusBadge dark variant="green">
                      Rostro OK
                    </StatusBadge>
                  ) : (
                    <StatusBadge dark variant="amber">
                      Sin foto (alerta)
                    </StatusBadge>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-slate-300">
                  <p className="font-semibold text-white">
                    {BASE_MODE_LABELS[emp.payrollRules?.baseMode]} · $
                    {Number(emp.payrollRules?.baseAmount || 0).toLocaleString('es-AR')} (
                    {PAY_PERIOD_LABELS[emp.payrollRules?.payPeriod]})
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Extras: {OVERTIME_TRIGGER_LABELS[emp.payrollRules?.overtimeTrigger]}
                    {emp.payrollRules?.overtimeTrigger !== OVERTIME_TRIGGERS.NINGUNO
                      ? ` (${emp.payrollRules?.overtimeLimitHours}h · $${Number(
                          emp.payrollRules?.overtimeRate || 0
                        ).toLocaleString('es-AR')})`
                      : ''}{' '}
                    · Dom/Fer: $
                    {Number(emp.payrollRules?.sundayHolidayRate || 0).toLocaleString('es-AR')}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge dark variant={emp.active ? 'green' : 'slate'}>
                    {emp.active ? 'Activo' : 'Inactivo'}
                  </StatusBadge>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPinModalEmp(emp);
                        setNewPin('');
                      }}
                      title="Blanquear PIN"
                      className="rounded-lg border border-slate-700 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEmployee(emp)}
                      title="Editar empleado"
                      className="rounded-lg border border-slate-700 bg-slate-800/70 p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingEmp(emp)}
                      title="Eliminar empleado físicamente (libera cupo)"
                      className="rounded-lg border border-rose-500/30 bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/25"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredEmployees.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                  No se encontraron empleados.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Alta/Edición Empleado */}
      <Modal
        dark
        open={modalOpen}
        onClose={() => {
          stopWebcam();
          setModalOpen(false);
        }}
        title={editingEmp ? `Editar — ${editingEmp.fullName}` : 'Nuevo Empleado'}
        maxWidthClass="max-w-4xl"
      >
        <form onSubmit={handleSaveEmployee} className="space-y-5">
          {/* Foto de legajo con validación estricta de exactamente 1 rostro */}
          <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-2xl border border-slate-700 bg-slate-900">
                {photoPreviewUrl ? (
                  <img
                    src={photoPreviewUrl}
                    alt="Legajo"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-slate-500">
                    <User className="h-10 w-10" />
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-2">
                <p className="text-sm font-bold text-white">
                  Foto de legajo (opcional al crear · exige exactamente 1 rostro claro)
                </p>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700">
                    <Upload className="h-3.5 w-3.5" />
                    Subir foto
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleFileChange(e)}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => (webcamActive ? stopWebcam() : void startWebcam())}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/30 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {webcamActive ? 'Cerrar cámara' : 'Tomar con cámara'}
                  </button>
                </div>

                {faceStatus === 'analyzing' && (
                  <p className="text-xs font-medium text-sky-400">
                    Analizando cantidad y claridad de rostros localmente...
                  </p>
                )}
                {faceStatus === 'ok' && (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Exactamente 1 rostro detectado · Descriptor (128 floats) listo.
                  </p>
                )}
                {faceStatus === 'no_face' && (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-rose-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Foto rechazada: 0 rostros detectados. Subí una foto frontal iluminada.
                  </p>
                )}
                {faceStatus === 'multiple_faces' && (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-rose-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Foto rechazada: se detectaron {detectedFacesCount} rostros (solo se permite 1).
                  </p>
                )}
                {faceStatus === 'idle' && !faceDescriptor && (
                  <p className="text-[11px] text-amber-400">
                    Podés guardar el empleado sin foto ahora, pero cada fichaje generará alerta pendiente (NO_REFERENCE) hasta cargar una foto válida.
                  </p>
                )}
              </div>
            </div>

            {webcamActive && (
              <div className="mt-3 flex flex-col items-center gap-2">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="h-52 w-64 rounded-xl bg-black object-cover"
                />
                <button
                  type="button"
                  onClick={() => void takeWebcamPhoto()}
                  className="rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
                >
                  Capturar foto
                </button>
              </div>
            )}
          </div>

          {/* Datos personales y laborales */}
          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-950/40 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Datos personales y laborales
            </h4>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Nombre y Apellido *
                </label>
                <input
                  type="text"
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Ej. Juan Pérez"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Apodo
                </label>
                <input
                  type="text"
                  value={form.nickname}
                  onChange={(e) => setForm({ ...form, nickname: e.target.value })}
                  placeholder="Ej. Juampi"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Puesto laboral
                </label>
                <input
                  type="text"
                  value={form.jobTitle}
                  onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                  placeholder="Ej. Vendedor / Cajero / Encargado"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  DNI (sin puntos) *
                </label>
                <input
                  type="text"
                  required
                  value={form.dni}
                  onChange={(e) =>
                    setForm({ ...form, dni: e.target.value.replace(/\D/g, '') })
                  }
                  placeholder="Ej. 31111111"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  CUIL
                </label>
                <input
                  type="text"
                  value={form.cuil}
                  onChange={(e) => setForm({ ...form, cuil: e.target.value })}
                  placeholder="Ej. 20-31111111-4"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Nro. de teléfono
                </label>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="Ej. 381 555-1234"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Domicilio
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Ej. San Martín 450, San Miguel de Tucumán"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Mail
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="empleado@empresa.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Sucursal por defecto *
                </label>
                <select
                  required
                  value={form.defaultBranchId}
                  onChange={(e) =>
                    setForm({ ...form, defaultBranchId: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                >
                  <option value="">Seleccionar...</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              {!editingEmp && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-300">
                    PIN inicial (4 dígitos) *
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={form.rawPin}
                    onChange={(e) =>
                      setForm({ ...form, rawPin: e.target.value.replace(/\D/g, '') })
                    }
                    placeholder="Ej. 1234"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Atajo: Copiar reglas y horarios de otro empleado */}
          {employees.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3.5 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                <Copy className="h-3.5 w-3.5" />
                Copiar reglas y horarios de otro empleado:
              </span>
              <select
                defaultValue=""
                onChange={(e) => handleCopyRulesAndScheduleFrom(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200"
              >
                <option value="">Elegir empleado plantilla...</option>
                {employees
                  .filter((e) => e.id !== editingEmp?.id)
                  .map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName}
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Grilla Horaria Semanal por Empleado */}
          <div className="space-y-3 rounded-2xl border border-slate-800 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-sky-400" />
                <h4 className="text-sm font-bold text-white">
                  Grilla Horaria Semanal (para alerta de llegada tarde LATE_IN)
                </h4>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                <input
                  type="checkbox"
                  checked={form.useCustomSchedule}
                  onChange={(e) =>
                    setForm({ ...form, useCustomSchedule: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-600 accent-sky-400"
                />
                Configurar grilla propia
              </label>
            </div>

            {!form.useCustomSchedule ? (
              <p className="text-xs text-slate-400">
                Sin grilla propia: este empleado hereda automáticamente la franja horaria de su sucursal (<code>Branch.scheduleRef</code>).
              </p>
            ) : (
              <WeeklyScheduleCalendar
                value={form.weeklySchedule}
                onChange={(nextSchedule) =>
                  setForm((prev) => ({ ...prev, weeklySchedule: nextSchedule }))
                }
                defaultBranchSchedule={
                  branches.find((b) => b.id === form.defaultBranchId)?.scheduleRef ||
                  DEFAULT_SCHEDULE_REF
                }
              />
            )}
          </div>

          {/* Reglas de pago */}
          <div className="space-y-3 rounded-2xl border border-slate-800 p-4">
            <h4 className="text-sm font-bold text-white">
              Reglas de Liquidación
            </h4>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Período de pago
                </label>
                <select
                  value={form.payrollRules.payPeriod}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        payPeriod: e.target.value as PayPeriod,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  {Object.values(PAY_PERIODS).map((p) => (
                    <option key={p} value={p}>
                      {PAY_PERIOD_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Modalidad base
                </label>
                <select
                  value={form.payrollRules.baseMode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        baseMode: e.target.value as BaseMode,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  {Object.values(BASE_MODES).map((m) => (
                    <option key={m} value={m}>
                      {BASE_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  {form.payrollRules.baseMode === BASE_MODES.POR_HORA
                    ? 'Valor hora normal ($)'
                    : 'Sueldo fijo del período ($)'}
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.payrollRules.baseAmount}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        baseAmount: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Disparador de extras
                </label>
                <select
                  value={form.payrollRules.overtimeTrigger}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        overtimeTrigger: e.target.value as OvertimeTrigger,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  {Object.values(OVERTIME_TRIGGERS).map((t) => (
                    <option key={t} value={t}>
                      {OVERTIME_TRIGGER_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Tope horas (
                  {form.payrollRules.overtimeTrigger === OVERTIME_TRIGGERS.TOPE_DIARIO
                    ? 'diario'
                    : 'semanal'}
                  )
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  disabled={form.payrollRules.overtimeTrigger === OVERTIME_TRIGGERS.NINGUNO}
                  value={form.payrollRules.overtimeLimitHours}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        overtimeLimitHours: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-40"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Valor hora extra ($)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.payrollRules.overtimeRate}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        overtimeRate: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Valor hora Dom/Feriado ($)
                </label>
                <input
                  type="number"
                  min={0}
                  value={form.payrollRules.sundayHolidayRate}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        sundayHolidayRate: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Redondeo de horas extras y Domingos/Feriados
                </label>
                <select
                  value={form.payrollRules.overtimeRounding}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      payrollRules: {
                        ...form.payrollRules,
                        overtimeRounding: e.target.value as OvertimeRounding,
                      },
                    })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                >
                  {Object.values(OVERTIME_ROUNDING).map((r) => (
                    <option key={r} value={r}>
                      {OVERTIME_ROUNDING_LABELS[r]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
              className="h-4 w-4 rounded border-slate-600 accent-sky-400"
            />
            Empleado activo (visible en la tablet Kiosco; los inactivos igualmente ocupan cupo)
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                stopWebcam();
                setModalOpen(false);
              }}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-sky-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {saving ? 'Guardando...' : 'Guardar empleado'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Blanqueo rápido de PIN */}
      <Modal
        dark
        open={Boolean(pinModalEmp)}
        onClose={() => setPinModalEmp(null)}
        title={`Blanquear PIN — ${pinModalEmp?.fullName || ''}`}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleResetPin} className="space-y-4">
          <p className="text-xs text-slate-400">
            Ingresá el nuevo PIN de 4 dígitos. Se guardará cifrado con SHA-256 + salt único del empleado.
          </p>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            required
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            placeholder="Nuevo PIN (4 dígitos)"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-center text-lg font-bold tracking-[0.5em] text-white"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPinModalEmp(null)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400"
            >
              Guardar PIN
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Eliminación Física de Empleado */}
      <Modal
        dark
        open={Boolean(deletingEmp)}
        onClose={() => setDeletingEmp(null)}
        title="Eliminar empleado"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            ¿Confirmás eliminar físicamente el legajo de{' '}
            <strong className="text-white">{deletingEmp?.fullName}</strong> (DNI {deletingEmp?.dni})?
          </p>
          <p className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
            Esta acción <strong className="text-slate-200">libera el cupo</strong> del plan. Sus fichajes históricos
            permanecerán intactos y seguirán liquidándose con su nombre y reglas congeladas.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeletingEmp(null)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={confirmDeleting}
              onClick={() => void handleDeleteEmployee()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {confirmDeleting ? 'Eliminando...' : 'Eliminar definitivamente'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Modal Actualización Masiva de Tarifas */}
      <Modal
        dark
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        title="Actualización Masiva de Tarifas"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleBulkUpdate} className="space-y-4">
          <p className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3 text-xs text-sky-200">
            Actualiza únicamente las reglas futuras de los empleados seleccionados. Los fichajes pasados conservan su <strong>payrollSnapshot</strong> congelado.
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setBulkMode('percent')}
              className={`flex-1 rounded-xl border py-2 text-xs font-bold ${
                bulkMode === 'percent'
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              Aplicar % de aumento
            </button>
            <button
              type="button"
              onClick={() => setBulkMode('fixed')}
              className={`flex-1 rounded-xl border py-2 text-xs font-bold ${
                bulkMode === 'fixed'
                  ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                  : 'border-slate-700 text-slate-400 hover:text-white'
              }`}
            >
              Fijar nuevos montos ($)
            </button>
          </div>

          {bulkMode === 'percent' ? (
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-300">
                  Porcentaje de aumento (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={bulkPercent}
                  onChange={(e) => setBulkPercent(Number(e.target.value))}
                  className="w-40 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
              <div className="flex flex-wrap gap-4 text-xs font-medium text-slate-300">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={bulkApplyBase}
                    onChange={(e) => setBulkApplyBase(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Monto base / hora normal
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={bulkApplyOvertime}
                    onChange={(e) => setBulkApplyOvertime(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Hora extra
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={bulkApplySunday}
                    onChange={(e) => setBulkApplySunday(e.target.checked)}
                    className="accent-sky-400"
                  />
                  Hora Domingo / Feriado
                </label>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Nuevo base $ (vacío = sin cambio)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bulkFixedBase}
                  onChange={(e) => setBulkFixedBase(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Nueva extra $ (vacío = sin cambio)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bulkFixedOvertime}
                  onChange={(e) => setBulkFixedOvertime(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-400">
                  Nuevo Dom/Fer $ (vacío = sin cambio)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bulkFixedSunday}
                  onChange={(e) => setBulkFixedSunday(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-bold text-slate-300">
                Empleados seleccionados ({selectedIds.length}/{employees.length})
              </p>
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(
                    selectedIds.length === employees.length
                      ? []
                      : employees.map((e) => e.id)
                  )
                }
                className="text-xs font-semibold text-sky-400 hover:underline"
              >
                {selectedIds.length === employees.length
                  ? 'Deseleccionar todos'
                  : 'Seleccionar todos'}
              </button>
            </div>
            <div className="max-h-48 divide-y divide-slate-800 overflow-y-auto rounded-xl border border-slate-800 bg-slate-950/60">
              {employees.map((emp) => (
                <label
                  key={emp.id}
                  className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs hover:bg-slate-800/50"
                >
                  <span className="flex items-center gap-2 font-medium text-white">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(emp.id)}
                      onChange={() => toggleSelectEmp(emp.id)}
                      className="accent-sky-400"
                    />
                    {emp.fullName}
                  </span>
                  <span className="text-slate-400">
                    Base ${emp.payrollRules?.baseAmount} · Extra ${emp.payrollRules?.overtimeRate} · Dom ${emp.payrollRules?.sundayHolidayRate}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setBulkModalOpen(false)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingBulk}
              className="rounded-xl bg-emerald-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {savingBulk ? 'Aplicando...' : 'Aplicar actualización'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
