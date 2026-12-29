import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { Copy, RefreshCw } from 'lucide-react';
import { authRepo, companyRepo, invitationRepo } from '../../services';
import type { CompanyUsageCounts } from '../../services/contracts';
import type { Company, Invitation, UserProfile } from '../../domain/models';
import { inferPlanTemplateName } from '../../domain/constants';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import { useToast } from '../../shared/components/ToastProvider';
import { formatTucumanDateTime } from '../../utils/timezone';
import type { SuperAdminOutletContext } from '../layouts/SuperAdminLayout';

interface CompanyRow {
  company: Company;
  usage: CompanyUsageCounts;
  primaryAdmin: UserProfile | null;
  planName: string;
}

function MainMenuPage() {
  const { searchQuery, refreshTrigger } =
    useOutletContext<SuperAdminOutletContext>();
  const { showToast } = useToast();

  const [rows, setRows] = useState<CompanyRow[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [companies, invites] = await Promise.all([
        companyRepo.getAll(),
        invitationRepo.listAll().catch(() => [] as Invitation[]),
      ]);

      const enriched = await Promise.all(
        companies.map(async (company): Promise<CompanyRow> => {
          const [usage, users] = await Promise.all([
            companyRepo.getUsageCounts(company.id).catch(() => ({
              branchesCount: 0,
              employeesCount: 0,
            })),
            authRepo.listUsersByCompany(company.id).catch(() => [] as UserProfile[]),
          ]);
          const primaryAdmin =
            users.find((u) => u.role === 'admin' && u.active) ||
            users.find((u) => u.role === 'admin') ||
            null;
          return {
            company,
            usage,
            primaryAdmin,
            planName: inferPlanTemplateName(company.plan),
          };
        })
      );

      enriched.sort(
        (a, b) =>
          new Date(b.company.createdAt).getTime() -
          new Date(a.company.createdAt).getTime()
      );

      setRows(enriched);
      setInvitations(invites);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al cargar métricas',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, refreshTrigger]);

  const activePendingInvitations = useMemo(
    () =>
      invitations.filter(
        (inv) =>
          inv.status === 'pending' &&
          new Date(inv.expiresAt).getTime() > Date.now()
      ),
    [invitations]
  );

  const expiringSoonCount = useMemo(() => {
    const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    return activePendingInvitations.filter(
      (inv) => new Date(inv.expiresAt).getTime() - now <= threeDaysMs
    ).length;
  }, [activePendingInvitations]);

  const kpis = useMemo(() => {
    const activeCompanies = rows.filter((r) => r.company.active).length;
    const suspendedCompanies = rows.length - activeCompanies;
    const totalEmployees = rows.reduce((acc, r) => acc + r.usage.employeesCount, 0);
    const totalEmployeeQuota = rows
      .filter((r) => r.company.active)
      .reduce((acc, r) => acc + r.company.plan.maxEmployees, 0);
    const totalBranches = rows.reduce((acc, r) => acc + r.usage.branchesCount, 0);
    const totalBranchQuota = rows
      .filter((r) => r.company.active)
      .reduce((acc, r) => acc + r.company.plan.maxBranches, 0);

    return [
      {
        label: 'Negocios Afiliados',
        value: String(rows.length),
        detail: `${activeCompanies} activos · ${suspendedCompanies} suspendidos`,
      },
      {
        label: 'Operarios totales',
        value: String(totalEmployees),
        detail: `De ${totalEmployeeQuota} cupos activos`,
      },
      {
        label: 'Sucursales registradas',
        value: String(totalBranches),
        detail: `De ${totalBranchQuota} cupos activos`,
      },
      {
        label: 'Invitaciones pendientes',
        value: String(activePendingInvitations.length),
        detail:
          expiringSoonCount > 0
            ? `${expiringSoonCount} vence(n) en menos de 72 hs`
            : 'Todas vigentes',
      },
    ];
  }, [rows, activePendingInvitations, expiringSoonCount]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    if (!normalizedQuery) return rows;
    return rows.filter(
      (r) =>
        r.company.name.toLowerCase().includes(normalizedQuery) ||
        r.planName.toLowerCase().includes(normalizedQuery) ||
        (r.primaryAdmin?.displayName || '').toLowerCase().includes(normalizedQuery) ||
        (r.primaryAdmin?.email || '').toLowerCase().includes(normalizedQuery)
    );
  }, [rows, normalizedQuery]);

  const filteredPendingInvites = useMemo(() => {
    if (!normalizedQuery) return activePendingInvitations;
    return activePendingInvitations.filter(
      (inv) =>
        inv.suggestedBusinessName.toLowerCase().includes(normalizedQuery) ||
        inv.suggestedEmail.toLowerCase().includes(normalizedQuery) ||
        inv.planName.toLowerCase().includes(normalizedQuery)
    );
  }, [activePendingInvitations, normalizedQuery]);

  const copyInviteLink = async (token: string) => {
    const url = `${window.location.origin}/onboarding/${token}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('Enlace de invitación copiado', 'success');
    } catch {
      showToast('No se pudo copiar el enlace', 'error');
    }
  };

  if (loading) {
    return <LoadingSpinner label="Cargando resumen de plataforma..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <div
            key={kpi.label}
            className="bg-card border border-border rounded-xl p-5 shadow-[0_1px_2px_rgba(14,22,41,0.04)] flex flex-col gap-1.5"
          >
            <span className="text-xs font-medium text-slate-500">
              {kpi.label}
            </span>
            <span className="text-2xl font-bold text-prussian tracking-tight">
              {kpi.value}
            </span>
            <span className="text-xs text-slate-400">{kpi.detail}</span>
          </div>
        ))}
      </section>

      <section className="bg-card border border-border rounded-xl shadow-[0_1px_2px_rgba(14,22,41,0.04)] overflow-hidden">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-prussian">
              Negocios registrados e invitaciones recientes
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Datos en vivo de empresas activas, cupos utilizados e invitaciones pendientes
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-prussian hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualizar
          </button>
        </div>

        <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-canvas text-xs font-semibold text-slate-500 uppercase tracking-wide sticky top-0 border-b border-border">
              <tr>
                <th className="px-5 py-3">Negocio</th>
                <th className="px-5 py-3">Admin / Contacto</th>
                <th className="px-5 py-3">Plan</th>
                <th className="px-5 py-3">Sucursales</th>
                <th className="px-5 py-3">Operarios</th>
                <th className="px-5 py-3">Estado</th>
                <th className="px-5 py-3">Alta / Vencimiento</th>
                <th className="px-5 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredPendingInvites.map((inv) => (
                <tr
                  key={`inv-${inv.token}`}
                  className="hover:bg-slate-50/80 transition-colors bg-accent-soft/30"
                >
                  <td className="px-5 py-3.5 font-medium text-prussian whitespace-nowrap">
                    {inv.suggestedBusinessName || 'Sin nombre sugerido'}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="flex flex-col leading-tight">
                      <span className="text-prussian font-medium">
                        Invitación por enlace
                      </span>
                      <span className="text-xs text-slate-500">
                        {inv.suggestedEmail || 'Email libre'}
                      </span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                    {inv.planName}
                  </td>
                  <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                    0 / {inv.plan.maxBranches}
                  </td>
                  <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                    0 / {inv.plan.maxEmployees}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border bg-accent-soft text-accent border-accent/25">
                      Pendiente
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                    Vence {formatTucumanDateTime(inv.expiresAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void copyInviteLink(inv.token)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:text-accent-hover cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copiar enlace
                    </button>
                  </td>
                </tr>
              ))}

              {filteredRows.map(({ company, usage, primaryAdmin, planName }) => (
                <tr
                  key={company.id}
                  className="hover:bg-slate-50/80 transition-colors"
                >
                  <td className="px-5 py-3.5 font-medium text-prussian whitespace-nowrap">
                    {company.name}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="flex flex-col leading-tight">
                      <span className="text-prussian font-medium">
                        {primaryAdmin?.displayName || 'Sin admin asignado'}
                      </span>
                      <span className="text-xs text-slate-500">
                        {primaryAdmin?.email || '—'}
                      </span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                    {planName}
                  </td>
                  <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                    <span className="font-semibold text-prussian">
                      {usage.branchesCount}
                    </span>{' '}
                    / {company.plan.maxBranches}
                  </td>
                  <td className="px-5 py-3.5 text-slate-700 whitespace-nowrap">
                    <span className="font-semibold text-prussian">
                      {usage.employeesCount}
                    </span>{' '}
                    / {company.plan.maxEmployees}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                        company.active
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {company.active ? 'Activo' : 'Suspendido'}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                    {formatTucumanDateTime(company.createdAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right whitespace-nowrap">
                    <Link
                      to={`/super-admin/tenants?company=${encodeURIComponent(company.id)}`}
                      className="text-xs font-medium text-accent hover:text-accent-hover"
                    >
                      Gestionar
                    </Link>
                  </td>
                </tr>
              ))}

              {filteredRows.length === 0 && filteredPendingInvites.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-sm text-slate-400"
                  >
                    No se encontraron negocios ni invitaciones con ese criterio.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default MainMenuPage;
