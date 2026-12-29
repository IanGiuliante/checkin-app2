import { useCallback, useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Activity,
  CheckCircle2,
  Database,
  RefreshCw,
  Server,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { BACKEND_PROVIDER, companyRepo, systemRepo } from '../../services';
import type {
  GlobalBranchTerminal,
  SystemHealthCheck,
} from '../../services/contracts';
import {
  ADMIN_POLLING_INTERVAL_MS,
  ONLINE_THRESHOLD_MINUTES,
} from '../../domain/constants';
import { formatTucumanDateTime, minutesSince } from '../../utils/timezone';
import { StatusBadge } from '../../shared/components/StatusBadge';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import { useToast } from '../../shared/components/ToastProvider';
import type { SuperAdminOutletContext } from '../layouts/SuperAdminLayout';

function ServerStatusPage() {
  const { searchQuery } = useOutletContext<SuperAdminOutletContext>();
  const { showToast } = useToast();

  const [health, setHealth] = useState<SystemHealthCheck | null>(null);
  const [terminals, setTerminals] = useState<GlobalBranchTerminal[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const runCheck = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);

      try {
        const [healthRes, companies] = await Promise.all([
          systemRepo.checkHealth(),
          companyRepo.getAll(),
        ]);
        const allTerminals = await systemRepo.listAllTerminals(companies);
        setHealth(healthRes);
        setTerminals(allTerminals);
      } catch (err) {
        if (!silent) {
          showToast(
            err instanceof Error
              ? err.message
              : 'Error consultando estado del servidor',
            'error'
          );
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void runCheck();
    const timer = window.setInterval(
      () => void runCheck({ silent: true }),
      ADMIN_POLLING_INTERVAL_MS
    );
    return () => clearInterval(timer);
  }, [runCheck]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredTerminals = useMemo(() => {
    if (!normalizedQuery) return terminals;
    return terminals.filter(
      ({ company, branch }) =>
        company.name.toLowerCase().includes(normalizedQuery) ||
        branch.name.toLowerCase().includes(normalizedQuery) ||
        (branch.kioskEmail || '').toLowerCase().includes(normalizedQuery)
    );
  }, [terminals, normalizedQuery]);

  const onlineTerminalsCount = useMemo(
    () =>
      terminals.filter(
        ({ branch }) => minutesSince(branch.lastSeen) < ONLINE_THRESHOLD_MINUTES
      ).length,
    [terminals]
  );

  if (loading) {
    return <LoadingSpinner label="Verificando salud de servicios y terminales..." />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-prussian">
            Estado de Servidor y Terminales
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitoreo en tiempo real del proveedor backend y latidos de todas las
            tablets Kiosco (actualización cada 60s).
          </p>
        </div>
        <button
          type="button"
          disabled={refreshing}
          onClick={() => void runCheck({ silent: true })}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-white px-3.5 py-2 text-xs font-semibold text-prussian hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
          />
          Verificar ahora
        </button>
      </div>

      {/* Health cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Proveedor Backend</span>
            <Server className="w-4 h-4 text-prussian" />
          </div>
          <p className="text-lg font-bold text-prussian uppercase">
            {BACKEND_PROVIDER}
          </p>
          <p className="text-xs text-slate-400 truncate">
            {health?.targetLabel || '—'}
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Base de Datos</span>
            <Database className="w-4 h-4 text-prussian" />
          </div>
          <div className="flex items-center gap-2">
            {health?.databaseOk ? (
              <StatusBadge variant="green">
                <CheckCircle2 className="w-3.5 h-3.5" /> Operativa
              </StatusBadge>
            ) : (
              <StatusBadge variant="red">
                <XCircle className="w-3.5 h-3.5" /> Error
              </StatusBadge>
            )}
            {health?.databaseLatencyMs !== null &&
              health?.databaseLatencyMs !== undefined && (
                <span className="text-sm font-bold text-prussian">
                  {health.databaseLatencyMs} ms
                </span>
              )}
          </div>
          <p className="text-xs text-slate-400">
            Último chequeo:{' '}
            {health?.checkedAt ? formatTucumanDateTime(health.checkedAt) : '—'}
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Autenticación</span>
            <Activity className="w-4 h-4 text-prussian" />
          </div>
          <div>
            {health?.authOk ? (
              <StatusBadge variant="green">Sesión verificada</StatusBadge>
            ) : (
              <StatusBadge variant="amber">Sin verificar</StatusBadge>
            )}
          </div>
          <p className="text-xs text-slate-400">
            Almacenamiento fotos: Firestore Media (Spark)
          </p>
        </div>

        <div className="bg-card border border-border rounded-xl p-5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
            <span>Terminales Kiosco</span>
            <Wifi className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-bold text-prussian">
            {onlineTerminalsCount}{' '}
            <span className="text-sm font-normal text-slate-400">
              / {terminals.length} online
            </span>
          </p>
          <p className="text-xs text-slate-400">
            Online si hubo latido hace &lt; {ONLINE_THRESHOLD_MINUTES} min
          </p>
        </div>
      </section>

      {health?.errorMessage && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <strong>Detalle del error:</strong> {health.errorMessage}
        </div>
      )}

      {/* Global terminals table */}
      <section className="bg-card border border-border rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
        <div className="px-5 py-4 border-b border-border">
          <h2 className="text-base font-semibold text-prussian">
            Monitor global de terminales ({filteredTerminals.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Estado de conectividad reportado por cada sucursal en todas las
            empresas
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-canvas text-xs font-semibold text-slate-500 uppercase border-b border-border">
              <tr>
                <th className="px-5 py-3">Negocio</th>
                <th className="px-5 py-3">Sucursal</th>
                <th className="px-5 py-3">Cuenta Kiosco</th>
                <th className="px-5 py-3">Estado</th>
                <th className="px-5 py-3">Último latido</th>
                <th className="px-5 py-3">Horario ref.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredTerminals.map(({ company, branch }) => {
                const isOnline =
                  minutesSince(branch.lastSeen) < ONLINE_THRESHOLD_MINUTES;
                return (
                  <tr
                    key={`${company.id}-${branch.id}`}
                    className="hover:bg-slate-50/70"
                  >
                    <td className="px-5 py-3 font-medium text-prussian whitespace-nowrap">
                      {company.name}
                      {!company.active && (
                        <span className="ml-2 text-[11px] text-rose-600">
                          (Suspendida)
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                      {branch.name}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {branch.kioskEmail || 'Sin asignar'}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <StatusBadge variant={isOnline ? 'green' : 'red'}>
                        {isOnline ? (
                          <>
                            <Wifi className="w-3 h-3" /> Online
                          </>
                        ) : (
                          <>
                            <WifiOff className="w-3 h-3" /> Sin conexión
                          </>
                        )}
                      </StatusBadge>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {branch.lastSeen
                        ? formatTucumanDateTime(branch.lastSeen)
                        : 'Nunca conectada'}
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {branch.scheduleRef.openTime} –{' '}
                      {branch.scheduleRef.closeTime}
                    </td>
                  </tr>
                );
              })}

              {filteredTerminals.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-10 text-center text-xs text-slate-400"
                  >
                    No hay sucursales/terminales registradas con ese filtro.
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

export default ServerStatusPage;
