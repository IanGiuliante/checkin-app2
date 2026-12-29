import React, { useCallback, useEffect, useState } from 'react';
import {
  Store,
  Plus,
  Edit3,
  Wifi,
  WifiOff,
  Users,
  AlertTriangle,
  RefreshCw,
  Clock,
  Tablet,
  Trash2,
} from 'lucide-react';
import { authRepo, branchRepo, punchRepo } from '../../services';
import { useToast } from '../../components/ToastProvider';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';
import { LoadingSpinner } from '../../components/LoadingSpinner';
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
  type Company,
  type Punch,
} from '../../domain/models';
import { validateBranch } from '../../domain/validators';
import { detectOpenShift } from '../../domain/shiftDetector';
import {
  formatTucumanDateTime,
  minutesSince,
  nowTucumanISO,
} from '../../utils/timezone';

interface DashboardTabProps {
  company: Company;
  onBranchesChanged?: () => void;
}

export function DashboardTab({
  company,
  onBranchesChanged,
}: DashboardTabProps) {
  const { showToast } = useToast();

  const [branches, setBranches] = useState<Branch[]>([]);
  const [recentPunches, setRecentPunches] = useState<Punch[]>([]);
  const [pendingAlerts, setPendingAlerts] = useState<Punch[]>([]);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);

  // Modal CRUD Sucursal (+ opción de alta inmediata de cuenta Kiosco)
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

  // Modal dedicado para crear/vincular cuenta Kiosco en una sucursal existente
  const [kioskModalBranch, setKioskModalBranch] = useState<Branch | null>(null);
  const [kioskAccountForm, setKioskAccountForm] = useState({
    displayName: '',
    email: '',
    password: '',
  });
  const [savingKioskAccount, setSavingKioskAccount] = useState(false);

  // Modal eliminación física de sucursal
  const [deletingBranch, setDeletingBranch] = useState<Branch | null>(null);
  const [confirmDeleting, setConfirmDeleting] = useState(false);

  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      if (!company?.id) return;
      if (!silent) setLoading(true);
      try {
        const [brs, recent, alerts] = await Promise.all([
          branchRepo.listByCompany(company.id),
          punchRepo.getRecentByCompany(company.id, 36),
          punchRepo.getPendingAlerts(company.id),
        ]);
        setBranches(brs);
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

  // Calcular personal actualmente en turno por sucursal
  const activeByBranch: Record<string, number> = {};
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
      const bId = info.openInPunch.branchId;
      activeByBranch[bId] = (activeByBranch[bId] || 0) + 1;
    }
  }

  // Cupos cuentan TODOS los registros creados (activos + inactivos)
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

  const handleSaveBranch = async (e: React.FormEvent) => {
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
      onBranchesChanged?.();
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

  const handleCreateKioskAccount = async (e: React.FormEvent) => {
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
        displayName: kioskAccountForm.displayName || `Kiosco ${kioskModalBranch.name}`,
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
      onBranchesChanged?.();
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
      onBranchesChanged?.();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error eliminando sucursal',
        'error'
      );
    } finally {
      setConfirmDeleting(false);
    }
  };

  if (loading) return <LoadingSpinner dark label="Cargando monitor de terminales..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white">
            Monitor de Terminales y Sucursales ({branches.length} / {maxBranches})
          </h2>
          <p className="text-xs text-slate-400">
            Actualización automática cada 60s · Última lectura:{' '}
            {lastUpdated ? formatTucumanDateTime(lastUpdated) : '-'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadData();
              onBranchesChanged?.();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-semibold text-slate-200 backdrop-blur-md transition hover:bg-white/[0.12]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refrescar
          </button>
          <button
            type="button"
            onClick={openNewBranch}
            disabled={!canCreateBranch}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-sm hover:bg-sky-400 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Nueva Sucursal
          </button>
        </div>
      </div>

      {branches.length === 0 ? (
        <div className="admin-glass-card rounded-2xl border-dashed p-10 text-center text-sm text-slate-300">
          Todavía no hay sucursales creadas. Creá tu primera sucursal y su cuenta Kiosco para habilitar una tablet.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {branches.map((br) => {
            const mins = minutesSince(br.lastSeen);
            const isOnline = mins < ONLINE_THRESHOLD_MINUTES;
            const branchAlerts = pendingAlerts.filter((a) => a.branchId === br.id).length;
            const inShift = activeByBranch[br.id] || 0;

            return (
              <div
                key={br.id}
                className="admin-glass-card admin-glass-card-hover flex flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.07] text-sky-400">
                        <Store className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-bold text-white">{br.name}</h3>
                          {!br.active && (
                            <StatusBadge dark variant="slate">
                              Inactiva
                            </StatusBadge>
                          )}
                        </div>
                        <p className="text-xs text-slate-400">
                          {br.address || 'Sin dirección'}
                        </p>
                      </div>
                    </div>
                    <StatusBadge dark variant={isOnline ? 'green' : 'red'}>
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

                  <div className="mt-4 space-y-2 rounded-xl border border-white/10 bg-slate-950/35 p-3 text-xs text-slate-300">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Última conexión:</span>
                      <span className="font-semibold text-slate-100">
                        {br.lastSeen ? formatTucumanDateTime(br.lastSeen) : 'Nunca conectada'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-slate-400">
                        <Clock className="h-3.5 w-3.5" /> Horario ref.:
                      </span>
                      <span className="font-semibold text-slate-100">
                        {br.scheduleRef?.openTime} – {br.scheduleRef?.closeTime} (±
                        {br.scheduleRef?.toleranceMinutes}m)
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Tope alerta diaria:</span>
                      <span className="font-semibold text-slate-100">
                        {br.scheduleRef?.maxDailyHoursAlert} hs
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">Cuenta Kiosco:</span>
                      <span className="max-w-[170px] truncate font-mono text-[11px] text-slate-200">
                        {br.kioskEmail || 'Sin asignar'}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                      <Users className="h-3.5 w-3.5" /> {inShift} en turno
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        branchAlerts > 0 ? 'text-amber-300' : 'text-slate-500'
                      }`}
                    >
                      <AlertTriangle
                        className={`h-3.5 w-3.5 ${
                          branchAlerts > 0 ? 'admin-alert-pulse text-amber-400' : ''
                        }`}
                      />{' '}
                      {branchAlerts} alertas
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => openEditBranch(br)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-2.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.12]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => openKioskAccountModal(br)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/15 px-2.5 py-2 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25"
                  >
                    <Tablet className="h-3.5 w-3.5" />
                    {br.kioskEmail ? 'Nuevo Kiosco' : 'Crear Kiosco'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingBranch(br)}
                    title="Eliminar sucursal físicamente para liberar cupo"
                    className="inline-flex items-center justify-center rounded-xl border border-rose-400/30 bg-rose-500/15 px-2.5 py-2 text-rose-300 transition hover:bg-rose-500/25"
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
        dark
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingBranch ? 'Editar Sucursal' : 'Nueva Sucursal'}
      >
        <form onSubmit={handleSaveBranch} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-300">
              Nombre de sucursal
            </label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ej. Casa Central"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-slate-300">
              Dirección
            </label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Ej. San Martín 450, San Miguel de Tucumán"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
              Franja horaria general y parámetros de alerta (heredados si el empleado no tiene grilla propia)
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Apertura (HH:mm)
                </label>
                <input
                  type="time"
                  required
                  value={form.openTime}
                  onChange={(e) => setForm({ ...form, openTime: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Cierre (HH:mm)
                </label>
                <input
                  type="time"
                  required
                  value={form.closeTime}
                  onChange={(e) => setForm({ ...form, closeTime: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Tolerancia (min)
                </label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={form.toleranceMinutes}
                  onChange={(e) =>
                    setForm({ ...form, toleranceMinutes: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">
                  Alerta jornada larga (hs)
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={form.maxDailyHoursAlert}
                  onChange={(e) =>
                    setForm({ ...form, maxDailyHoursAlert: Number(e.target.value) })
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {!editingBranch && (
            <div className="space-y-3 rounded-xl border border-sky-500/30 bg-sky-500/10 p-3.5">
              <label className="flex items-center gap-2 text-xs font-bold text-sky-300">
                <input
                  type="checkbox"
                  checked={form.createKioskAccount}
                  onChange={(e) =>
                    setForm({ ...form, createKioskAccount: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-slate-600 accent-sky-400"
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
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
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
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
              className="h-4 w-4 rounded border-slate-600 accent-sky-400"
            />
            Sucursal activa
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm font-medium text-slate-300 hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingBranch}
              className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {savingBranch ? 'Guardando...' : 'Guardar sucursal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Alta de cuenta Kiosco por el Admin */}
      <Modal
        dark
        open={Boolean(kioskModalBranch)}
        onClose={() => setKioskModalBranch(null)}
        title={`Cuenta Kiosco — ${kioskModalBranch?.name || ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateKioskAccount} className="space-y-4">
          <p className="text-xs text-slate-400">
            Creá las credenciales de acceso para la tablet de{' '}
            <strong className="text-white">{kioskModalBranch?.name}</strong>. Esta operación utiliza una sesión
            secundaria y no cerrará tu sesión de Administrador.
          </p>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Nombre del terminal
            </label>
            <input
              type="text"
              required
              value={kioskAccountForm.displayName}
              onChange={(e) =>
                setKioskAccountForm({ ...kioskAccountForm, displayName: e.target.value })
              }
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Email de la cuenta Kiosco
            </label>
            <input
              type="email"
              required
              value={kioskAccountForm.email}
              onChange={(e) =>
                setKioskAccountForm({ ...kioskAccountForm, email: e.target.value })
              }
              placeholder="kiosco.central@empresa.com"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-300">
              Contraseña (mín. 6 caracteres)
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={kioskAccountForm.password}
              onChange={(e) =>
                setKioskAccountForm({ ...kioskAccountForm, password: e.target.value })
              }
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setKioskModalBranch(null)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingKioskAccount}
              className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {savingKioskAccount ? 'Creando...' : 'Crear cuenta Kiosco'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Confirmación Eliminación Física de Sucursal */}
      <Modal
        dark
        open={Boolean(deletingBranch)}
        onClose={() => setDeletingBranch(null)}
        title="Eliminar sucursal"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-300">
            ¿Confirmás eliminar físicamente la sucursal{' '}
            <strong className="text-white">{deletingBranch?.name}</strong>?
          </p>
          <p className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs text-slate-400">
            Esta acción <strong className="text-slate-200">libera el cupo</strong> del plan. Todos los fichajes
            históricos registrados en esta sucursal permanecerán intactos en los reportes y
            liquidaciones.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeletingBranch(null)}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-sm text-slate-300 hover:bg-slate-700"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={confirmDeleting}
              onClick={() => void handleDeleteBranch()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {confirmDeleting ? 'Eliminando...' : 'Eliminar definitivamente'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
