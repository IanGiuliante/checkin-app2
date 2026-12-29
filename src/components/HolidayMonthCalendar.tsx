import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Globe2,
  PlusCircle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  HOLIDAY_KINDS,
  HOLIDAY_KIND_LABELS,
} from '../domain/constants';
import type { Holiday, HolidayKind } from '../domain/models';
import { StatusBadge } from './StatusBadge';
import {
  formatDateKeyDisplay,
  getTucumanDateKey,
  nowTucumanISO,
} from '../utils/timezone';

const MONTHS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

const WEEKDAYS_HEADER = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const;

interface HolidayMonthCalendarProps {
  holidays: Holiday[];
  selectedDate?: string;
  onSelectDate?: (dateKey: string) => void;
  onDeleteHoliday?: (holiday: Holiday) => void;
  canDeleteHoliday?: (holiday: Holiday) => boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toDateKey(year: number, monthZeroIdx: number, day: number): string {
  const dt = new Date(year, monthZeroIdx, day);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

export function HolidayMonthCalendar({
  holidays,
  selectedDate = '',
  onSelectDate,
  onDeleteHoliday,
  canDeleteHoliday,
}: HolidayMonthCalendarProps) {
  const todayKey = useMemo(() => getTucumanDateKey(nowTucumanISO()), []);
  const [view, setView] = useState(() => {
    const [y, m] = todayKey.split('-').map(Number);
    return { year: y || 2026, month: (m || 1) - 1 };
  });
  const [focusedDateKey, setFocusedDateKey] = useState<string>(
    selectedDate || todayKey
  );

  const holidayByDate = useMemo(() => {
    const map = new Map<string, Holiday>();
    for (const h of holidays) {
      map.set(h.date, h);
    }
    return map;
  }, [holidays]);

  // Grilla completa de 35 o 42 días (Lunes a Domingo) estilo Google Calendar
  const calendarDays = useMemo(() => {
    const firstOfMonth = new Date(view.year, view.month, 1);
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    const startOffset = (firstOfMonth.getDay() + 6) % 7; // Lunes = 0
    const totalCells = startOffset + daysInMonth > 35 ? 42 : 35;

    const cells: Array<{
      dateKey: string;
      dayNumber: number;
      inCurrentMonth: boolean;
    }> = [];

    for (let i = 0; i < totalCells; i++) {
      const dayDelta = i - startOffset + 1;
      const dt = new Date(view.year, view.month, dayDelta);
      cells.push({
        dateKey: toDateKey(dt.getFullYear(), dt.getMonth(), dt.getDate()),
        dayNumber: dt.getDate(),
        inCurrentMonth: dt.getMonth() === view.month,
      });
    }
    return cells;
  }, [view.year, view.month]);

  const monthHolidaysCount = useMemo(() => {
    const prefix = `${view.year}-${pad2(view.month + 1)}-`;
    return holidays.filter((h) => h.date.startsWith(prefix)).length;
  }, [holidays, view.year, view.month]);

  const goPrevMonth = () => {
    setView((prev) =>
      prev.month === 0
        ? { year: prev.year - 1, month: 11 }
        : { year: prev.year, month: prev.month - 1 }
    );
  };

  const goNextMonth = () => {
    setView((prev) =>
      prev.month === 11
        ? { year: prev.year + 1, month: 0 }
        : { year: prev.year, month: prev.month + 1 }
    );
  };

  const goToday = () => {
    const [y, m] = todayKey.split('-').map(Number);
    setView({ year: y, month: m - 1 });
    setFocusedDateKey(todayKey);
    onSelectDate?.(todayKey);
  };

  const handleDayClick = (dateKey: string, inCurrentMonth: boolean) => {
    setFocusedDateKey(dateKey);
    onSelectDate?.(dateKey);
    if (!inCurrentMonth) {
      const [y, m] = dateKey.split('-').map(Number);
      setView({ year: y, month: m - 1 });
    }
  };

  const pillClassesByKind = (kind?: HolidayKind) => {
    if (kind === HOLIDAY_KINDS.LABORAL) {
      return 'border-l-emerald-400 bg-emerald-500/20 text-emerald-200';
    }
    if (kind === HOLIDAY_KINDS.NO_LABORABLE) {
      return 'border-l-amber-400 bg-amber-500/20 text-amber-200';
    }
    return 'border-l-purple-400 bg-purple-500/25 text-purple-200';
  };

  const badgeVariantByKind = (kind?: HolidayKind) => {
    if (kind === HOLIDAY_KINDS.LABORAL) return 'green' as const;
    if (kind === HOLIDAY_KINDS.NO_LABORABLE) return 'amber' as const;
    return 'purple' as const;
  };

  const activeDate = selectedDate || focusedDateKey;
  const activeHoliday = activeDate ? holidayByDate.get(activeDate) || null : null;
  const deletable =
    activeHoliday &&
    onDeleteHoliday &&
    (canDeleteHoliday ? canDeleteHoliday(activeHoliday) : activeHoliday.scope !== 'global');

  return (
    <div className="admin-glass-card overflow-hidden rounded-3xl">
      {/* Toolbar estilo Google Calendar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goToday}
            className="rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-bold text-slate-100 transition hover:bg-white/[0.12]"
          >
            Hoy
          </button>
          <div className="inline-flex items-center rounded-xl border border-white/10 bg-slate-950/40 p-0.5">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label="Mes anterior"
              className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={goNextMonth}
              aria-label="Mes siguiente"
              className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <h3 className="ml-1 text-base font-extrabold tracking-tight text-white sm:text-lg">
            {MONTHS_ES[view.month]} {view.year}
          </h3>
          <span className="hidden rounded-full border border-white/10 bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-slate-300 sm:inline-flex">
            {monthHolidaysCount} evento{monthHolidaysCount === 1 ? '' : 's'} este mes
          </span>
        </div>

        {/* Leyenda de colores */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-purple-400" />
            Feriado
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />
            No laborable
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" />
            Laboral
          </span>
        </div>
      </div>

      {/* Cabecera de días Lunes a Domingo */}
      <div className="grid grid-cols-7 border-b border-white/10 bg-slate-950/40 text-center text-[11px] font-bold uppercase tracking-wider text-slate-400">
        {WEEKDAYS_HEADER.map((day, i) => (
          <div
            key={day}
            className={`py-2.5 ${i === 6 ? 'text-purple-300/90' : ''}`}
          >
            {day}
          </div>
        ))}
      </div>

      {/* Grilla mensual interactiva estilo Google Calendar */}
      <div className="grid grid-cols-7 divide-x divide-y divide-white/10">
        {calendarDays.map((cell) => {
          const holiday = holidayByDate.get(cell.dateKey);
          const isToday = cell.dateKey === todayKey;
          const isSelected = cell.dateKey === activeDate;

          return (
            <button
              key={cell.dateKey}
              type="button"
              onClick={() => handleDayClick(cell.dateKey, cell.inCurrentMonth)}
              className={`group relative flex min-h-[76px] flex-col items-stretch p-1.5 text-left transition sm:min-h-[96px] sm:p-2 ${
                !cell.inCurrentMonth
                  ? 'bg-slate-950/35 opacity-55 hover:opacity-85'
                  : 'hover:bg-white/[0.05]'
              } ${
                isSelected
                  ? 'bg-sky-500/10 ring-2 ring-inset ring-sky-400/75'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                    isToday
                      ? 'bg-sky-500 text-slate-950 shadow-sm'
                      : cell.inCurrentMonth
                        ? 'text-slate-200'
                        : 'text-slate-500'
                  }`}
                >
                  {cell.dayNumber}
                </span>

                {holiday && (
                  <span
                    title={
                      holiday.scope === 'global'
                        ? 'Calendario General (SuperAdmin)'
                        : 'Fecha especial de la empresa'
                    }
                    className="hidden text-slate-400 sm:inline-flex"
                  >
                    {holiday.scope === 'global' ? (
                      <Globe2 className="h-3 w-3 text-purple-300/80" />
                    ) : (
                      <Sparkles className="h-3 w-3 text-sky-300" />
                    )}
                  </span>
                )}
              </div>

              {holiday && (
                <div
                  className={`mt-1.5 rounded-md border-l-[3px] px-1.5 py-1 text-[10px] font-bold leading-tight sm:text-[11px] ${pillClassesByKind(
                    holiday.kind
                  )}`}
                >
                  <p className="line-clamp-2">{holiday.name}</p>
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Barra de detalle del día seleccionado (ver / eliminar o agregar rápido) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-slate-950/45 px-4 py-3 text-xs sm:px-5">
        {activeHoliday ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-sky-300">
                {formatDateKeyDisplay(activeHoliday.date)}
              </span>
              <span className="font-bold text-white">{activeHoliday.name}</span>
              <StatusBadge dark variant={badgeVariantByKind(activeHoliday.kind)}>
                {HOLIDAY_KIND_LABELS[activeHoliday.kind || HOLIDAY_KINDS.FERIADO]}
              </StatusBadge>
              <StatusBadge
                dark
                variant={activeHoliday.scope === 'global' ? 'slate' : 'blue'}
              >
                {activeHoliday.scope === 'global'
                  ? 'Calendario General'
                  : 'Fecha Especial'}
              </StatusBadge>
            </div>

            {deletable ? (
              <button
                type="button"
                onClick={() => onDeleteHoliday?.(activeHoliday)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Eliminar fecha
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">
                Administrado desde SuperAdmin (podés sobreescribirlo agregando una fecha especial arriba)
              </span>
            )}
          </>
        ) : (
          <div className="flex items-center gap-2 text-slate-400">
            <PlusCircle className="h-4 w-4 text-sky-400" />
            <span>
              Día seleccionado:{' '}
              <strong className="font-mono text-slate-200">
                {activeDate ? formatDateKeyDisplay(activeDate) : '-'}
              </strong>{' '}
              — Sin feriado asignado. Completá la descripción arriba para agregarlo como fecha especial.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
