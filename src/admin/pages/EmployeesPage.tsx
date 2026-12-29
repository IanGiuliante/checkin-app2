import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  KeyRound,
  Plus,
  Trash2,
  TrendingUp,
  Upload,
  User,
  X,
} from 'lucide-react';
import { branchRepo, employeeRepo, storageRepo } from '../../services';
import { useToast } from '../../shared/components/ToastProvider';
import Modal from '../../shared/components/Modal';
import Button from '../../shared/components/Button';
import { StatusBadge } from '../../shared/components/StatusBadge';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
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
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
  type WeekdayKey,
} from '../../domain/constants';
import {
  clonePayrollRules,
  cloneWeeklySchedule,
  createDefaultWeeklySchedule,
  createEmployeeDTO,
  generateId,
  type BaseMode,
  type Branch,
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
import type { AdminOutletContext } from '../layouts/AdminLayout';

type FaceValidationStatus =
  | 'idle'
  | 'analyzing'
  | 'ok'
  | 'no_face'
  | 'multiple_faces'
  | 'error';

function EmployeesPage() {
  const { company } = useOutletContext<AdminOutletContext>();
  const { showToast } = useToast();

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<{
    fullName: string;
    dni: string;
    defaultBranchId: string;
    rawPin: string;
    active: boolean;
    payrollRules: PayrollRules;
    useCustomSchedule: boolean;
    weeklySchedule: WeeklySchedule;
  }>({
    fullName: '',
    dni: '',
    defaultBranchId: '',
    rawPin: '',
    active: true,
    payrollRules: clonePayrollRules(DEFAULT_PAYROLL_RULES),
    useCustomSchedule: false,
    weeklySchedule: createDefaultWeeklySchedule(DEFAULT_SCHEDULE_REF),
  });

  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [faceDescriptor, setFaceDescriptor] = useState<number[] | null>(null);
  const [faceStatus, setFaceStatus] = useState<FaceValidationStatus>('idle');
  const [detectedFacesCount, setDetectedFacesCount] = useState<number>(0);

  const [webcamActive, setWebcamActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [pinModalEmp, setPinModalEmp] = useState<Employee | null>(null);
  const [newPin, setNewPin] = useState('');

  const [deletingEmp, setDeletingEmp] = useState<Employee | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);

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
      dni: '',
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
      dni: emp.dni,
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
        showToast(
          'Rostro único validado y descriptor biométrico generado',
          'success'
        );
      } else if (res.status === 'MULTIPLE_FACES') {
        setPhotoBlob(null);
        setFaceStatus('multiple_faces');
        showToast(
          `Foto rechazada: se detectaron ${res.faceCount} rostros. Subí una foto individual con exactamente 1 rostro.`,
          'error',
          5000
        );
      } else {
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

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processLegajoBlob(file);
  };

  const startWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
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

  const handleCopyMondayToWeekdays = () => {
    setForm((prev) => {
      const monSlots = prev.weeklySchedule.mon.map((s) => ({ ...s }));
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          tue: monSlots.map((s) => ({ ...s })),
          wed: monSlots.map((s) => ({ ...s })),
          thu: monSlots.map((s) => ({ ...s })),
          fri: monSlots.map((s) => ({ ...s })),
        },
      };
    });
    showToast('Franjas del Lunes copiadas de Lunes a Viernes', 'success');
  };

  const handleAddSlot = (day: WeekdayKey) => {
    setForm((prev) => {
      const current = prev.weeklySchedule[day];
      if (current.length >= 2) return prev;
      const nextSlot =
        current.length === 0
          ? { start: '08:30', end: '12:30' }
          : { start: '16:30', end: '20:30' };
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [day]: [...current, nextSlot],
        },
      };
    });
  };

  const handleUpdateSlot = (
    day: WeekdayKey,
    idx: number,
    field: 'start' | 'end',
    value: string
  ) => {
    setForm((prev) => {
      const updated = prev.weeklySchedule[day].map((s, i) =>
        i === idx ? { ...s, [field]: value } : s
      );
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [day]: updated,
        },
      };
    });
  };

  const handleRemoveSlot = (day: WeekdayKey, idx: number) => {
    setForm((prev) => ({
      ...prev,
      weeklySchedule: {
        ...prev.weeklySchedule,
        [day]: prev.weeklySchedule[day].filter((_, i) => i !== idx),
      },
    }));
  };

  const handleSaveEmployee = async (e: FormEvent) => {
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
        dni: form.dni,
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
          dni: dto.dni,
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

  const handleResetPin = async (e: FormEvent) => {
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

  const handleBulkUpdate = async (e: FormEvent) => {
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
            if (bulkApplyBase)
              rules.baseAmount = Math.round(rules.baseAmount * mult);
            if (bulkApplyOvertime)
              rules.overtimeRate = Math.round(rules.overtimeRate * mult);
            if (bulkApplySunday)
              rules.sundayHolidayRate = Math.round(
                rules.sundayHolidayRate * mult
              );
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
        err instanceof Error
          ? err.message
          : 'Error aplicando actualización masiva',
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
    return e.fullName.toLowerCase().includes(q) || String(e.dni).includes(q);
  });

  if (loading) {
    return <LoadingSpinner label="Cargando legajos de operarios..." />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-prussian">
            Empleados, Horarios y Reglas de Liquidación
          </h2>
          <p className="text-xs text-slate-500">
            Cupo utilizado:{' '}
            <strong>
              {employees.length} / {maxEmployees}
            </strong>{' '}
            legajos (activos + inactivos).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar nombre o DNI..."
            className="rounded-lg border border-border bg-white px-3 py-2 text-xs text-prussian"
          />
          <button
            type="button"
            onClick={openBulkModal}
            disabled={employees.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
          >
            <TrendingUp className="h-4 w-4" />
            Actualización Masiva de Tarifas
          </button>
          <Button
            type="button"
            onClick={openNewEmployee}
            disabled={!canCreate}
            className="bg-accent hover:bg-accent-hover text-white text-xs"
          >
            <Plus className="h-4 w-4" />
            Nuevo Empleado
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
        <table className="min-w-full divide-y divide-border text-left text-sm">
          <thead className="bg-canvas text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Empleado</th>
              <th className="px-4 py-3">Sucursal / Horario</th>
              <th className="px-4 py-3">Biometría</th>
              <th className="px-4 py-3">Reglas de pago</th>
              <th className="px-4 py-3">Estado</th>
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {filteredEmployees.map((emp) => (
              <tr key={emp.id} className="hover:bg-slate-50/60">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    {emp.photoUrl ? (
                      <img
                        src={emp.photoUrl}
                        alt={emp.fullName}
                        className="h-10 w-10 rounded-full object-cover ring-1 ring-border"
                      />
                    ) : (
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent-soft text-slate-400">
                        <User className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <p className="font-semibold text-prussian">
                        {emp.fullName}
                      </p>
                      <p className="text-xs text-slate-500">DNI {emp.dni}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 text-xs text-slate-700">
                  <p className="font-medium text-prussian">
                    {branchNameById[emp.defaultBranchId] || 'Sucursal eliminada'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {emp.weeklySchedule
                      ? 'Grilla semanal propia'
                      : 'Hereda sucursal'}
                  </p>
                </td>
                <td className="px-4 py-3">
                  {emp.faceDescriptor ? (
                    <StatusBadge variant="green">Rostro OK</StatusBadge>
                  ) : (
                    <StatusBadge variant="amber">Sin foto (alerta)</StatusBadge>
                  )}
                </td>
                <td className="px-4 py-3 text-xs text-slate-600">
                  <p className="font-semibold text-prussian">
                    {BASE_MODE_LABELS[emp.payrollRules?.baseMode]} · $
                    {Number(emp.payrollRules?.baseAmount || 0).toLocaleString(
                      'es-AR'
                    )}{' '}
                    ({PAY_PERIOD_LABELS[emp.payrollRules?.payPeriod]})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Extras:{' '}
                    {OVERTIME_TRIGGER_LABELS[emp.payrollRules?.overtimeTrigger]}
                    {emp.payrollRules?.overtimeTrigger !==
                    OVERTIME_TRIGGERS.NINGUNO
                      ? ` (${emp.payrollRules?.overtimeLimitHours}h · $${Number(
                          emp.payrollRules?.overtimeRate || 0
                        ).toLocaleString('es-AR')})`
                      : ''}{' '}
                    · Dom/Fer: $
                    {Number(
                      emp.payrollRules?.sundayHolidayRate || 0
                    ).toLocaleString('es-AR')}
                  </p>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge variant={emp.active ? 'green' : 'slate'}>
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
                      className="rounded-lg border border-border p-1.5 text-prussian hover:bg-slate-100 cursor-pointer"
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEmployee(emp)}
                      title="Editar empleado"
                      className="rounded-lg border border-border p-1.5 text-prussian hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingEmp(emp)}
                      title="Eliminar empleado físicamente (libera cupo)"
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredEmployees.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-8 text-center text-sm text-slate-400"
                >
                  No se encontraron empleados.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Alta/Edición Empleado */}
      <Modal
        isOpen={modalOpen}
        onClose={() => {
          stopWebcam();
          setModalOpen(false);
        }}
        title={editingEmp ? `Editar — ${editingEmp.fullName}` : 'Nuevo Empleado'}
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveEmployee} className="space-y-5">
          {/* Foto de legajo */}
          <div className="rounded-xl border border-border bg-canvas p-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-border bg-white">
                {photoPreviewUrl ? (
                  <img
                    src={photoPreviewUrl}
                    alt="Legajo"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-slate-300">
                    <User className="h-10 w-10" />
                  </div>
                )}
              </div>

              <div className="flex-1 space-y-2">
                <p className="text-sm font-bold text-prussian">
                  Foto de legajo (opcional al crear · exige exactamente 1 rostro
                  claro)
                </p>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-prussian hover:bg-slate-50">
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
                    onClick={() =>
                      webcamActive ? stopWebcam() : void startWebcam()
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-accent-soft px-3 py-1.5 text-xs font-semibold text-prussian hover:bg-slate-200/70 cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    {webcamActive ? 'Cerrar cámara' : 'Tomar con cámara'}
                  </button>
                </div>

                {faceStatus === 'analyzing' && (
                  <p className="text-xs font-medium text-prussian">
                    Analizando cantidad y claridad de rostros localmente...
                  </p>
                )}
                {faceStatus === 'ok' && (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Exactamente 1 rostro detectado · Descriptor (128 floats)
                    listo.
                  </p>
                )}
                {faceStatus === 'no_face' && (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Foto rechazada: 0 rostros detectados. Subí una foto frontal
                    iluminada.
                  </p>
                )}
                {faceStatus === 'multiple_faces' && (
                  <p className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Foto rechazada: se detectaron {detectedFacesCount} rostros
                    (solo se permite 1).
                  </p>
                )}
                {faceStatus === 'idle' && !faceDescriptor && (
                  <p className="text-[11px] text-amber-700">
                    Podés guardar el empleado sin foto ahora, pero cada fichaje
                    generará alerta pendiente (NO_REFERENCE) hasta cargar una
                    foto válida.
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
                <Button
                  type="button"
                  onClick={() => void takeWebcamPhoto()}
                  className="bg-accent hover:bg-accent-hover text-white text-xs"
                >
                  Capturar foto
                </Button>
              </div>
            )}
          </div>

          {/* Datos personales */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Nombre y Apellido
              </label>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                DNI (sin puntos)
              </label>
              <input
                type="text"
                required
                value={form.dni}
                onChange={(e) =>
                  setForm({ ...form, dni: e.target.value.replace(/\D/g, '') })
                }
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Sucursal por defecto
              </label>
              <select
                required
                value={form.defaultBranchId}
                onChange={(e) =>
                  setForm({ ...form, defaultBranchId: e.target.value })
                }
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-prussian"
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
                <label className="mb-1 block text-xs font-semibold text-prussian">
                  PIN inicial (4 dígitos)
                </label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  required
                  value={form.rawPin}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      rawPin: e.target.value.replace(/\D/g, ''),
                    })
                  }
                  placeholder="Ej. 1234"
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
                />
              </div>
            )}
          </div>

          {/* Copiar reglas y horarios */}
          {employees.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-accent-soft/60 px-3.5 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-prussian">
                <Copy className="h-3.5 w-3.5" />
                Copiar reglas y horarios de otro empleado:
              </span>
              <select
                defaultValue=""
                onChange={(e) => handleCopyRulesAndScheduleFrom(e.target.value)}
                className="rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-medium text-prussian"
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

          {/* Grilla Horaria Semanal */}
          <div className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-slate-500" />
                <h4 className="text-sm font-bold text-prussian">
                  Grilla Horaria Semanal (alerta de llegada tarde LATE_IN)
                </h4>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-prussian cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.useCustomSchedule}
                  onChange={(e) =>
                    setForm({ ...form, useCustomSchedule: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-border accent-prussian"
                />
                Configurar grilla propia
              </label>
            </div>

            {!form.useCustomSchedule ? (
              <p className="text-xs text-slate-500">
                Sin grilla propia: este empleado hereda automáticamente la
                franja horaria de su sucursal (<code>Branch.scheduleRef</code>).
              </p>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500">
                    Configurá 0 (franco), 1 (corrido / medio día) o 2 franjas
                    (horario cortado) por día.
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyMondayToWeekdays}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-accent-soft px-2.5 py-1 text-xs font-semibold text-prussian hover:bg-slate-200/70 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    Copiar de Lunes a Viernes
                  </button>
                </div>

                <div className="divide-y divide-border rounded-xl border border-border bg-canvas">
                  {WEEKDAY_KEYS.map((day) => {
                    const slots = form.weeklySchedule[day];
                    return (
                      <div
                        key={day}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <span className="w-24 text-xs font-bold text-prussian">
                          {WEEKDAY_LABELS[day]}
                        </span>

                        <div className="flex flex-1 flex-wrap items-center gap-2">
                          {slots.length === 0 ? (
                            <span className="text-xs italic text-slate-400">
                              Franco / Sin turno asignado
                            </span>
                          ) : (
                            slots.map((slot, idx) => (
                              <div
                                key={idx}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2 py-1"
                              >
                                <input
                                  type="time"
                                  value={slot.start}
                                  onChange={(e) =>
                                    handleUpdateSlot(
                                      day,
                                      idx,
                                      'start',
                                      e.target.value
                                    )
                                  }
                                  className="text-xs font-mono"
                                />
                                <span className="text-xs text-slate-400">a</span>
                                <input
                                  type="time"
                                  value={slot.end}
                                  onChange={(e) =>
                                    handleUpdateSlot(
                                      day,
                                      idx,
                                      'end',
                                      e.target.value
                                    )
                                  }
                                  className="text-xs font-mono"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSlot(day, idx)}
                                  className="ml-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                                  title="Quitar franja"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))
                          )}
                        </div>

                        {slots.length < 2 && (
                          <button
                            type="button"
                            onClick={() => handleAddSlot(day)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2 py-1 text-[11px] font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                            Franja
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Reglas de Liquidación */}
          <div className="space-y-3 rounded-xl border border-border p-4">
            <h4 className="text-sm font-bold text-prussian">
              Reglas de Liquidación
            </h4>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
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
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                >
                  {Object.values(PAY_PERIODS).map((p) => (
                    <option key={p} value={p}>
                      {PAY_PERIOD_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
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
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                >
                  {Object.values(BASE_MODES).map((m) => (
                    <option key={m} value={m}>
                      {BASE_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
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
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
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
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                >
                  {Object.values(OVERTIME_TRIGGERS).map((t) => (
                    <option key={t} value={t}>
                      {OVERTIME_TRIGGER_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Tope horas (
                  {form.payrollRules.overtimeTrigger ===
                  OVERTIME_TRIGGERS.TOPE_DIARIO
                    ? 'diario'
                    : 'semanal'}
                  )
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  disabled={
                    form.payrollRules.overtimeTrigger ===
                    OVERTIME_TRIGGERS.NINGUNO
                  }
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
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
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
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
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
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600">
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
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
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

          <label className="flex items-center gap-2 text-xs font-medium text-prussian cursor-pointer">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
              className="h-4 w-4 rounded border-border accent-prussian"
            />
            Empleado activo (visible en la tablet Kiosco; los inactivos
            igualmente ocupan cupo)
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                stopWebcam();
                setModalOpen(false);
              }}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="bg-accent hover:bg-accent-hover text-white"
            >
              {saving ? 'Guardando...' : 'Guardar empleado'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Blanqueo PIN */}
      <Modal
        isOpen={Boolean(pinModalEmp)}
        onClose={() => setPinModalEmp(null)}
        title={`Blanquear PIN — ${pinModalEmp?.fullName || ''}`}
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleResetPin} className="space-y-4">
          <p className="text-xs text-slate-600">
            Ingresá el nuevo PIN de 4 dígitos. Se guardará cifrado con SHA-256 +
            salt único del empleado.
          </p>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            required
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
            placeholder="••••"
            className="w-full rounded-lg border border-border px-3 py-2.5 text-center text-lg font-bold tracking-[0.5em]"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPinModalEmp(null)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="bg-accent hover:bg-accent-hover text-white"
            >
              Guardar PIN
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Eliminación Física */}
      <Modal
        isOpen={Boolean(deletingEmp)}
        onClose={() => setDeletingEmp(null)}
        title="Eliminar empleado"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-prussian">
            ¿Confirmás eliminar físicamente el legajo de{' '}
            <strong>{deletingEmp?.fullName}</strong> (DNI {deletingEmp?.dni})?
          </p>
          <p className="rounded-xl bg-canvas border border-border p-3 text-xs text-slate-600">
            Esta acción <strong>libera el cupo</strong> del plan. Sus fichajes
            históricos permanecerán intactos y seguirán liquidándose con su
            nombre y reglas congeladas.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingEmp(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={confirmDeleting}
              onClick={() => void handleDeleteEmployee()}
            >
              {confirmDeleting ? 'Eliminando...' : 'Eliminar definitivamente'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal Actualización Masiva de Tarifas */}
      <Modal
        isOpen={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        title="Actualización Masiva de Tarifas"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleBulkUpdate} className="space-y-4">
          <p className="rounded-xl bg-accent-soft border border-border p-3 text-xs text-prussian">
            Actualiza únicamente las reglas futuras de los empleados
            seleccionados. Los fichajes pasados conservan su{' '}
            <strong>payrollSnapshot</strong> congelado.
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setBulkMode('percent')}
              className={`flex-1 rounded-lg border py-2 text-xs font-bold cursor-pointer ${
                bulkMode === 'percent'
                  ? 'border-prussian bg-accent-soft text-prussian'
                  : 'border-border text-slate-600'
              }`}
            >
              Aplicar % de aumento
            </button>
            <button
              type="button"
              onClick={() => setBulkMode('fixed')}
              className={`flex-1 rounded-lg border py-2 text-xs font-bold cursor-pointer ${
                bulkMode === 'fixed'
                  ? 'border-prussian bg-accent-soft text-prussian'
                  : 'border-border text-slate-600'
              }`}
            >
              Fijar nuevos montos ($)
            </button>
          </div>

          {bulkMode === 'percent' ? (
            <div className="space-y-3 rounded-xl border border-border p-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-prussian">
                  Porcentaje de aumento (%)
                </label>
                <input
                  type="number"
                  step="0.5"
                  value={bulkPercent}
                  onChange={(e) => setBulkPercent(Number(e.target.value))}
                  className="w-40 rounded-lg border border-border px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-4 text-xs font-medium text-prussian">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkApplyBase}
                    onChange={(e) => setBulkApplyBase(e.target.checked)}
                    className="accent-prussian"
                  />
                  Monto base / hora normal
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkApplyOvertime}
                    onChange={(e) => setBulkApplyOvertime(e.target.checked)}
                    className="accent-prussian"
                  />
                  Hora extra
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkApplySunday}
                    onChange={(e) => setBulkApplySunday(e.target.checked)}
                    className="accent-prussian"
                  />
                  Hora Domingo / Feriado
                </label>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 rounded-xl border border-border p-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nuevo base $ (vacío = sin cambio)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bulkFixedBase}
                  onChange={(e) => setBulkFixedBase(e.target.value)}
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nueva extra $ (vacío = sin cambio)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bulkFixedOvertime}
                  onChange={(e) => setBulkFixedOvertime(e.target.value)}
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Nuevo Dom/Fer $ (vacío = sin cambio)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bulkFixedSunday}
                  onChange={(e) => setBulkFixedSunday(e.target.value)}
                  className="w-full rounded-lg border border-border px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-bold text-prussian">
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
                className="text-xs font-semibold text-accent hover:underline cursor-pointer"
              >
                {selectedIds.length === employees.length
                  ? 'Deseleccionar todos'
                  : 'Seleccionar todos'}
              </button>
            </div>
            <div className="max-h-48 divide-y divide-border overflow-y-auto rounded-xl border border-border">
              {employees.map((emp) => (
                <label
                  key={emp.id}
                  className="flex cursor-pointer items-center justify-between px-3 py-2 text-xs hover:bg-slate-50"
                >
                  <span className="flex items-center gap-2 font-medium text-prussian">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(emp.id)}
                      onChange={() => toggleSelectEmp(emp.id)}
                      className="accent-prussian"
                    />
                    {emp.fullName}
                  </span>
                  <span className="text-slate-500">
                    Base ${emp.payrollRules?.baseAmount} · Extra $
                    {emp.payrollRules?.overtimeRate} · Dom $
                    {emp.payrollRules?.sundayHolidayRate}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setBulkModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={savingBulk}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {savingBulk ? 'Aplicando...' : 'Aplicar actualización'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default EmployeesPage;
