import React from 'react';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export const StatusBadge: React.FC<{
  tone?: StatusTone;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', children, className = '' }) => (
  <span
    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium status-${tone} ${className}`}
  >
    {children}
  </span>
);
