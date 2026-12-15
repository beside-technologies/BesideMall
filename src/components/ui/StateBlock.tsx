import React from 'react';
import { AlertCircle, Inbox, Loader2 } from 'lucide-react';

interface StateBlockProps {
  mode: 'loading' | 'empty' | 'error';
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const StateBlock: React.FC<StateBlockProps> = ({ mode, title, description, action }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-line bg-surface px-6 py-12 text-center shadow-card">
    <div className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface-soft">
      {mode === 'loading' && <Loader2 className="h-5 w-5 animate-spin text-brand" />}
      {mode === 'empty' && <Inbox className="h-5 w-5 text-ink-muted" />}
      {mode === 'error' && <AlertCircle className="h-5 w-5 text-danger" />}
    </div>
    <h3 className="mt-3.5 text-base font-semibold text-ink">{title}</h3>
    {description && <p className="mt-1.5 max-w-md text-sm text-ink-muted">{description}</p>}
    {action && <div className="mt-5">{action}</div>}
  </div>
);
