import type { ReactNode } from 'react';

export type BadgeVariant = 'slate' | 'green' | 'red' | 'amber' | 'blue' | 'purple';

const VARIANTS: Record<BadgeVariant, string> = {
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  blue: 'bg-accent-soft text-prussian border-border',
  purple: 'bg-purple-50 text-purple-700 border-purple-200',
};

interface StatusBadgeProps {
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

export function StatusBadge({
  variant = 'slate',
  children,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
        VARIANTS[variant]
      } ${className}`.trim()}
    >
      {children}
    </span>
  );
}
