import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Ban,
  Building2,
  Copy,
  Edit3,
  Link2,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  authRepo,
  branchRepo,
  companyRepo,
  invitationRepo,
} from '../../services';
import type { CompanyUsageCounts } from '../../services/contracts';
import {
  PLAN_TEMPLATES,
  ROLES,
  getPlanTemplateById,
  inferPlanTemplateName,
} from '../../domain/constants';
import {
  createCompanyDTO,
  type Branch,
  type Company,
  type Invitation,
  type UserProfile,
} from '../../domain/models';
import { validateCompany } from '../../domain/validators';
import { formatTucumanDateTime } from '../../utils/timezone';
import { loadSuperAdminDefaults } from '../../utils/superAdminDefaults';
import Modal from '../../shared/components/Modal';
import Button from '../../shared/components/Button';
import { StatusBadge } from '../../shared/components/StatusBadge';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import { useToast } from '../../shared/components/ToastProvider';
import type { SuperAdminOutletContext } from '../layouts/SuperAdminLayout';

function TenantsClientsPage() {
  const { searchQuery, refreshTrigger, openInviteModal } =
    useOutletContext<SuperAdminOutletContext>();
  const [searchParams] = useSearchParams();
  const highlightedCompanyId = searchParams.get('company') || '';
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<'companies' | 'invitations'>(
    'companies'
  );
  const [companies, setCompanies] = useState<Company[]>([]);
  const [usageMap, setUsageMap] = useState<Record<string, CompanyUsageCounts>>(
    {}
  );
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal Crear / Editar Empresa
  const [companyModalOpen, setCompanyModalOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<Company | null>(null);
  const [selectedPlanPreset, setSelectedPlanPreset] = useState<string>('pro');
  const [companyForm, setCompanyForm] = useState({
    name: '',
    maxBranches: 5,
    maxEmployees: 40,
    faceMatchThreshold: 0.55,
    orphanShiftHours: 16,
    active: true,
  });
  const [savingCompany, setSavingCompany] = useState(false);

  // Modal Usuarios (Admin / Kiosk)
  const [usersModalCompany, setUsersModalCompany] = useState<Company | null>(
    null
  );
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

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [list, invites] = await Promise.all([
        companyRepo.getAll(),
        invitationRepo.listAll().catch(() => [] as Invitation[]),
      ]);
      setCompanies(list);
      setInvitations(invites);

      const entries = await Promise.all(
        list.map(async (c): Promise<[string, CompanyUsageCounts]> => {
          try {
            const counts = await companyRepo.getUsageCounts(c.id);
            return [c.id, counts];
          } catch {
            return [c.id, { branchesCount: 0, employeesCount: 0 }];
          }
        })
      );
      setUsageMap(Object.fromEntries(entries));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error cargando negocios',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshTrigger]);

  const openNewCompanyModal = () => {
    const defaults = loadSuperAdminDefaults();
    const pro = getPlanTemplateById('pro');
    setEditingCompany(null);
    setSelectedPlanPreset('pro');
    setCompanyForm({
      name: '',
      maxBranches: pro?.maxBranches ?? 5,
      maxEmployees: pro?.maxEmployees ?? 40,
      faceMatchThreshold: defaults.faceMatchThreshold,
      orphanShiftHours: defaults.orphanShiftHours,
      active: true,
    });
    setCompanyModalOpen(true);
  };

  const openEditCompanyModal = (comp: Company) => {
    setEditingCompany(comp);
    const matching = PLAN_TEMPLATES.find(
      (t) =>
        t.maxBranches === comp.plan.maxBranches &&
        t.maxEmployees === comp.plan.maxEmployees
    );
    setSelectedPlanPreset(matching ? matching.id : 'custom');
    setCompanyForm({
      name: comp.name,
      maxBranches: comp.plan.maxBranches,
      maxEmployees: comp.plan.maxEmployees,
      faceMatchThreshold: comp.faceMatchThreshold ?? 0.55,
      orphanShiftHours: comp.orphanShiftHours ?? 16,
      active: comp.active,
    });
    setCompanyModalOpen(true);
  };

  const handlePlanPresetChange = (presetId: string) => {
    setSelectedPlanPreset(presetId);
    const tpl = getPlanTemplateById(presetId);
    if (tpl) {
      setCompanyForm((prev) => ({
        ...prev,
        maxBranches: tpl.maxBranches,
        maxEmployees: tpl.maxEmployees,
      }));
    }
  };

  const handleSaveCompany = async (e: FormEvent) => {
    e.preventDefault();
    const defaults = loadSuperAdminDefaults();
    const dto = createCompanyDTO({
      id: editingCompany?.id,
      name: companyForm.name,
      active: companyForm.active,
      plan: {
        maxBranches: Number(companyForm.maxBranches),
        maxEmployees: Number(companyForm.maxEmployees),
      },
      timezone: editingCompany?.timezone || defaults.timezone,
      faceMatchThreshold: Number(companyForm.faceMatchThreshold),
      orphanShiftHours: Number(companyForm.orphanShiftHours),
      createdAt: editingCompany?.createdAt,
      invitationToken: editingCompany?.invitationToken,
    });

    const errors = validateCompany(dto);
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }

    setSavingCompany(true);
    try {
      if (editingCompany) {
        await companyRepo.update(editingCompany.id, {
          name: dto.name,
          active: dto.active,
          plan: dto.plan,
          faceMatchThreshold: dto.faceMatchThreshold,
          orphanShiftHours: dto.orphanShiftHours,
        });
        showToast('Negocio actualizado correctamente', 'success');
      } else {
        await companyRepo.create(dto);
        showToast('Negocio creado correctamente', 'success');
      }
      setCompanyModalOpen(false);
      await loadAll();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando negocio',
        'error'
      );
    } finally {
      setSavingCompany(false);
    }
  };

  const handleToggleCompanyActive = async (comp: Company) => {
    try {
      await companyRepo.update(comp.id, { active: !comp.active });
      showToast(
        comp.active
          ? `${comp.name} fue suspendida.`
          : `${comp.name} fue reactivada.`,
        'info'
      );
      await loadAll();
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
      const [users, branches] = await Promise.all([
        authRepo.listUsersByCompany(comp.id),
        branchRepo.listByCompany(comp.id),
      ]);
      setCompanyUsers(users);
      setCompanyBranches(branches);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error cargando usuarios',
        'error'
      );
    } finally {
      setLoadingUsers(false);
    }
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!usersModalCompany) return;
    if (userForm.role === ROLES.KIOSK && !userForm.branchId) {
      showToast('Seleccioná la sucursal para la cuenta Kiosco.', 'error');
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
      showToast(
        `Usuario ${userForm.role} creado sin cerrar tu sesión SuperAdmin`,
        'success'
      );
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

  const handleToggleUserActive = async (u: UserProfile) => {
    if (!usersModalCompany) return;
    try {
      await authRepo.updateUserActive(u.id, !u.active);
      const updated = await authRepo.listUsersByCompany(usersModalCompany.id);
      setCompanyUsers(updated);
      showToast('Estado del usuario actualizado', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error actualizando usuario',
        'error'
      );
    }
  };

  const handleCopyInvite = async (token: string) => {
    const url = `${window.location.origin}/onboarding/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Enlace de onboarding copiado', 'success');
    } catch {
      showToast('No se pudo copiar el enlace', 'error');
    }
  };

  const handleRevokeInvite = async (inv: Invitation) => {
    try {
      await invitationRepo.revoke(inv.token);
      showToast('Invitación revocada', 'info');
      await loadAll();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo revocar la invitación',
        'error'
      );
    }
  };

  const handleDeleteInvite = async (inv: Invitation) => {
    try {
      await invitationRepo.remove(inv.token);
      showToast('Invitación eliminada', 'success');
      await loadAll();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo eliminar',
        'error'
      );
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredCompanies = useMemo(() => {
    if (!normalizedQuery) return companies;
    return companies.filter(
      (c) =>
        c.name.toLowerCase().includes(normalizedQuery) ||
        inferPlanTemplateName(c.plan).toLowerCase().includes(normalizedQuery)
    );
  }, [companies, normalizedQuery]);

  const filteredInvitations = useMemo(() => {
    if (!normalizedQuery) return invitations;
    return invitations.filter(
      (inv) =>
        inv.suggestedBusinessName.toLowerCase().includes(normalizedQuery) ||
        inv.suggestedEmail.toLowerCase().includes(normalizedQuery) ||
        inv.planName.toLowerCase().includes(normalizedQuery)
    );
  }, [invitations, normalizedQuery]);

  const pendingInvitesCount = invitations.filter(
    (i) => i.status === 'pending' && new Date(i.expiresAt).getTime() > Date.now()
  ).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-prussian">
            Negocios y Clientes
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Alta directa de empresas, cupos de plan, cuentas Admin/Kiosco e
            invitaciones de onboarding.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-2 text-xs font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refrescar
          </button>
          <Button
            type="button"
            onClick={openNewCompanyModal}
            className="bg-accent hover:bg-accent-hover text-white"
          >
            <Plus className="w-4 h-4" />
            Nueva Empresa
          </Button>
        </div>
      </div>

      {/* Tabs */}
      <div className="inline-flex self-start rounded-xl bg-accent-soft border border-border p-1">
        <button
          type="button"
          onClick={() => setActiveTab('companies')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer ${
            activeTab === 'companies'
              ? 'bg-white text-prussian shadow-sm'
              : 'text-slate-600 hover:text-prussian'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" />
          Empresas ({companies.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('invitations')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition cursor-pointer ${
            activeTab === 'invitations'
              ? 'bg-white text-prussian shadow-sm'
              : 'text-slate-600 hover:text-prussian'
          }`}
        >
          <Link2 className="w-3.5 h-3.5" />
          Invitaciones ({pendingInvitesCount} pendientes)
        </button>
      </div>

      {loading ? (
        <LoadingSpinner label="Cargando clientes..." />
      ) : activeTab === 'companies' ? (
        filteredCompanies.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-white p-12 text-center">
            <Building2 className="w-10 h-10 mx-auto text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-prussian">
              No hay empresas para mostrar
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Creá una empresa directamente o enviá un enlace de invitación.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredCompanies.map((comp) => {
              const usage = usageMap[comp.id] || {
                branchesCount: 0,
                employeesCount: 0,
              };
              const planLabel = inferPlanTemplateName(comp.plan);
              const isHighlighted = highlightedCompanyId === comp.id;

              return (
                <div
                  key={comp.id}
                  className={`flex flex-col justify-between rounded-xl border bg-card p-5 shadow-[0_1px_2px_rgba(14,22,41,0.04)] transition ${
                    isHighlighted
                      ? 'border-prussian ring-2 ring-prussian/15'
                      : 'border-border'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-prussian truncate">
                            {comp.name}
                          </h3>
                          <StatusBadge variant="blue">{planLabel}</StatusBadge>
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Alta: {formatTucumanDateTime(comp.createdAt)}
                        </p>
                      </div>
                      <StatusBadge variant={comp.active ? 'green' : 'red'}>
                        {comp.active ? 'Activa' : 'Suspendida'}
                      </StatusBadge>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-canvas border border-border p-3 text-xs">
                      <div>
                        <span className="text-slate-500">Sucursales</span>
                        <p className="mt-0.5 text-base font-bold text-prussian">
                          {usage.branchesCount}{' '}
                          <span className="text-xs font-normal text-slate-400">
                            / {comp.plan.maxBranches}
                          </span>
                        </p>
                      </div>
                      <div>
                        <span className="text-slate-500">Operarios</span>
                        <p className="mt-0.5 text-base font-bold text-prussian">
                          {usage.employeesCount}{' '}
                          <span className="text-xs font-normal text-slate-400">
                            / {comp.plan.maxEmployees}
                          </span>
                        </p>
                      </div>
                    </div>

                    <p className="mt-3 text-[11px] text-slate-500">
                      Umbral facial: <strong>{comp.faceMatchThreshold}</strong> ·
                      Turno huérfano: <strong>{comp.orphanShiftHours} hs</strong>
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3">
                    <button
                      type="button"
                      onClick={() => openEditCompanyModal(comp)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-white px-2.5 py-2 text-xs font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void openUsersModal(comp)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-border bg-accent-soft px-2.5 py-2 text-xs font-semibold text-prussian hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Users className="w-3.5 h-3.5" />
                      Usuarios
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleCompanyActive(comp)}
                      className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-2 text-xs font-semibold cursor-pointer ${
                        comp.active
                          ? 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {comp.active ? 'Suspender' : 'Activar'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="bg-card border border-border rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-prussian">
                Historial de invitaciones de onboarding
              </h2>
              <p className="text-xs text-slate-500">
                Cada enlace es de uso único y permite al cliente crear su negocio
                y cuenta Admin.
              </p>
            </div>
            <Button
              type="button"
              onClick={openInviteModal}
              className="bg-accent hover:bg-accent-hover text-white text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Nueva invitación
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-canvas text-xs font-semibold text-slate-500 uppercase border-b border-border">
                <tr>
                  <th className="px-4 py-3">Negocio sugerido</th>
                  <th className="px-4 py-3">Email sugerido</th>
                  <th className="px-4 py-3">Plan / Cupos</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-4 py-3">Vigencia</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredInvitations.map((inv) => {
                  const isExpired =
                    inv.status === 'pending' &&
                    new Date(inv.expiresAt).getTime() < Date.now();
                  return (
                    <tr key={inv.token} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-prussian">
                        {inv.suggestedBusinessName || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {inv.suggestedEmail || 'Libre'}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        <span className="font-semibold">{inv.planName}</span> (
                        {inv.plan.maxBranches} suc. / {inv.plan.maxEmployees} op.)
                      </td>
                      <td className="px-4 py-3">
                        {inv.status === 'used' ? (
                          <StatusBadge variant="green">Utilizada</StatusBadge>
                        ) : inv.status === 'revoked' ? (
                          <StatusBadge variant="red">Revocada</StatusBadge>
                        ) : isExpired ? (
                          <StatusBadge variant="amber">Vencida</StatusBadge>
                        ) : (
                          <StatusBadge variant="blue">Pendiente</StatusBadge>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {inv.status === 'used' && inv.usedAt
                          ? `Usada ${formatTucumanDateTime(inv.usedAt)}`
                          : `Vence ${formatTucumanDateTime(inv.expiresAt)}`}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {inv.status === 'pending' && !isExpired && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleCopyInvite(inv.token)}
                                className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1 text-xs font-medium text-prussian hover:bg-slate-50 cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                Copiar
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleRevokeInvite(inv)}
                                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 cursor-pointer"
                              >
                                <Ban className="w-3 h-3" />
                                Revocar
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteInvite(inv)}
                            title="Eliminar registro"
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredInvitations.length === 0 && (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-10 text-center text-xs text-slate-400"
                    >
                      Todavía no hay invitaciones generadas.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal Alta/Edición Empresa */}
      <Modal
        isOpen={companyModalOpen}
        onClose={() => setCompanyModalOpen(false)}
        title={editingCompany ? 'Editar Empresa' : 'Nueva Empresa'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveCompany} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Nombre del negocio
            </label>
            <input
              type="text"
              required
              value={companyForm.name}
              onChange={(e) =>
                setCompanyForm({ ...companyForm, name: e.target.value })
              }
              placeholder="Ej: Supermercado Norte SRL"
              className="w-full rounded-lg border border-border px-3.5 py-2 text-sm text-prussian"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Plantilla rápida de cupos
            </label>
            <select
              value={selectedPlanPreset}
              onChange={(e) => handlePlanPresetChange(e.target.value)}
              className="w-full rounded-lg border border-border bg-white px-3.5 py-2 text-sm text-prussian"
            >
              {PLAN_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} — {tpl.maxBranches} suc. / {tpl.maxEmployees} op.
                </option>
              ))}
              <option value="custom">Personalizado</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Máx. Sucursales
              </label>
              <input
                type="number"
                min={1}
                required
                value={companyForm.maxBranches}
                onChange={(e) => {
                  setSelectedPlanPreset('custom');
                  setCompanyForm({
                    ...companyForm,
                    maxBranches: Number(e.target.value),
                  });
                }}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Máx. Operarios
              </label>
              <input
                type="number"
                min={1}
                required
                value={companyForm.maxEmployees}
                onChange={(e) => {
                  setSelectedPlanPreset('custom');
                  setCompanyForm({
                    ...companyForm,
                    maxEmployees: Number(e.target.value),
                  });
                }}
                className="w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Umbral facial (0.3–0.8)
              </label>
              <input
                type="number"
                step="0.01"
                min={0.3}
                max={0.85}
                value={companyForm.faceMatchThreshold}
                onChange={(e) =>
                  setCompanyForm({
                    ...companyForm,
                    faceMatchThreshold: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Turno huérfano (hs)
              </label>
              <input
                type="number"
                min={4}
                max={24}
                value={companyForm.orphanShiftHours}
                onChange={(e) =>
                  setCompanyForm({
                    ...companyForm,
                    orphanShiftHours: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-border px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-prussian cursor-pointer">
            <input
              type="checkbox"
              checked={companyForm.active}
              onChange={(e) =>
                setCompanyForm({ ...companyForm, active: e.target.checked })
              }
              className="rounded border-border accent-prussian"
            />
            Empresa activa (si se desactiva se bloquea el acceso a Admin y Kiosco)
          </label>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCompanyModalOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={savingCompany}
              className="bg-accent hover:bg-accent-hover text-white"
            >
              {savingCompany ? 'Guardando...' : 'Guardar negocio'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal Gestión de Usuarios (Admin & Kiosk) */}
      <Modal
        isOpen={Boolean(usersModalCompany)}
        onClose={() => setUsersModalCompany(null)}
        title={`Usuarios — ${usersModalCompany?.name || ''}`}
        maxWidthClass="max-w-2xl"
      >
        {loadingUsers ? (
          <LoadingSpinner label="Cargando usuarios..." />
        ) : (
          <div className="space-y-5">
            <form
              onSubmit={handleCreateUser}
              className="space-y-3 rounded-xl border border-border bg-canvas p-4"
            >
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-prussian">
                <UserPlus className="w-4 h-4" />
                Dar de alta cuenta Admin o Kiosco
              </h4>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  placeholder="Nombre visible (ej. Admin o Kiosco Central)"
                  value={userForm.displayName}
                  onChange={(e) =>
                    setUserForm({ ...userForm, displayName: e.target.value })
                  }
                  className="rounded-lg border border-border bg-white px-3 py-2 text-xs"
                />
                <input
                  type="email"
                  required
                  placeholder="correo@empresa.com"
                  value={userForm.email}
                  onChange={(e) =>
                    setUserForm({ ...userForm, email: e.target.value })
                  }
                  className="rounded-lg border border-border bg-white px-3 py-2 text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="Contraseña (mín. 6 caracteres)"
                  value={userForm.password}
                  onChange={(e) =>
                    setUserForm({ ...userForm, password: e.target.value })
                  }
                  className="rounded-lg border border-border bg-white px-3 py-2 text-xs"
                />
                <select
                  value={userForm.role}
                  onChange={(e) =>
                    setUserForm({
                      ...userForm,
                      role: e.target.value as 'admin' | 'kiosk',
                      branchId: '',
                    })
                  }
                  className="rounded-lg border border-border bg-white px-3 py-2 text-xs"
                >
                  <option value={ROLES.ADMIN}>Administrador (Admin)</option>
                  <option value={ROLES.KIOSK}>Terminal Tablet (Kiosco)</option>
                </select>
              </div>

              {userForm.role === ROLES.KIOSK && (
                <div>
                  <select
                    required
                    value={userForm.branchId}
                    onChange={(e) =>
                      setUserForm({ ...userForm, branchId: e.target.value })
                    }
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs"
                  >
                    <option value="">
                      Seleccioná la sucursal asignada a esta tablet...
                    </option>
                    {companyBranches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} {b.kioskEmail ? `(actual: ${b.kioskEmail})` : ''}
                      </option>
                    ))}
                  </select>
                  {companyBranches.length === 0 && (
                    <p className="mt-1 text-[11px] text-amber-700">
                      Esta empresa todavía no tiene sucursales creadas. El Admin
                      puede crear sucursales y cuentas Kiosco desde su panel.
                    </p>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={savingUser}
                  className="bg-accent hover:bg-accent-hover text-white text-xs"
                >
                  {savingUser ? 'Creando...' : 'Crear usuario'}
                </Button>
              </div>
            </form>

            <div>
              <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                Usuarios existentes ({companyUsers.length})
              </h4>
              {companyUsers.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No hay usuarios cargados en esta empresa todavía.
                </p>
              ) : (
                <div className="divide-y divide-border rounded-xl border border-border bg-white">
                  {companyUsers.map((u) => (
                    <div
                      key={u.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-prussian">
                          {u.displayName}{' '}
                          <StatusBadge
                            variant={u.role === ROLES.ADMIN ? 'blue' : 'purple'}
                          >
                            {u.role}
                          </StatusBadge>
                        </p>
                        <p className="text-slate-500">{u.email}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleToggleUserActive(u)}
                        className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                          u.active
                            ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            : 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                        }`}
                      >
                        {u.active ? 'Activo' : 'Inactivo'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

export default TenantsClientsPage;
