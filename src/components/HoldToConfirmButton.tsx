import React, { useCallback, useEffect, useRef, useState } from 'react';

interface HoldToConfirmButtonProps {
  onConfirm: () => void;
  durationMs?: number;
  label: string;
  holdingLabel?: string;
  hint?: string;
  icon?: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

/**
 * Botón táctil/mouse "Hold to Confirm":
 * exige mantener presionado durante `durationMs` con barra de progreso fluida a 60fps
 * para evitar disparos accidentales (ideal para acciones sensibles en Modo Kiosco).
 */
export function HoldToConfirmButton({
  onConfirm,
  durationMs = 1200,
  label,
  holdingLabel = 'Mantené presionado...',
  hint = 'Mantené presionado',
  icon,
  className = '',
  disabled = false,
}: HoldToConfirmButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);

  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const completedRef = useRef<boolean>(false);

  const cancelHold = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    setProgress(0);
  }, []);

  useEffect(() => cancelHold, [cancelHold]);

  const startHold = useCallback(() => {
    if (disabled) return;
    cancelHold();
    completedRef.current = false;
    startTimeRef.current = performance.now();
    setHolding(true);

    const step = (now: number) => {
      const elapsed = now - startTimeRef.current;
      const ratio = Math.min(1, elapsed / durationMs);
      setProgress(ratio);

      if (ratio >= 1) {
        rafRef.current = null;
        completedRef.current = true;
        setHolding(false);
        setProgress(0);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(25);
        }
        onConfirm();
        return;
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
  }, [cancelHold, disabled, durationMs, onConfirm]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      startHold();
    }
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!completedRef.current) cancelHold();
    }
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        startHold();
      }}
      onPointerUp={() => {
        if (!completedRef.current) cancelHold();
      }}
      onPointerCancel={cancelHold}
      onLostPointerCapture={() => {
        if (!completedRef.current) cancelHold();
      }}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onContextMenu={(e) => e.preventDefault()}
      className={`relative overflow-hidden select-none transition-transform duration-150 ${
        holding ? 'scale-[0.98]' : ''
      } ${className}`.trim()}
    >
      {/* Barra de llenado progresivo */}
      <span
        aria-hidden="true"
        style={{ transform: `scaleX(${progress})` }}
        className="pointer-events-none absolute inset-0 origin-left bg-rose-500/45 transition-none"
      />

      <span className="relative z-10 flex w-full items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2.5">
          {icon}
          <span className="flex flex-col text-left leading-tight">
            <span className="font-semibold">
              {holding ? holdingLabel : label}
            </span>
            <span className="text-[10px] font-medium opacity-75">
              {holding ? `${Math.round(progress * 100)}%` : hint}
            </span>
          </span>
        </span>

        {/* Anillo circular sutil de progreso */}
        <svg className="h-5 w-5 -rotate-90 shrink-0" viewBox="0 0 24 24">
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            className="opacity-20"
          />
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeDasharray={2 * Math.PI * 9}
            strokeDashoffset={2 * Math.PI * 9 * (1 - progress)}
          />
        </svg>
      </span>
    </button>
  );
}
