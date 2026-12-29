import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CalendarDays,
  Plus,
  Users,
  Power,
  LogOut,
  Edit3,
  UserPlus,
  RefreshCw,
  Store,
  Trash2,
  Sparkles,
} from 'lucide-react';
import { authRepo, branchRepo, companyRepo, holidayRepo } from '../../services';
import type { CompanyUsageCounts } from '../../services/contracts';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../components/ToastProvider';
import { Modal } from '../../components/Modal';
import { StatusBadge } from '../../components/StatusBadge';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { QuickDatePicker } from '../../components/QuickDatePicker';
import {
  createCompanyDTO,
  createHolidayDTO,
  type Branch,
  type Company,
  type Holiday,
  type HolidayKind,
  type UserProfile,
} from '../../domain/models';
import { validateCompany, validateHoliday } from '../../domain/validators';
import {
  HOLIDAY_KINDS,
  HOLIDAY_KIND_LABELS,
  ROLES,
} from '../../domain/constants';
import { formatDateKeyDisplay, formatTucumanDate } from '../../utils/timezone';

const ARGENTINA_2026_HOLIDAYS: Array<{ date: string; name: string; kind: HolidayKind }> = [
  { date: '2026-01-01', name: 'Año Nuevo', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-02-16', name: 'Carnaval', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-02-17', name: 'Carnaval', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-03-24', name: 'Día Nacional de la Memoria por la Verdad y la Justicia', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-04-02', name: 'Día del Veterano y de los Caídos en la Guerra de Malvinas', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-04-03', name: 'Viernes Santo', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-05-01', name: 'Día del Trabajador', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-05-25', name: 'Día de la Revolución de Mayo', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-06-20', name: 'Paso a la Inmortalidad del Gral. Manuel Belgrano', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-07-09', name: 'Día de la Independencia', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-08-17', name: 'Paso a la Inmortalidad del Gral. José de San Martín', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-10-12', name: 'Día del Respeto a la Diversidad Cultural', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-11-20', name: 'Día de la Soberanía Nacional', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-12-08', name: 'Inmaculada Concepción de María', kind: HOLIDAY_KINDS.FERIADO },
  { date: '2026-12-25', name: 'Navidad', kind: HOLIDAY_KINDS.FERIADO },
];

export function SuperAdminPage() {
  const { user, logout } = useAuth();
  const { showToast } = useToast();

  const [companies, setCompanies] = useState<Company[]>([]);
  const [usageMap, setUsageMap] = useState<Record<string, CompanyUsageCounts>>({});
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState<'companies' | 'calendar'>(
    'companies'
  );

  // Calendario global (Feriados y Días Laborales administrados por SuperAdmin)
  const [globalHolidays, setGlobalHolidays] = useState<Holiday[]>([]);
  const [loadingHolidays, setLoadingHolidays] = useState(false);
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayName, setHolidayName] = useState('');
  const [holidayKind, setHolidayKind] = useState<HolidayKind>(HOLIDAY_KINDS.FERIADO);
  const [savingHoliday, setSavingHoliday] = useState(false);
  const [seedingHolidays, setSeedingHolidays] = useState(false);

  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [companyForm, setCompanyForm] = useState({
    name: '',
    maxBranches: 3,
    maxEmployees: 30,
    faceMatchThreshold: 0.55,
    orphanShiftHours: 16,
    active: true,
  });

  const [usersModalCompany, setUsersModalCompany] = useState<Company | null>(null);
  const [companyUsers, setCompanyUsers] = useState<UserProfile[]>([]);
  const [companyBranches, setCompanyBranches] = useState<Branch[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [userForm, setUserForm] = useState<{
    displayName: string;
    email: string;
    password: string;
    role: 'admin' | 'kiosk';
    branchId: string;
  }>({
    displayName: '',
    email: '',
    password: '',
    role: ROLES.ADMIN,
    branchId: '',
  });
  const [savingUser, setSavingUser] = useState(false);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    try {
      const list = await companyRepo.getAll();
      setCompanies(list);
      const usages = await Promise.all(
        list.map(async (c): Promise<[string, CompanyUsageCounts]> => {
          try {
            const u = await companyRepo.getUsageCounts(c.id);
            return [c.id, u];
          } catch {
            return [c.id, { branchesCount: 0, employeesCount: 0 }];
          }
        })
      );
      setUsageMap(Object.fromEntries(usages));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al cargar empresas',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const loadGlobalHolidays = useCallback(async () => {
    setLoadingHolidays(true);
    try {
      const list = await holidayRepo.listGlobal();
      setGlobalHolidays(list);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al cargar calendario global',
        'error'
      );
    } finally {
      setLoadingHolidays(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadCompanies();
    void loadGlobalHolidays();
  }, [loadCompanies, loadGlobalHolidays]);

  const handleSaveGlobalHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    const dto = createHolidayDTO({
      companyId: null,
      date: holidayDate,
      name: holidayName,
      kind: holidayKind,
      scope: 'global',
    });
    const errors = validateHoliday(dto);
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }
    setSavingHoliday(true);
    try {
      await holidayRepo.upsertGlobal(dto);
      showToast('Fecha global guardada correctamente', 'success');
      setHolidayDate('');
      setHolidayName('');
      setHolidayKind(HOLIDAY_KINDS.FERIADO);
      await loadGlobalHolidays();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando fecha global',
        'error'
      );
    } finally {
      setSavingHoliday(false);
    }
  };

  const handleDeleteGlobalHoliday = async (h: Holiday) => {
    try {
      await holidayRepo.removeGlobal(h.id);
      showToast(`Fecha "${h.name}" eliminada del calendario global`, 'success');
      await loadGlobalHolidays();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error eliminando fecha global',
        'error'
      );
    }
  };

  const handleSeedArgentinaHolidays = async () => {
    setSeedingHolidays(true);
    try {
      for (const item of ARGENTINA_2026_HOLIDAYS) {
        await holidayRepo.upsertGlobal(
          createHolidayDTO({
            companyId: null,
            date: item.date,
            name: item.name,
            kind: item.kind,
            scope: 'global',
          })
        );
      }
      showToast(
        `Se cargaron ${ARGENTINA_2026_HOLIDAYS.length} feriados nacionales AR 2026`,
        'success'
      );
      await loadGlobalHolidays();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error cargando feriados nacionales',
        'error'
      );
    } finally {
      setSeedingHolidays(false);
    }
  };

  const openNewCompany = () => {
    setEditingCompany(null);
    setCompanyForm({
      name: '',
      maxBranches: 3,
      maxEmployees: 30,
      faceMatchThreshold: 0.55,
      orphanShiftHours: 16,
      active: true,
    });
    setCompanyModalOpen(true);
  };

  const openEditCompany = (comp: Company) => {
    setEditingCompany(comp);
    setCompanyForm({
      name: comp.name,
      maxBranches: comp.plan.maxBranches,
      maxEmployees: comp.plan.maxEmployees,
      faceMatchThreshold: comp.faceMatchThreshold,
      orphanShiftHours: comp.orphanShiftHours,
      active: comp.active,
    });
    setCompanyModalOpen(true);
  };

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    const dto = createCompanyDTO({
      id: editingCompany?.id,
      name: companyForm.name,
      active: companyForm.active,
      plan: {
        maxBranches: Number(companyForm.maxBranches),
        maxEmployees: Number(companyForm.maxEmployees),
      },
      faceMatchThreshold: Number(companyForm.faceMatchThreshold),
      orphanShiftHours: Number(companyForm.orphanShiftHours),
      createdAt: editingCompany?.createdAt,
    });

    const errors = validateCompany(dto);
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }

    try {
      if (editingCompany) {
        await companyRepo.update(editingCompany.id, {
          name: dto.name,
          active: dto.active,
          plan: dto.plan,
          faceMatchThreshold: dto.faceMatchThreshold,
          orphanShiftHours: dto.orphanShiftHours,
        });
        showToast('Empresa actualizada correctamente', 'success');
      } else {
        await companyRepo.create(dto);
        showToast('Empresa creada correctamente', 'success');
      }
      setCompanyModalOpen(false);
      await loadCompanies();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando empresa',
        'error'
      );
    }
  };

  const toggleCompanyActive = async (comp: Company) => {
    try {
      await companyRepo.update(comp.id, { active: !comp.active });
      showToast(
        comp.active
          ? `Empresa "${comp.name}" suspendida`
          : `Empresa "${comp.name}" activada`,
        'success'
      );
      await loadCompanies();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo cambiar el estado',
        'error'
      );
    }
  };

  const openUsersModal = async (comp: Company) => {
    setUsersModalCompany(comp);
    setLoadingUsers(true);
    setUserForm({
      displayName: '',
      email: '',
      password: '',
      role: ROLES.ADMIN,
      branchId: '',
    });
    try {
      const [uList, bList] = await Promise.all([
        authRepo.listUsersByCompany(comp.id),
        branchRepo.listByCompany(comp.id),
      ]);
      setCompanyUsers(uList);
      setCompanyBranches(bList);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al cargar usuarios',
        'error'
      );
    } finally {
      setLoadingUsers(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usersModalCompany) return;
    if (userForm.role === ROLES.KIOSK && !userForm.branchId) {
      showToast(
        'Para crear un usuario Kiosco debés seleccionar una sucursal.',
        'error'
      );
      return;
    }
    if (userForm.password.length < 6) {
      showToast('La contraseña debe tener al menos 6 caracteres.', 'error');
      return;
    }

    setSavingUser(true);
    try {
      await authRepo.createManagedUser({
        email: userForm.email,
        password: userForm.password,
        displayName: userForm.displayName,
        role: userForm.role,
        companyId: usersModalCompany.id,
        branchId: userForm.role === ROLES.KIOSK ? userForm.branchId : null,
      });
      showToast('Usuario creado sin cerrar tu sesión SuperAdmin', 'success');
      setUserForm({
        displayName: '',
        email: '',
        password: '',
        role: ROLES.ADMIN,
        branchId: '',
      });
      const updated = await authRepo.listUsersByCompany(usersModalCompany.id);
      setCompanyUsers(updated);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo crear el usuario',
        'error'
      );
    } finally {
      setSavingUser(false);
    }
  };

  const toggleUserActive = async (u: UserProfile) => {
    try {
      await authRepo.updateUserActive(u.id, !u.active);
      setCompanyUsers((prev) =>
        prev.map((item) =>
          item.id === u.id ? { ...item, active: !item.active } : item
        )
      );
      showToast('Estado de usuario actualizado', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error actualizando usuario',
        'error'
      );
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-900 text-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight">Panel SuperAdmin</h1>
              <p className="text-xs text-slate-400">{user?.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadCompanies()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Actualizar
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600/90 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-600"
            >
              <LogOut className="h-3.5 w-3.5" />
              Salir
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        {/* Navegación SuperAdmin: Empresas | Feriados y Días Laborales */}
        <div className="mb-6 inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setActiveSection('companies')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
              activeSection === 'companies'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="h-4 w-4" />
            Empresas ({companies.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('calendar')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
              activeSection === 'calendar'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="h-4 w-4" />
            Feriados y Días Laborales ({globalHolidays.length})
          </button>
        </div>

        {activeSection === 'calendar' ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-slate-900">
                  Calendario Global — Feriados y Días Laborales
                </h2>
                <p className="text-sm text-slate-500">
                  Las fechas cargadas aquí se sincronizan automáticamente en todas las empresas. Cada cliente podrá sumar además sus propias fechas especiales.
                </p>
              </div>
              <button
                type="button"
                disabled={seedingHolidays}
                onClick={() => void handleSeedArgentinaHolidays()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {seedingHolidays
                  ? 'Cargando...'
                  : 'Cargar feriados nacionales AR 2026'}
              </button>
            </div>

            <form
              onSubmit={handleSaveGlobalHoliday}
              className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Fecha
                </label>
                <QuickDatePicker
                  value={holidayDate}
                  onChange={setHolidayDate}
                  required
                  dark={false}
                  ariaLabel="Elegir fecha del calendario global"
                />
              </div>

              <div className="min-w-[220px] flex-1">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Descripción
                </label>
                <input
                  type="text"
                  required
                  value={holidayName}
                  onChange={(e) => setHolidayName(e.target.value)}
                  placeholder="Ej. Día de la Independencia / Puente turístico"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Tipo de día
                </label>
                <select
                  value={holidayKind}
                  onChange={(e) => setHolidayKind(e.target.value as HolidayKind)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  <option value={HOLIDAY_KINDS.FERIADO}>Feriado</option>
                  <option value={HOLIDAY_KINDS.NO_LABORABLE}>Día no laborable</option>
                  <option value={HOLIDAY_KINDS.LABORAL}>Día laboral</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={savingHoliday}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {savingHoliday ? 'Guardando...' : 'Agregar fecha global'}
              </button>
            </form>

            {loadingHolidays ? (
              <LoadingSpinner label="Cargando calendario global..." />
            ) : globalHolidays.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                <CalendarDays className="mx-auto mb-2 h-8 w-8 text-slate-400" />
                No hay feriados ni días laborales cargados en el calendario global.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white shadow-sm">
                {globalHolidays.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-slate-900">{h.name}</p>
                        <StatusBadge
                          variant={
                            h.kind === HOLIDAY_KINDS.LABORAL
                              ? 'green'
                              : h.kind === HOLIDAY_KINDS.NO_LABORABLE
                                ? 'amber'
                                : 'purple'
                          }
                        >
                          {HOLIDAY_KIND_LABELS[h.kind || HOLIDAY_KINDS.FERIADO]}
                        </StatusBadge>
                      </div>
                      <p className="text-xs text-slate-500">
                        {formatDateKeyDisplay(h.date)} ({h.date})
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteGlobalHoliday(h)}
                      className="rounded-lg p-2 text-rose-600 hover:bg-rose-50"
                      title="Eliminar fecha global"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Empresas Registradas</h2>
            <p className="text-sm text-slate-500">
              Cupos contabilizan todos los registros creados (activos + inactivos).
            </p>
          </div>
          <button
            type="button"
            onClick={openNewCompany}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Nueva Empresa
          </button>
        </div>

        {loading ? (
          <LoadingSpinner label="Cargando empresas..." />
        ) : companies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <Building2 className="mx-auto h-10 w-10 text-slate-400" />
            <p className="mt-3 text-sm font-medium text-slate-600">
              Todavía no hay empresas creadas.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {companies.map((comp) => {
              const usage = usageMap[comp.id] || { branchesCount: 0, employeesCount: 0 };
              return (
                <div
                  key={comp.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-lg font-bold text-slate-900">{comp.name}</h3>
                        <p className="text-xs text-slate-400">
                          Alta: {formatTucumanDate(comp.createdAt)} · ID: {comp.id.slice(0, 8)}…
                        </p>
                      </div>
                      <StatusBadge variant={comp.active ? 'green' : 'red'}>
                        {comp.active ? 'Activa' : 'Suspendida'}
                      </StatusBadge>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-slate-50 p-3">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Store className="h-3.5 w-3.5" />
                          Sucursales (total)
                        </div>
                        <p className="mt-1 text-lg font-bold text-slate-900">
                          {usage.branchesCount}{' '}
                          <span className="text-xs font-normal text-slate-400">
                            / {comp.plan.maxBranches}
                          </span>
                        </p>
                      </div>

                      <div className="rounded-xl bg-slate-50 p-3">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <Users className="h-3.5 w-3.5" />
                          Empleados (total)
                        </div>
                        <p className="mt-1 text-lg font-bold text-slate-900">
                          {usage.employeesCount}{' '}
                          <span className="text-xs font-normal text-slate-400">
                            / {comp.plan.maxEmployees}
                          </span>
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-100 pt-4">
                    <button
                      type="button"
                      onClick={() => openEditCompany(comp)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void openUsersModal(comp)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <UserPlus className="h-3.5 w-3.5" />
                      Usuarios
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleCompanyActive(comp)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${
                        comp.active
                          ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                          : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {comp.active ? 'Suspender' : 'Activar'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
          </>
        )}
      </main>

      <Modal
        open={companyModalOpen}
        onClose={() => setCompanyModalOpen(false)}
        title={editingCompany ? 'Editar Empresa' : 'Nueva Empresa'}
      >
        <form onSubmit={handleSaveCompany} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-slate-700">
              Nombre comercial
            </label>
            <input
              type="text"
              required
              value={companyForm.name}
              onChange={(e) => setCompanyForm({ ...companyForm, name: e.target.value })}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Máx. Sucursales
              </label>
              <input
                type="number"
                min={1}
                required
                value={companyForm.maxBranches}
                onChange={(e) =>
                  setCompanyForm({ ...companyForm, maxBranches: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Máx. Empleados
              </label>
              <input
                type="number"
                min={1}
                required
                value={companyForm.maxEmployees}
                onChange={(e) =>
                  setCompanyForm({ ...companyForm, maxEmployees: Number(e.target.value) })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Umbral facial (distancia)
              </label>
              <input
                type="number"
                step="0.01"
                min={0.3}
                max={0.8}
                value={companyForm.faceMatchThreshold}
                onChange={(e) =>
                  setCompanyForm({
                    ...companyForm,
                    faceMatchThreshold: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700">
                Turno huérfano (hs)
              </label>
              <input
                type="number"
                min={6}
                max={24}
                value={companyForm.orphanShiftHours}
                onChange={(e) =>
                  setCompanyForm({
                    ...companyForm,
                    orphanShiftHours: Number(e.target.value),
                  })
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={companyForm.active}
              onChange={(e) => setCompanyForm({ ...companyForm, active: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
            Empresa activa (si se desactiva bloquea Admin y Kiosco)
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCompanyModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Guardar
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(usersModalCompany)}
        onClose={() => setUsersModalCompany(null)}
        title={`Usuarios — ${usersModalCompany?.name || ''}`}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-6">
          <form
            onSubmit={handleCreateUser}
            className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
          >
            <h4 className="text-sm font-bold text-slate-800">
              Alta de usuario Admin o Kiosco
            </h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                placeholder="Nombre visible (ej. Admin Local)"
                value={userForm.displayName}
                onChange={(e) =>
                  setUserForm({ ...userForm, displayName: e.target.value })
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <select
                value={userForm.role}
                onChange={(e) =>
                  setUserForm({
                    ...userForm,
                    role: e.target.value as 'admin' | 'kiosk',
                  })
                }
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value={ROLES.ADMIN}>Administrador</option>
                <option value={ROLES.KIOSK}>Terminal Kiosco (Tablet)</option>
              </select>
              <input
                type="email"
                required
                placeholder="Email de acceso"
                value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Contraseña (mín. 6 caracteres)"
                value={userForm.password}
                onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>

            {userForm.role === ROLES.KIOSK && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Sucursal asignada al Kiosco
                </label>
                {companyBranches.length === 0 ? (
                  <p className="text-xs text-amber-700">
                    Esta empresa todavía no tiene sucursales. El Admin también puede crear sucursales y sus cuentas Kiosco directamente desde su panel.
                  </p>
                ) : (
                  <select
                    required
                    value={userForm.branchId}
                    onChange={(e) =>
                      setUserForm({ ...userForm, branchId: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Seleccionar sucursal...</option>
                    {companyBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} {b.kioskEmail ? `(actual: ${b.kioskEmail})` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={savingUser}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {savingUser ? 'Creando usuario...' : 'Crear usuario'}
            </button>
          </form>

          <div>
            <h4 className="mb-2 text-sm font-bold text-slate-800">Usuarios actuales</h4>
            {loadingUsers ? (
              <LoadingSpinner label="Cargando usuarios..." />
            ) : companyUsers.length === 0 ? (
              <p className="text-sm text-slate-500">Sin usuarios registrados.</p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {companyUsers.map((u) => {
                  const br = companyBranches.find((b) => b.id === u.branchId);
                  return (
                    <div
                      key={u.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {u.displayName || u.email}
                        </p>
                        <p className="text-xs text-slate-500">
                          {u.email} {br ? `· Sucursal: ${br.name}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge variant={u.role === ROLES.ADMIN ? 'blue' : 'purple'}>
                          {u.role}
                        </StatusBadge>
                        <button
                          type="button"
                          onClick={() => void toggleUserActive(u)}
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            u.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-700'
                          }`}
                        >
                          {u.active ? 'Activo' : 'Inactivo'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
