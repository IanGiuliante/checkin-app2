import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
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

const WEEKDAYS_SHORT = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sá', 'Do'] as const;

interface QuickDatePickerProps {
  value: string; // YYYY-MM-DD o ''
  onChange: (dateKey: string) => void;
  placeholder?: string;
  required?: boolean;
  dark?: boolean;
  className?: string;
  ariaLabel?: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseYearMonth(dateKey: string, fallbackKey: string): { year: number; month: number } {
  const src = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? dateKey : fallbackKey;
  const [y, m] = src.split('-').map(Number);
  return {
    year: y || new Date().getFullYear(),
    month: (m || 1) - 1,
  };
}

export function QuickDatePicker({
  value,
  onChange,
  placeholder = 'dd/mm/aaaa',
  required = false,
  dark = true,
  className = '',
  ariaLabel = 'Seleccionar fecha',
}: QuickDatePickerProps) {
  const todayKey = useMemo(() => getTucumanDateKey(nowTucumanISO()), []);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => parseYearMonth(value, todayKey));
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setView(parseYearMonth(value, todayKey));
    }
  }, [open, value, todayKey]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstDayOfMonth = new Date(view.year, view.month, 1);
    const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
    // Lunes = 0 .. Domingo = 6
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7;

    const cells: Array<{ day: number | null; dateKey: string | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ day: null, dateKey: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        dateKey: `${view.year}-${pad2(view.month + 1)}-${pad2(d)}`,
      });
    }
    return cells;
  }, [view.year, view.month]);

  const prevMonth = () => {
    setView((prev) =>
      prev.month === 0
        ? { year: prev.year - 1, month: 11 }
        : { year: prev.year, month: prev.month - 1 }
    );
  };

  const nextMonth = () => {
    setView((prev) =>
      prev.month === 11
        ? { year: prev.year + 1, month: 0 }
        : { year: prev.year, month: prev.month + 1 }
    );
  };

  const selectDate = (dateKey: string) => {
    onChange(dateKey);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {/* Input nativo oculto para mantener validación HTML5 `required` en formularios */}
      {required && (
        <input
          type="text"
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        />
      )}

      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex w-full min-w-[168px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition focus:outline-none ${
          dark
            ? `border-slate-700 bg-slate-950 text-white hover:border-sky-400/70 ${
                open ? 'border-sky-400 ring-2 ring-sky-400/20' : ''
              }`
            : `border-slate-300 bg-white text-slate-900 hover:border-blue-500 ${
                open ? 'border-blue-600 ring-2 ring-blue-100' : ''
              }`
        }`}
      >
        <span className={`font-mono text-xs sm:text-sm ${value ? '' : 'opacity-50'}`}>
          {value ? formatDateKeyDisplay(value) : placeholder}
        </span>
        <CalendarDays
          className={`h-4 w-4 shrink-0 ${dark ? 'text-sky-400' : 'text-blue-600'}`}
        />
      </button>

      {open && (
        <div
          className={`quick-date-popover kiosk-popover-in absolute left-0 top-full z-50 mt-2 w-72 rounded-2xl border-2 p-3 shadow-2xl ${
            dark
              ? 'border-sky-400/35 bg-[#0b1220] text-slate-100'
              : 'border-slate-300 bg-white text-slate-900'
          }`}
        >
          {/* Navegación mes / año */}
          <div className="mb-2.5 flex items-center justify-between">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Mes anterior"
              className={`rounded-xl p-1.5 transition ${
                dark
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <span className="text-xs font-extrabold uppercase tracking-wider">
              {MONTHS_ES[view.month]} {view.year}
            </span>

            <button
              type="button"
              onClick={nextMonth}
              aria-label="Mes siguiente"
              className={`rounded-xl p-1.5 transition ${
                dark
                  ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Cabecera días L–D */}
          <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-slate-400">
            {WEEKDAYS_SHORT.map((d) => (
              <span key={d} className="py-1">
                {d}
              </span>
            ))}
          </div>

          {/* Grilla de días */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {calendarCells.map((cell, idx) => {
              if (!cell.day || !cell.dateKey) {
                return <span key={`empty-${idx}`} />;
              }
              const isSelected = cell.dateKey === value;
              const isToday = cell.dateKey === todayKey;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => selectDate(cell.dateKey!)}
                  className={`flex h-8 w-full items-center justify-center rounded-xl font-semibold transition ${
                    isSelected
                      ? dark
                        ? 'bg-sky-500 font-extrabold text-slate-950 shadow-sm'
                        : 'bg-blue-600 font-extrabold text-white shadow-sm'
                      : isToday
                        ? dark
                          ? 'border border-sky-400/60 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                          : 'border border-blue-400 bg-blue-50 text-blue-700 hover:bg-blue-100'
                        : dark
                          ? 'text-slate-200 hover:bg-slate-800'
                          : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Atajo Hoy */}
          <div
            className={`mt-2.5 flex items-center justify-between border-t pt-2 text-[11px] ${
              dark ? 'border-slate-800' : 'border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => selectDate(todayKey)}
              className={`rounded-lg px-2.5 py-1 font-bold transition ${
                dark
                  ? 'text-sky-400 hover:bg-sky-500/15'
                  : 'text-blue-600 hover:bg-blue-50'
              }`}
            >
              Hoy ({formatDateKeyDisplay(todayKey)})
            </button>
            {value && !required && (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setOpen(false);
                }}
                className="rounded-lg px-2 py-1 font-medium text-slate-400 hover:text-rose-400"
              >
                Limpiar
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
