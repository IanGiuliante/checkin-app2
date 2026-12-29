import { useState, type FormEvent } from 'react';
import { LogOut, RotateCcw, Save, ShieldCheck, Sliders } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { BACKEND_PROVIDER, companyRepo } from '../../services';
import {
  DEFAULT_FACE_MATCH_THRESHOLD,
  DEFAULT_ORPHAN_SHIFT_HOURS,
  DEFAULT_TIMEZONE,
} from '../../domain/constants';
import {
  loadSuperAdminDefaults,
  saveSuperAdminDefaults,
} from '../../utils/superAdminDefaults';
import Button from '../../shared/components/Button';
import { StatusBadge } from '../../shared/components/StatusBadge';
import { useToast } from '../../shared/components/ToastProvider';

function SettingsPage() {
  const { user, logout } = useAuth();
  const { showToast } = useToast();

  const [defaults, setDefaults] = useState(() => loadSuperAdminDefaults());
  const [applyingAll, setApplyingAll] = useState(false);

  const handleSaveDefaults = (e: FormEvent) => {
    e.preventDefault();
    saveSuperAdminDefaults({
      timezone: defaults.timezone.trim() || DEFAULT_TIMEZONE,
      faceMatchThreshold: Number(defaults.faceMatchThreshold),
      orphanShiftHours: Number(defaults.orphanShiftHours),
    });
    showToast(
      'Valores por defecto guardados para nuevos negocios e invitaciones',
      'success'
    );
  };

  const handleResetDefaults = () => {
    const fresh = {
      timezone: DEFAULT_TIMEZONE,
      faceMatchThreshold: DEFAULT_FACE_MATCH_THRESHOLD,
      orphanShiftHours: DEFAULT_ORPHAN_SHIFT_HOURS,
    };
    setDefaults(fresh);
    saveSuperAdminDefaults(fresh);
    showToast('Valores restaurados a la configuración recomendada', 'info');
  };

  const handleApplyToExistingCompanies = async () => {
    setApplyingAll(true);
    try {
      const companies = await companyRepo.getAll();
      await Promise.all(
        companies.map((c) =>
          companyRepo.update(c.id, {
            faceMatchThreshold: Number(defaults.faceMatchThreshold),
            orphanShiftHours: Number(defaults.orphanShiftHours),
          })
        )
      );
      showToast(
        `Parámetros aplicados a ${companies.length} negocio(s) existentes`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Error aplicando parámetros a empresas existentes',
        'error'
      );
    } finally {
      setApplyingAll(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-bold text-prussian">Configuración</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Perfil de consola SuperAdmin y parámetros globales por defecto de la
          plataforma.
        </p>
      </div>

      {/* Perfil */}
      <section className="bg-card border border-border rounded-xl p-6 shadow-[0_1px_2px_rgba(14,22,41,0.04)] flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-prussian text-white flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-prussian">
                {user?.displayName || 'Super Administrador'}
              </h2>
              <p className="text-xs text-slate-500">{user?.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <StatusBadge variant="blue">
              Provider: {BACKEND_PROVIDER}
            </StatusBadge>
            <Button
              type="button"
              variant="outline"
              onClick={() => void logout()}
              className="text-rose-700 border-rose-200 hover:bg-rose-50"
            >
              <LogOut className="w-4 h-4" />
              Cerrar sesión
            </Button>
          </div>
        </div>
      </section>

      {/* Parámetros globales */}
      <section className="bg-card border border-border rounded-xl p-6 shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
        <div className="flex items-center gap-2 mb-4">
          <Sliders className="w-4 h-4 text-prussian" />
          <h2 className="text-base font-bold text-prussian">
            Parámetros por defecto para nuevos negocios
          </h2>
        </div>

        <form onSubmit={handleSaveDefaults} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Umbral facial (distancia)
              </label>
              <input
                type="number"
                step="0.01"
                min={0.3}
                max={0.85}
                required
                value={defaults.faceMatchThreshold}
                onChange={(e) =>
                  setDefaults({
                    ...defaults,
                    faceMatchThreshold: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Recomendado: 0.55 (menor = más estricto).
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Turno huérfano (horas)
              </label>
              <input
                type="number"
                min={4}
                max={24}
                required
                value={defaults.orphanShiftHours}
                onChange={(e) =>
                  setDefaults({
                    ...defaults,
                    orphanShiftHours: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Recomendado: 16 hs (+ corte 03:00 AM).
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-prussian">
                Zona horaria operativa
              </label>
              <input
                type="text"
                readOnly
                value={defaults.timezone}
                className="w-full rounded-lg border border-border bg-canvas px-3 py-2 text-sm text-slate-600"
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Fija para cierres nocturnos UTC-3.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleResetDefaults}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar recomendados
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={applyingAll}
                onClick={() => void handleApplyToExistingCompanies()}
              >
                {applyingAll
                  ? 'Aplicando...'
                  : 'Aplicar a empresas existentes'}
              </Button>
            </div>
            <Button
              type="submit"
              className="bg-accent hover:bg-accent-hover text-white"
            >
              <Save className="w-4 h-4" />
              Guardar valores
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default SettingsPage;
