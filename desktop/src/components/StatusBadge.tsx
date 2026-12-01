import React from 'react';
import { clsx } from 'clsx';

interface StatusBadgeProps {
  status: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className }) => {
  const norm = status.toLowerCase();

  let colorClasses = 'bg-ink-100 text-ink-700 border-ink-200';

  if (['ready', 'succeeded', 'completed', 'finished'].includes(norm)) {
    colorClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  } else if (['running', 'processing', 'downloading', 'active'].includes(norm)) {
    colorClasses = 'bg-sky-50 text-sky-700 border-sky-200';
  } else if (['queued', 'pending', 'deferred'].includes(norm)) {
    colorClasses = 'bg-amber-50 text-amber-700 border-amber-200';
  } else if (['failed', 'error', 'interrupted'].includes(norm)) {
    colorClasses = 'bg-rose-50 text-rose-700 border-rose-200';
  } else if (['cancelled', 'canceled', 'paused'].includes(norm)) {
    colorClasses = 'bg-ink-50 text-ink-500 border-ink-200';
  }

  return (
    <span
      className={clsx(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border capitalize',
        colorClasses,
        className
      )}
    >
      {norm}
    </span>
  );
};
