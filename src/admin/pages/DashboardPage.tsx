import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  Edit3,
  Plus,
  RefreshCw,
  Store,
  Tablet,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { authRepo, branchRepo, employeeRepo, punchRepo } from '../../services';
import { useToast } from '../../shared/components/ToastProvider';
import Modal from '../../shared/components/Modal';
import Button from '../../shared/components/Button';
import { StatusBadge } from '../../shared/components/StatusBadge';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import {
  ADMIN_POLLING_INTERVAL_MS,
  DEFAULT_ORPHAN_SHIFT_HOURS,
  DEFAULT_SCHEDULE_REF,
  ONLINE_THRESHOLD_MINUTES,
  ROLES,
} from '../../domain/constants';
import {
  createBranchDTO,
  type Branch,
  type Employee,
  type Punch,
} from '../../domain/models';
import { validateBranch } from '../../domain/validators';
import { detectOpenShift } from '../../domain/shiftDetector';
import {
  formatTucumanDateTime,
  minutesSince,
  nowTucumanISO,
} from '../../utils/timezone';
import type { AdminOutletContext } from '../layouts/AdminLayout';

function DashboardPage() {
  const { company } = useOutletContext<AdminOutletContext>();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [recentPunches, setRecentPunches] = useState<Punch[]>([]);
  const [pendingAlerts, setPendingAlerts] = useState<Punch[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [savingBranch, setSavingBranch] = useState(false);
  const [form, setForm] = useState({
    name: '',
    address: '',
    active: true,
    openTime: String(DEFAULT_SCHEDULE_REF.openTime),
    closeTime: String(DEFAULT_SCHEDULE_REF.closeTime),
    toleranceMinutes: Number(DEFAULT_SCHEDULE_REF.toleranceMinutes),
    maxDailyHoursAlert: Number(DEFAULT_SCHEDULE_REF.maxDailyHoursAlert),
    createKioskAccount: false,
    kioskEmail: '',
    kioskPassword: '',
  });

  const [kioskModalBranch, setKioskModalBranch] = useState<Branch | null>(null);
  const [kioskAccountForm, setKioskAccountForm] = useState({
    displayName: '',
    email: '',
    password: '',
  });
  const [savingKioskAccount, setSavingKioskAccount] = useState(false);

  const [deletingBranch, setDeletingBranch] = useState<Branch | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);

  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      if (!company?.id) return;
      if (!silent) setLoading(true);
      try {
        const [brs, emps, recent, alerts] = await Promise.all([
          branchRepo.listByCompany(company.id),
          employeeRepo.listByCompany(company.id),
          punchRepo.getRecentByCompany(company.id, 36),
          punchRepo.getPendingAlerts(company.id),
        ]);
        setBranches(brs);
        setEmployees(emps);
        setRecentPunches(recent);
        setPendingAlerts(alerts);
        setLastUpdated(nowTucumanISO());
      } catch (err) {
        if (!silent) {
          showToast(
            err instanceof Error ? err.message : 'Error al cargar dashboard',
            'error'
          );
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [company?.id, showToast]
  );

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(
      () => void loadData({ silent: true }),
      ADMIN_POLLING_INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, [loadData]);

  const activeByBranch: Record<string, number> = {};
  let totalInShift = 0;
  const punchesByEmp = new Map<string, Punch[]>();
  for (const p of recentPunches) {
    const list = punchesByEmp.get(p.employeeId) ?? [];
    list.push(p);
    punchesByEmp.set(p.employeeId, list);
  }
  const nowISO = nowTucumanISO();
  for (const list of punchesByEmp.values()) {
    const info = detectOpenShift(
      list,
      nowISO,
      company.orphanShiftHours ?? DEFAULT_ORPHAN_SHIFT_HOURS
    );
    if (info.hasOpenShift && info.openInPunch) {
      totalInShift += 1;
      const bId = info.openInPunch.branchId;
      activeByBranch[bId] = (activeByBranch[bId] || 0) + 1;
    }
  }

  const maxBranches = company.plan?.maxBranches ?? 1;
  const canCreateBranch = branches.length < maxBranches;

  const openNewBranch = () => {
    if (!canCreateBranch) {
      showToast(
        `Alcanzaste el cupo de ${maxBranches} sucursales (activas + inactivas). Eliminá una sucursal o subí de plan.`,
        'error'
      );
      return;
    }
    setEditingBranch(null);
    setForm({
      name: '',
      address: '',
      active: true,
      openTime: DEFAULT_SCHEDULE_REF.openTime,
      closeTime: DEFAULT_SCHEDULE_REF.closeTime,
      toleranceMinutes: DEFAULT_SCHEDULE_REF.toleranceMinutes,
      maxDailyHoursAlert: DEFAULT_SCHEDULE_REF.maxDailyHoursAlert,
      createKioskAccount: true,
      kioskEmail: '',
      kioskPassword: '',
    });
    setModalOpen(true);
  };

  const openEditBranch = (br: Branch) => {
    setEditingBranch(br);
    setForm({
      name: br.name,
      address: br.address || '',
      active: br.active,
      openTime: br.scheduleRef?.openTime || '08:00',
      closeTime: br.scheduleRef?.closeTime || '19:00',
      toleranceMinutes: br.scheduleRef?.toleranceMinutes ?? 15,
      maxDailyHoursAlert: br.scheduleRef?.maxDailyHoursAlert ?? 10,
      createKioskAccount: false,
      kioskEmail: '',
      kioskPassword: '',
    });
    setModalOpen(true);
  };

  const handleSaveBranch = async (e: FormEvent) => {
    e.preventDefault();
    const dto = createBranchDTO({
      id: editingBranch?.id,
      companyId: company.id,
      name: form.name,
      address: form.address,
      kioskUid: editingBranch?.kioskUid ?? null,
      kioskEmail: editingBranch?.kioskEmail ?? null,
      lastSeen: editingBranch?.lastSeen ?? null,
      active: form.active,
      scheduleRef: {
        openTime: form.openTime,
        closeTime: form.closeTime,
        toleranceMinutes: Number(form.toleranceMinutes),
        maxDailyHoursAlert: Number(form.maxDailyHoursAlert),
      },
    });

    const errors = validateBranch(dto);
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }

    if (!editingBranch && form.createKioskAccount) {
      if (!form.kioskEmail.trim() || form.kioskPassword.length < 6) {
        showToast(
          'Para crear la cuenta Kiosco ingresá email válido y contraseña de al menos 6 caracteres.',
          'error'
        );
        return;
      }
    }

    setSavingBranch(true);
    try {
      if (editingBranch) {
        await branchRepo.update(company.id, editingBranch.id, {
          name: dto.name,
          address: dto.address,
          active: dto.active,
          scheduleRef: dto.scheduleRef,
        });
        showToast('Sucursal actualizada', 'success');
      } else {
        const created = await branchRepo.create(company.id, dto);
        if (form.createKioskAccount) {
          try {
            await authRepo.createManagedUser({
              email: form.kioskEmail,
              password: form.kioskPassword,
              displayName: `Kiosco ${created.name}`,
              role: ROLES.KIOSK,
              companyId: company.id,
              branchId: created.id,
            });
            showToast(
              'Sucursal y cuenta Kiosco creadas sin cerrar tu sesión Admin',
              'success'
            );
          } catch (kioskErr) {
            showToast(
              `Sucursal creada, pero falló la cuenta Kiosco: ${
                kioskErr instanceof Error ? kioskErr.message : 'Error'
              }. Podés crearla desde la tarjeta de la sucursal.`,
              'error',
              6000
            );
          }
        } else {
          showToast('Sucursal creada correctamente', 'success');
        }
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando sucursal',
        'error'
      );
    } finally {
      setSavingBranch(false);
    }
  };

  const openKioskAccountModal = (br: Branch) => {
    setKioskModalBranch(br);
    setKioskAccountForm({
      displayName: `Kiosco ${br.name}`,
      email: '',
      password: '',
    });
  };

  const handleCreateKioskAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (!kioskModalBranch) return;
    if (kioskAccountForm.password.length < 6) {
      showToast('La contraseña debe tener al menos 6 caracteres.', 'error');
      return;
    }
    setSavingKioskAccount(true);
    try {
      await authRepo.createManagedUser({
        email: kioskAccountForm.email,
        password: kioskAccountForm.password,
        displayName:
          kioskAccountForm.displayName || `Kiosco ${kioskModalBranch.name}`,
        role: ROLES.KIOSK,
        companyId: company.id,
        branchId: kioskModalBranch.id,
      });
      showToast(
        `Cuenta Kiosco creada y vinculada a ${kioskModalBranch.name}`,
        'success'
      );
      setKioskModalBranch(null);
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error creando cuenta Kiosco',
        'error'
      );
    } finally {
      setSavingKioskAccount(false);
    }
  };

  const handleDeleteBranch = async () => {
    if (!deletingBranch) return;
    setConfirmDeleting(true);
    try {
      await branchRepo.remove(company.id, deletingBranch.id);
      showToast(
        `Sucursal "${deletingBranch.name}" eliminada físicamente (cupo liberado; fichajes históricos preservados).`,
        'success'
      );
      setDeletingBranch(null);
      await loadData();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error eliminando sucursal',
        'error'
      );
    } finally {
      setConfirmDeleting(false);
    }
  };

  if (loading) {
    return <LoadingSpinner label="Cargando monitor de terminales..." />;
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
          <p className="text-xs font-medium text-slate-500">
            Sucursales (cupo total)
          </p>
          <p className="mt-1 text-2xl font-bold text-prussian">
            {branches.length}{' '}
            <span className="text-sm font-normal text-slate-400">
              / {maxBranches}
            </span>
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {branches.filter((b) => b.active).length} activas ·{' '}
            {branches.filter((b) => !b.active).length} inactivas
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
          <p className="text-xs font-medium text-slate-500">
            Operarios (cupo total)
          </p>
          <p className="mt-1 text-2xl font-bold text-prussian">
            {employees.length}{' '}
            <span className="text-sm font-normal text-slate-400">
              / {company.plan?.maxEmployees ?? 0}
            </span>
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {employees.filter((e) => e.active).length} activos ·{' '}
            {employees.filter((e) => !e.active).length} inactivos
          </p>
        </div>

        <div className="rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
          <p className="text-xs font-medium text-slate-500">En turno ahora</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">
            {totalInShift}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Turnos abiertos hoy (corte 03:00 AM)
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/admin/alertas')}
          className="rounded-xl border border-amber-200 bg-amber-50/70 p-5 text-left shadow-[0_1px_2px_rgba(14,22,41,0.04)] transition hover:bg-amber-50 cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase text-amber-800">
              Alertas pendientes
            </p>
            <AlertTriangle className="h-4 w-4 text-amber-600" />
          </div>
          <p className="mt-1 text-2xl font-bold text-amber-900">
            {pendingAlerts.length}
          </p>
          <p className="text-[11px] text-amber-700 mt-0.5">
            Ver bandeja de revisión →
          </p>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-prussian">
            Monitor de Terminales y Sucursales
          </h2>
          <p className="text-xs text-slate-500">
            Actualización automática cada 60s · Última lectura:{' '}
            {lastUpdated ? formatTucumanDateTime(lastUpdated) : '-'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refrescar
          </button>
          <Button
            type="button"
            onClick={openNewBranch}
            disabled={!canCreateBranch}
            className="bg-accent hover:bg-accent-hover text-white text-xs"
          >
            <Plus className="h-4 w-4" />
            Nueva Sucursal
          </Button>
        </div>
      </div>

      {branches.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white p-10 text-center text-sm text-slate-500">
          Todavía no hay sucursales creadas. Creá tu primera sucursal y su cuenta
          Kiosco para habilitar una tablet.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {branches.map((br) => {
            const mins = minutesSince(br.lastSeen);
            const isOnline = mins < ONLINE_THRESHOLD_MINUTES;
            const branchAlerts = pendingAlerts.filter(
              (a) => a.branchId === br.id
            ).length;
            const inShift = activeByBranch[br.id] || 0;

            return (
              <div
                key={br.id}
                className="flex flex-col justify-between rounded-xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(14,22,41,0.04)]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-prussian">
                        <Store className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-bold text-prussian">{br.name}</h3>
                          {!br.active && (
                            <StatusBadge variant="slate">Inactiva</StatusBadge>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">
                          {br.address || 'Sin dirección'}
                        </p>
                      </div>
                    </div>
                    <StatusBadge variant={isOnline ? 'green' : 'red'}>
                      {isOnline ? (
                        <>
                          <Wifi className="h-3 w-3" /> Online
                        </>
                      ) : (
                        <>
                          <WifiOff className="h-3 w-3" /> Sin conexión
                        </>
                      )}
                    </StatusBadge>
                  </div>

                  <div className="mt-4 space-y-2 rounded-xl bg-canvas border border-border p-3 text-xs text-slate-600">
                    <div className="flex items-center justify-between">
                      <span>Último latido:</span>
                      <span className="font-semibold text-prussian">
                        {br.lastSeen
                          ? formatTucumanDateTime(br.lastSeen)
                          : 'Nunca conectada'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> Horario ref.:
                      </span>
                      <span className="font-semibold text-prussian">
                        {br.scheduleRef?.openTime} – {br.scheduleRef?.closeTime}{' '}
                        (±{br.scheduleRef?.toleranceMinutes}m)
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Tope alerta diaria:</span>
                      <span className="font-semibold text-prussian">
                        {br.scheduleRef?.maxDailyHoursAlert} hs
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Cuenta Kiosco:</span>
                      <span className="max-w-[170px] truncate font-mono text-[11px] text-slate-700">
                        {br.kioskEmail || 'Sin asignar'}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <Users className="h-3.5 w-3.5" /> {inShift} en turno
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        branchAlerts > 0 ? 'text-amber-700' : 'text-slate-400'
                      }`}
                    >
                      <AlertTriangle className="h-3.5 w-3.5" /> {branchAlerts}{' '}
                      alertas
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => openEditBranch(br)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => openKioskAccountModal(br)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-accent-soft px-2.5 py-2 text-xs font-semibold text-prussian hover:bg-slate-200/70 cursor-pointer"
                  >
                    <Tablet className="h-3.5 w-3.5" />
                    {br.kioskEmail ? 'Nuevo Kiosco' : 'Crear Kiosco'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingBranch(br)}
                    title="Eliminar sucursal físicamente para liberar cupo"
                    className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Alta/Edición Sucursal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingBranch ? 'Editar Sucursal' : 'Nueva Sucursal'}
      >
        <form onSubmit={handleSaveBranch} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Nombre de sucursal
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ej. Casa Central"
              className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Dirección
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Ej. San Martín 450, San Miguel de Tucumán"
              className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
            />
          </div>

          <div className="rounded-xl border border-border bg-canvas p-3.5">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">
              Franja horaria general y parámetros de alerta
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Apertura (HH:mm)
                </label>
                <input
                  type="time"
                  required
                  value={form.openTime}
                  onChange={(e) =>
                    setForm({ ...form, openTime: e.target.value })
                  }
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Cierre (HH:mm)
                </label>
                <input
                  type="time"
                  required
                  value={form.closeTime}
                  onChange={(e) =>
                    setForm({ ...form, closeTime: e.target.value })
                  }
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Tolerancia (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={form.toleranceMinutes}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      toleranceMinutes: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Alerta jornada larga (hs)
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={form.maxDailyHoursAlert}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      maxDailyHoursAlert: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {!editingBranch && (
            <div className="space-y-3 rounded-xl border border-border bg-accent-soft/60 p-3.5">
              <label className="flex items-center gap-2 text-xs font-bold text-prussian cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.createKioskAccount}
                  onChange={(e) =>
                    setForm({ ...form, createKioskAccount: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-border accent-prussian"
                />
                Crear cuenta Kiosco para la tablet de esta sucursal ahora
              </label>

              {form.createKioskAccount && (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <input
                    type="email"
                    required
                    value={form.kioskEmail}
                    onChange={(e) =>
                      setForm({ ...form, kioskEmail: e.target.value })
                    }
                    placeholder="kiosco.sucursal@empresa.com"
                    className="rounded-lg border border-border bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={form.kioskPassword}
                    onChange={(e) =>
                      setForm({ ...form, kioskPassword: e.target.value })
                    }
                    placeholder="Contraseña Kiosco (mín. 6)"
                    className="rounded-lg border border-border bg-white px-3 py-2 text-xs"
                  />
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-medium text-prussian cursor-pointer">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
              className="h-4 w-4 rounded border-border accent-prussian"
            />
            Sucursal activa
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={savingBranch}
              className="bg-accent hover:bg-accent-hover text-white"
            >
              {savingBranch ? 'Guardando...' : 'Guardar sucursal'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Alta de cuenta Kiosco por el Admin */}
      <Modal
        isOpen={Boolean(kioskModalBranch)}
        onClose={() => setKioskModalBranch(null)}
        title={`Cuenta Kiosco — ${kioskModalBranch?.name || ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateKioskAccount} className="space-y-4">
          <p className="text-xs text-slate-600">
            Creá las credenciales de acceso para la tablet de{' '}
            <strong>{kioskModalBranch?.name}</strong>. Esta operación utiliza una
            sesión secundaria y no cerrará tu sesión de Administrador.
          </p>
          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Nombre del terminal
            </label>
            <input
              type="text"
              required
              value={kioskAccountForm.displayName}
              onChange={(e) =>
                setKioskAccountForm({
                  ...kioskAccountForm,
                  displayName: e.target.value,
                })
              }
              className="w-full rounded-lg border border-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Email de la cuenta Kiosco
            </label>
            <input
              type="email"
              required
              value={kioskAccountForm.email}
              onChange={(e) =>
                setKioskAccountForm({
                  ...kioskAccountForm,
                  email: e.target.value,
                })
              }
              placeholder="kiosco.central@empresa.com"
              className="w-full rounded-lg border border-border px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Contraseña (mín. 6 caracteres)
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={kioskAccountForm.password}
              onChange={(e) =>
                setKioskAccountForm({
                  ...kioskAccountForm,
                  password: e.target.value,
                })
              }
              className="w-full rounded-lg border border-border px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setKioskModalBranch(null)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={savingKioskAccount}
              className="bg-accent hover:bg-accent-hover text-white"
            >
              {savingKioskAccount ? 'Creando...' : 'Crear cuenta Kiosco'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Confirmación Eliminación Física de Sucursal */}
      <Modal
        isOpen={Boolean(deletingBranch)}
        onClose={() => setDeletingBranch(null)}
        title="Eliminar sucursal"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-prussian">
            ¿Confirmás eliminar físicamente la sucursal{' '}
            <strong>{deletingBranch?.name}</strong>?
          </p>
          <p className="rounded-xl bg-canvas border border-border p-3 text-xs text-slate-600">
            Esta acción <strong>libera el cupo</strong> del plan. Todos los
            fichajes históricos registrados en esta sucursal permanecerán
            intactos en los reportes y liquidaciones.
          </p>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeletingBranch(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={confirmDeleting}
              onClick={() => void handleDeleteBranch()}
            >
              {confirmDeleting ? 'Eliminando...' : 'Eliminar definitivamente'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default DashboardPage;
