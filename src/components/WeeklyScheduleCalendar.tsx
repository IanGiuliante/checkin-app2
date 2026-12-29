import { useEffect, useState } from 'react';
import { Clock, Copy, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  WEEKDAY_KEYS,
  WEEKDAY_LABELS,
  type WeekdayKey,
} from '../domain/constants';
import type { ScheduleRef, ScheduleSlot, WeeklySchedule } from '../domain/models';
import { parseHHMMToMinutes } from '../utils/timezone';

const SHORT_DAY_LABELS: Record<WeekdayKey, string> = {
  mon: 'LUN',
  tue: 'MAR',
  wed: 'MIÉ',
  thu: 'JUE',
  fri: 'VIE',
  sat: 'SÁB',
  sun: 'DOM',
};

const TIMELINE_START_HOUR = 6; // 06:00
const TIMELINE_END_HOUR = 24; // 24:00
const TIMELINE_TOTAL_MINS = (TIMELINE_END_HOUR - TIMELINE_START_HOUR) * 60;
const HOUR_MARKS = [6, 9, 12, 15, 18, 21] as const;

interface WeeklyScheduleCalendarProps {
  value: WeeklySchedule;
  onChange: (next: WeeklySchedule) => void;
  defaultBranchSchedule?: ScheduleRef;
}

function cloneSchedule(s: WeeklySchedule): WeeklySchedule {
  return {
    mon: s.mon.map((x) => ({ ...x })),
    tue: s.tue.map((x) => ({ ...x })),
    wed: s.wed.map((x) => ({ ...x })),
    thu: s.thu.map((x) => ({ ...x })),
    fri: s.fri.map((x) => ({ ...x })),
    sat: s.sat.map((x) => ({ ...x })),
    sun: s.sun.map((x) => ({ ...x })),
  };
}

function slotToPosition(slot: ScheduleSlot): { topPct: number; heightPct: number } {
  const startMin = parseHHMMToMinutes(slot.start);
  let endMin = parseHHMMToMinutes(slot.end);
  if (endMin <= startMin) {
    // Turno que cruza medianoche: mostrar hasta el cierre visual de la columna
    endMin = TIMELINE_END_HOUR * 60;
  }
  const clampedStart = Math.max(
    TIMELINE_START_HOUR * 60,
    Math.min(TIMELINE_END_HOUR * 60 - 30, startMin)
  );
  const clampedEnd = Math.max(
    clampedStart + 45,
    Math.min(TIMELINE_END_HOUR * 60, endMin)
  );
  const topPct =
    ((clampedStart - TIMELINE_START_HOUR * 60) / TIMELINE_TOTAL_MINS) * 100;
  const heightPct = ((clampedEnd - clampedStart) / TIMELINE_TOTAL_MINS) * 100;
  return { topPct, heightPct };
}

export function WeeklyScheduleCalendar({
  value,
  onChange,
  defaultBranchSchedule,
}: WeeklyScheduleCalendarProps) {
  // Horario establecido por defecto que se asigna automáticamente al tocar un día
  const [presetSlots, setPresetSlots] = useState<ScheduleSlot[]>(() => [
    {
      start: defaultBranchSchedule?.openTime || '08:00',
      end: defaultBranchSchedule?.closeTime || '19:00',
    },
  ]);

  const [selectedDay, setSelectedDay] = useState<WeekdayKey>('mon');

  // Sincronizar preset inicial si cambia la sucursal seleccionada y aún no se personalizó a 2 franjas
  useEffect(() => {
    if (!defaultBranchSchedule) return;
    setPresetSlots((prev) =>
      prev.length === 1
        ? [
            {
              start: defaultBranchSchedule.openTime || '08:00',
              end: defaultBranchSchedule.closeTime || '19:00',
            },
          ]
        : prev
    );
  }, [defaultBranchSchedule?.openTime, defaultBranchSchedule?.closeTime]);

  const assignPresetToDay = (day: WeekdayKey) => {
    const next = cloneSchedule(value);
    next[day] = presetSlots.map((s) => ({ ...s }));
    onChange(next);
    setSelectedDay(day);
  };

  const clearDay = (day: WeekdayKey) => {
    const next = cloneSchedule(value);
    next[day] = [];
    onChange(next);
  };

  const handleDayColumnClick = (day: WeekdayKey) => {
    if (value[day].length === 0) {
      assignPresetToDay(day);
    } else {
      setSelectedDay(day);
    }
  };

  const applyPresetToDays = (days: readonly WeekdayKey[]) => {
    const next = cloneSchedule(value);
    for (const d of WEEKDAY_KEYS) {
      next[d] = days.includes(d) ? presetSlots.map((s) => ({ ...s })) : [];
    }
    onChange(next);
  };

  const handleUpdateSelectedSlot = (
    idx: number,
    field: 'start' | 'end',
    val: string
  ) => {
    const next = cloneSchedule(value);
    next[selectedDay] = next[selectedDay].map((s, i) =>
      i === idx ? { ...s, [field]: val } : s
    );
    onChange(next);
  };

  const handleAddSlotToSelected = () => {
    if (value[selectedDay].length >= 2) return;
    const next = cloneSchedule(value);
    const nextSlot =
      next[selectedDay].length === 0
        ? { ...presetSlots[0] }
        : { start: '16:30', end: '20:30' };
    next[selectedDay] = [...next[selectedDay], nextSlot];
    onChange(next);
  };

  const handleRemoveSlotFromSelected = (idx: number) => {
    const next = cloneSchedule(value);
    next[selectedDay] = next[selectedDay].filter((_, i) => i !== idx);
    onChange(next);
  };

  const handleCopySelectedToWeekdays = () => {
    const next = cloneSchedule(value);
    const source = next[selectedDay].map((s) => ({ ...s }));
    for (const d of ['mon', 'tue', 'wed', 'thu', 'fri'] as const) {
      next[d] = source.map((s) => ({ ...s }));
    }
    onChange(next);
  };

  const selectedSlots = value[selectedDay];

  return (
    <div className="space-y-3">
      {/* Barra de horario establecido por defecto + atajos rápidos */}
      <div className="space-y-2.5 rounded-xl border border-sky-500/25 bg-sky-500/10 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            Horario preestablecido (se asigna al tocar cualquier día):
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setPresetSlots([
                  {
                    start: defaultBranchSchedule?.openTime || '08:00',
                    end: defaultBranchSchedule?.closeTime || '19:00',
                  },
                ])
              }
              className="rounded-lg border border-white/15 bg-slate-900/70 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
            >
              Corrido
            </button>
            <button
              type="button"
              onClick={() =>
                setPresetSlots([
                  { start: '08:30', end: '12:30' },
                  { start: '16:30', end: '20:30' },
                ])
              }
              className="rounded-lg border border-white/15 bg-slate-900/70 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
            >
              Cortado
            </button>
            <button
              type="button"
              onClick={() => setPresetSlots([{ start: '08:00', end: '13:00' }])}
              className="rounded-lg border border-white/15 bg-slate-900/70 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
            >
              Medio día
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {presetSlots.map((slot, idx) => (
              <div
                key={idx}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1"
              >
                <input
                  type="time"
                  value={slot.start}
                  onChange={(e) =>
                    setPresetSlots((prev) =>
                      prev.map((s, i) =>
                        i === idx ? { ...s, start: e.target.value } : s
                      )
                    )
                  }
                  className="bg-transparent font-mono text-xs text-white focus:outline-none"
                />
                <span className="text-[11px] text-slate-500">a</span>
                <input
                  type="time"
                  value={slot.end}
                  onChange={(e) =>
                    setPresetSlots((prev) =>
                      prev.map((s, i) =>
                        i === idx ? { ...s, end: e.target.value } : s
                      )
                    )
                  }
                  className="bg-transparent font-mono text-xs text-white focus:outline-none"
                />
                {presetSlots.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPresetSlots((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="ml-0.5 text-slate-400 hover:text-rose-400"
                    title="Quitar franja del preestablecido"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {presetSlots.length < 2 && (
              <button
                type="button"
                onClick={() =>
                  setPresetSlots((prev) => [
                    ...prev,
                    { start: '16:30', end: '20:30' },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/35 bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25"
              >
                <Plus className="h-3 w-3" />
                2da franja
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                applyPresetToDays(['mon', 'tue', 'wed', 'thu', 'fri'])
              }
              className="rounded-lg border border-sky-500/35 bg-sky-500/20 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30"
            >
              Aplicar Lun–Vie
            </button>
            <button
              type="button"
              onClick={() =>
                applyPresetToDays(['mon', 'tue', 'wed', 'thu', 'fri', 'sat'])
              }
              className="rounded-lg border border-sky-500/35 bg-sky-500/20 px-2.5 py-1 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30"
            >
              Aplicar Lun–Sáb
            </button>
            <button
              type="button"
              onClick={() => applyPresetToDays([])}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:bg-slate-800"
            >
              Limpiar
            </button>
          </div>
        </div>
      </div>

      {/* Calendario semanal estilo Google Calendar */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-950/70">
        <div className="min-w-[560px]">
          {/* Encabezado de los 7 días */}
          <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] border-b border-slate-800 bg-slate-900/80">
            <div className="flex items-center justify-center text-[10px] font-bold text-slate-500">
              <Clock className="h-3.5 w-3.5" />
            </div>
            {WEEKDAY_KEYS.map((day) => {
              const slots = value[day];
              const isAssigned = slots.length > 0;
              const isSelected = selectedDay === day;
              return (
                <div
                  key={day}
                  className={`relative border-l border-slate-800 p-2 text-center transition ${
                    isSelected ? 'bg-sky-500/15' : ''
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleDayColumnClick(day)}
                    className="flex w-full flex-col items-center gap-1 focus:outline-none"
                  >
                    <span
                      className={`text-[11px] font-extrabold tracking-wider ${
                        isSelected
                          ? 'text-sky-300'
                          : isAssigned
                            ? 'text-white'
                            : 'text-slate-400'
                      }`}
                    >
                      {SHORT_DAY_LABELS[day]}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        isAssigned
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/40'
                          : 'bg-slate-800 text-slate-500'
                      }`}
                    >
                      {isAssigned ? `${slots.length} turno${slots.length > 1 ? 's' : ''}` : 'Franco'}
                    </span>
                  </button>

                  {isAssigned && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        clearDay(day);
                      }}
                      title={`Marcar ${WEEKDAY_LABELS[day]} como Franco`}
                      className="absolute right-1 top-1 rounded-md p-0.5 text-slate-500 transition hover:bg-rose-500/20 hover:text-rose-300"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Cuerpo horario estilo Google Calendar (06:00 a 24:00) */}
          <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))]">
            {/* Eje vertical de horas */}
            <div className="relative h-[216px] select-none bg-slate-950/60">
              {HOUR_MARKS.map((h) => {
                const topPct =
                  (((h - TIMELINE_START_HOUR) * 60) / TIMELINE_TOTAL_MINS) * 100;
                return (
                  <span
                    key={h}
                    style={{ top: `${topPct}%` }}
                    className="absolute right-1.5 -translate-y-1/2 font-mono text-[10px] text-slate-500"
                  >
                    {String(h).padStart(2, '0')}h
                  </span>
                );
              })}
            </div>

            {/* 7 columnas clickeables */}
            {WEEKDAY_KEYS.map((day) => {
              const slots = value[day];
              const isSelected = selectedDay === day;

              return (
                <div
                  key={day}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleDayColumnClick(day)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleDayColumnClick(day);
                    }
                  }}
                  title={
                    slots.length === 0
                      ? `Tocá para asignar horario preestablecido a ${WEEKDAY_LABELS[day]}`
                      : `Tocá para editar manualmente ${WEEKDAY_LABELS[day]}`
                  }
                  className={`relative h-[216px] cursor-pointer border-l border-slate-800 transition ${
                    isSelected
                      ? 'bg-sky-500/[0.07] ring-1 ring-inset ring-sky-400/50'
                      : 'hover:bg-white/[0.03]'
                  }`}
                >
                  {/* Líneas horizontales de referencia horaria */}
                  {HOUR_MARKS.map((h) => {
                    const topPct =
                      (((h - TIMELINE_START_HOUR) * 60) / TIMELINE_TOTAL_MINS) * 100;
                    return (
                      <div
                        key={h}
                        style={{ top: `${topPct}%` }}
                        className="pointer-events-none absolute inset-x-0 border-t border-slate-800/70"
                      />
                    );
                  })}

                  {slots.length === 0 ? (
                    <div className="flex h-full items-center justify-center px-1 text-center">
                      <span className="rounded-lg border border-dashed border-slate-700/80 px-1.5 py-1 text-[10px] font-medium text-slate-500">
                        + Asignar
                      </span>
                    </div>
                  ) : (
                    slots.map((slot, idx) => {
                      const { topPct, heightPct } = slotToPosition(slot);
                      return (
                        <div
                          key={idx}
                          style={{
                            top: `${topPct}%`,
                            height: `${Math.max(heightPct, 14)}%`,
                          }}
                          className={`absolute inset-x-1 overflow-hidden rounded-lg border-l-[3px] px-1.5 py-1 shadow-sm transition ${
                            idx === 0
                              ? 'border-l-sky-400 bg-sky-500/25 text-sky-100'
                              : 'border-l-indigo-400 bg-indigo-500/25 text-indigo-100'
                          }`}
                        >
                          <p className="font-mono text-[10px] font-extrabold leading-tight">
                            {slot.start}
                          </p>
                          <p className="font-mono text-[10px] opacity-80 leading-tight">
                            {slot.end}
                          </p>
                        </div>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Editor manual del día seleccionado */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/70 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-extrabold uppercase tracking-wider text-sky-300">
            {WEEKDAY_LABELS[selectedDay]}:
          </span>

          {selectedSlots.length === 0 ? (
            <button
              type="button"
              onClick={() => assignPresetToDay(selectedDay)}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 text-xs font-bold text-slate-950 hover:bg-sky-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Asignar horario preestablecido
            </button>
          ) : (
            <>
              {selectedSlots.map((slot, idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1"
                >
                  <input
                    type="time"
                    value={slot.start}
                    onChange={(e) =>
                      handleUpdateSelectedSlot(idx, 'start', e.target.value)
                    }
                    className="bg-transparent font-mono text-xs text-white focus:outline-none"
                  />
                  <span className="text-[11px] text-slate-500">a</span>
                  <input
                    type="time"
                    value={slot.end}
                    onChange={(e) =>
                      handleUpdateSelectedSlot(idx, 'end', e.target.value)
                    }
                    className="bg-transparent font-mono text-xs text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveSlotFromSelected(idx)}
                    className="ml-1 text-slate-400 hover:text-rose-400"
                    title="Quitar esta franja"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              {selectedSlots.length < 2 && (
                <button
                  type="button"
                  onClick={handleAddSlotToSelected}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700"
                >
                  <Plus className="h-3 w-3" />
                  2da franja
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {selectedSlots.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleCopySelectedToWeekdays}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25"
              >
                <Copy className="h-3 w-3" />
                Copiar a Lun–Vie
              </button>
              <button
                type="button"
                onClick={() => clearDay(selectedDay)}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/25"
              >
                <Trash2 className="h-3 w-3" />
                Franco
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
