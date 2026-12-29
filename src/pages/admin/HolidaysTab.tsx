import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { holidayRepo } from '../../services';
import { useToast } from '../../components/ToastProvider';
import { LoadingSpinner } from '../../components/LoadingSpinner';
import { QuickDatePicker } from '../../components/QuickDatePicker';
import { HolidayMonthCalendar } from '../../components/HolidayMonthCalendar';
import { HOLIDAY_KINDS } from '../../domain/constants';
import {
  createHolidayDTO,
  type Company,
  type Holiday,
  type HolidayKind,
} from '../../domain/models';
import { validateHoliday } from '../../domain/validators';

export function HolidaysTab({ company }: { company: Company }) {
  const { showToast } = useToast();

  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<HolidayKind>(HOLIDAY_KINDS.FERIADO);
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

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const dto = createHolidayDTO({
      companyId: company.id,
      date,
      name,
      kind,
      scope: 'company',
    });
    const errors = validateHoliday(dto);
    if (errors.length > 0) {
      showToast(errors[0], 'error');
      return;
    }

    setSaving(true);
    try {
      await holidayRepo.upsert(company.id, dto);
      showToast('Fecha especial guardada correctamente', 'success');
      setDate('');
      setName('');
      setKind(HOLIDAY_KINDS.FERIADO);
      await loadHolidays();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error guardando fecha especial',
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (h: Holiday) => {
    try {
      await holidayRepo.remove(company.id, h.id);
      showToast(`Fecha especial "${h.name}" eliminada`, 'success');
      await loadHolidays();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Error eliminando fecha especial',
        'error'
      );
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-white">
          Calendario de Feriados y Fechas Especiales
        </h2>
        <p className="text-xs text-slate-400">
          Los feriados y días laborales generales se cargan desde SuperAdmin. Tocá cualquier día del calendario para consultar detalles o agregar una fecha especial propia de tu empresa.
        </p>
      </div>

      {/* Barra rápida para agregar fechas especiales */}
      <form
        onSubmit={handleAdd}
        className="admin-glass-card relative z-20 flex flex-wrap items-end gap-3 rounded-2xl p-4"
      >
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">
            Fecha especial
          </label>
          <QuickDatePicker
            value={date}
            onChange={setDate}
            required
            dark
            ariaLabel="Elegir fecha especial"
          />
        </div>

        <div className="min-w-[220px] flex-1">
          <label className="mb-1 block text-xs font-semibold text-slate-300">
            Descripción de la fecha especial
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. Día del Empleado de Comercio / Feriado provincial"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-300">
            Tipo
          </label>
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as HolidayKind)}
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
          >
            <option value={HOLIDAY_KINDS.FERIADO}>Feriado especial</option>
            <option value={HOLIDAY_KINDS.NO_LABORABLE}>Día no laborable</option>
            <option value={HOLIDAY_KINDS.LABORAL}>Día laboral (excepción)</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Agregar fecha especial
        </button>
      </form>

      {/* Calendario visual estilo Google Calendar */}
      {loading ? (
        <LoadingSpinner dark label="Cargando calendario de feriados..." />
      ) : (
        <HolidayMonthCalendar
          holidays={holidays}
          selectedDate={date}
          onSelectDate={setDate}
          onDeleteHoliday={(h) => void handleDelete(h)}
        />
      )}
    </div>
  );
}
