import React from 'react';

const LIGHT_VARIANTS = {
  green: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  red: 'bg-rose-100 text-rose-800 border-rose-200',
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  blue: 'bg-blue-100 text-blue-800 border-blue-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
  purple: 'bg-purple-100 text-purple-800 border-purple-200',
} as const;

const DARK_VARIANTS = {
  green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  red: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  blue: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  slate: 'bg-slate-800 text-slate-300 border-slate-700',
  purple: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
} as const;

export type BadgeVariant = keyof typeof LIGHT_VARIANTS;

interface StatusBadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  dark?: boolean;
  className?: string;
}

export function StatusBadge({
  children,
  variant = 'slate',
  dark = false,
  className = '',
}: StatusBadgeProps) {
  const palette = dark ? DARK_VARIANTS : LIGHT_VARIANTS;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        palette[variant] || palette.slate
      } ${className}`}
    >
      {children}
    </span>
  );
}
