import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import { CalendarDays, Plus, Trash2 } from 'lucide-react';
import { holidayRepo } from '../../services';
import { useToast } from '../../shared/components/ToastProvider';
import { LoadingSpinner } from '../../shared/components/LoadingSpinner';
import Button from '../../shared/components/Button';
import { createHolidayDTO, type Holiday } from '../../domain/models';
import { validateHoliday } from '../../domain/validators';
import { formatDateKeyDisplay } from '../../utils/timezone';
import type { AdminOutletContext } from '../layouts/AdminLayout';

function HolidaysPage() {
  const { company } = useOutletContext<AdminOutletContext>();
  const { showToast } = useToast();

  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  const loadHolidays = useCallback(async () => {
    if (!company?.id) return;
    setLoading(true);
    try {
      const list = await holidayRepo.listByCompany(company.id);
      setHolidays(list);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error al cargar feriados',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [company?.id, showToast]);

  useEffect(() => {
    void loadHolidays();
  }, [loadHolidays]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const dto = createHolidayDTO({
      companyId: company.id,
      date,
      name,
    });
    const errors = validateHoliday(dto);
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }

    setSaving(true);
    try {
      await holidayRepo.upsert(company.id, dto);
      showToast('Feriado guardado correctamente', 'success');
      setDate('');
      setName('');
      await loadHolidays();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando feriado',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (h: Holiday) => {
    try {
      await holidayRepo.remove(company.id, h.id);
      showToast(`Feriado "${h.name}" eliminado`, 'success');
      await loadHolidays();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error eliminando feriado',
        'error'
      );
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-prussian">
          Calendario de Feriados
        </h2>
        <p className="text-xs text-slate-500">
          Las horas trabajadas en feriados (según el día operativo de la Entrada,
          corte 03:00 AM) van a la bolsa de Domingos/Feriados, aplican el mismo
          redondeo de extras del empleado y no computan para el tope semanal L–S.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(14,22,41,0.04)]"
      >
        <div>
          <label className="mb-1 block text-xs font-semibold text-prussian">
            Fecha (AAAA-MM-DD)
          </label>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-border px-3 py-2 text-sm text-prussian"
          />
        </div>
        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-xs font-semibold text-prussian">
            Nombre del feriado
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. Día de la Independencia"
            className="w-full rounded-lg border border-border px-3 py-2 text-sm text-prussian"
          />
        </div>
        <Button
          type="submit"
          disabled={saving}
          className="bg-accent hover:bg-accent-hover text-white text-xs"
        >
          <Plus className="h-4 w-4" />
          Agregar feriado
        </Button>
      </form>

      {loading ? (
        <LoadingSpinner label="Cargando feriados..." />
      ) : holidays.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-white p-10 text-center text-sm text-slate-500">
          <CalendarDays className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          No hay feriados cargados.
        </div>
      ) : (
        <div className="divide-y divide-border rounded-xl border border-border bg-card shadow-[0_1px_2px_rgba(14,22,41,0.04)]">
          {holidays.map((h) => (
            <div
              key={h.id}
              className="flex items-center justify-between px-4 py-3 text-sm"
            >
              <div>
                <p className="font-semibold text-prussian">{h.name}</p>
                <p className="text-xs text-slate-500">
                  {formatDateKeyDisplay(h.date)} ({h.date})
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(h)}
                className="rounded-lg p-2 text-rose-600 hover:bg-rose-50 cursor-pointer"
                title="Eliminar feriado"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default HolidaysPage;
