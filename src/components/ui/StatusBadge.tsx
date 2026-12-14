import React from 'react';

type BadgeTone = 'pine' | 'emerald' | 'tangerine' | 'neutral' | 'warning';

interface StatusBadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  pine: 'bg-brand/10 text-brand border-brand/20',
  emerald: 'bg-emerald-soft text-emerald border-emerald/25',
  tangerine: 'bg-tint text-accent border-accent/25',
  neutral: 'bg-surface-soft text-ink-muted border-line',
  warning: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  tone = 'neutral',
  children,
  className = '',
}) => (
  <span
    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-tight ${TONE_CLASSES[tone]} ${className}`}
  >
    {children}
  </span>
);
