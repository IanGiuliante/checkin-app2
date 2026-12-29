import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Info } from 'lucide-react';
import { companyRepo } from '../../services';
import {
  PLAN_TEMPLATES,
  inferPlanTemplateName,
  type PlanTemplate,
} from '../../domain/constants';
import type { Company } from '../../domain/models';
import Modal from '../../shared/components/Modal';
import Button from '../../shared/components/Button';
import { StatusBadge } from '../../shared/components/StatusBadge';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import { useToast } from '../../shared/components/ToastProvider';

function PlansPage() {
  const { showToast } = useToast();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);

  const [applyingPlan, setApplyingPlan] = useState<PlanTemplate | null>(null);
  const [targetCompanyId, setTargetCompanyId] = useState('');
  const [saving, setSaving] = useState(false);

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    try {
      const list = await companyRepo.getAll();
      setCompanies(list);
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
    void loadCompanies();
  }, [loadCompanies]);

  const handleApplyTemplate = async (e: FormEvent) => {
    e.preventDefault();
    if (!applyingPlan || !targetCompanyId) return;
    setSaving(true);
    try {
      await companyRepo.update(targetCompanyId, {
        plan: {
          maxBranches: applyingPlan.maxBranches,
          maxEmployees: applyingPlan.maxEmployees,
        },
      });
      showToast(
        `Cupos del plan ${applyingPlan.name} aplicados correctamente`,
        'success'
      );
      setApplyingPlan(null);
      setTargetCompanyId('');
      await loadCompanies();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'No se pudo actualizar el plan',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const customCount = companies.filter(
    (c) => inferPlanTemplateName(c.plan) === 'Personalizado'
  ).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-prussian">Planes y Tarifas</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Plantillas predefinidas de cupos que se aplican sobre{' '}
            <code className="text-prussian font-semibold">
              Company.plan (maxBranches, maxEmployees)
            </code>
            .
          </p>
        </div>
        {customCount > 0 && (
          <StatusBadge variant="amber">
            {customCount} negocio(s) con cupo personalizado
          </StatusBadge>
        )}
      </div>

      <div className="rounded-xl border border-border bg-accent-soft/60 p-4 flex items-start gap-3 text-xs text-prussian">
        <Info className="w-4 h-4 shrink-0 mt-0.5" />
        <p>
          Las plantillas se administran desde el código de dominio (sin colección
          extra en Firestore) y podés aplicar cualquiera de ellas a un negocio o
          ajustar cupos a medida desde <strong>Negocios y Clientes</strong>.
        </p>
      </div>

      {loading ? (
        <LoadingSpinner label="Calculando distribución de planes..." />
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {PLAN_TEMPLATES.map((tpl) => {
            const matchingCount = companies.filter(
              (c) =>
                c.plan.maxBranches === tpl.maxBranches &&
                c.plan.maxEmployees === tpl.maxEmployees
            ).length;

            return (
              <div
                key={tpl.id}
                className="flex flex-col justify-between rounded-2xl border border-border bg-card p-6 shadow-[0_1px_2px_rgba(14,22,41,0.04)]"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-prussian">
                      {tpl.name}
                    </h2>
                    <StatusBadge variant="blue">
                      {matchingCount}{' '}
                      {matchingCount === 1 ? 'negocio' : 'negocios'}
                    </StatusBadge>
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    {tpl.description}
                  </p>

                  <div className="mt-4 pb-4 border-b border-border">
                    <p className="text-2xl font-bold text-prussian">
                      {tpl.monthlyPriceLabel}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Referencia comercial · {tpl.trialDays} días de prueba
                    </p>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-xl bg-canvas border border-border p-2.5">
                      <p className="text-lg font-bold text-prussian">
                        {tpl.maxBranches}
                      </p>
                      <p className="text-[11px] text-slate-500">Sucursales</p>
                    </div>
                    <div className="rounded-xl bg-canvas border border-border p-2.5">
                      <p className="text-lg font-bold text-prussian">
                        {tpl.maxEmployees}
                      </p>
                      <p className="text-[11px] text-slate-500">Operarios</p>
                    </div>
                  </div>

                  <ul className="mt-4 flex flex-col gap-2 text-xs text-slate-600">
                    {tpl.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Button
                  type="button"
                  onClick={() => {
                    setApplyingPlan(tpl);
                    setTargetCompanyId(companies[0]?.id || '');
                  }}
                  disabled={companies.length === 0}
                  className="mt-6 w-full bg-accent hover:bg-accent-hover text-white"
                >
                  Aplicar a un negocio
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={Boolean(applyingPlan)}
        onClose={() => setApplyingPlan(null)}
        title={`Aplicar plantilla ${applyingPlan?.name || ''}`}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleApplyTemplate} className="space-y-4">
          <p className="text-xs text-slate-600">
            Se actualizarán los límites del negocio seleccionado a{' '}
            <strong>{applyingPlan?.maxBranches} sucursales</strong> y{' '}
            <strong>{applyingPlan?.maxEmployees} operarios</strong>.
          </p>

          <div>
            <label className="mb-1 block text-xs font-semibold text-prussian">
              Seleccioná el negocio
            </label>
            <select
              required
              value={targetCompanyId}
              onChange={(e) => setTargetCompanyId(e.target.value)}
              className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-prussian"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (actual: {c.plan.maxBranches} suc. /{' '}
                  {c.plan.maxEmployees} op.)
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              onClick={() => setApplyingPlan(null)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={saving}
              className="bg-accent hover:bg-accent-hover text-white"
            >
              {saving ? 'Aplicando...' : 'Confirmar cambio de cupos'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default PlansPage;
