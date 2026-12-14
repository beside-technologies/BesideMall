import React, { useEffect, useRef } from 'react';
import { ShieldCheck } from 'lucide-react';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
        }
      ) => string;
      remove?: (widgetId: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  onVerify: (token: string) => void;
}

const TURNSTILE_SITE_KEY = (
  import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
)?.trim();

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({ onVerify }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) {
      onVerify('dev-turnstile-bypass');
      return;
    }

    let widgetId: string | undefined;
    const mountWidget = () => {
      if (containerRef.current && window.turnstile && !widgetId) {
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          callback: (token: string) => onVerify(token),
          'expired-callback': () => onVerify(''),
        });
      }
    };

    if (!window.turnstile) {
      const existing = document.querySelector('script[data-bm-turnstile="true"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-bm-turnstile', 'true');
        script.onload = mountWidget;
        document.head.appendChild(script);
      } else {
        existing.addEventListener('load', mountWidget);
      }
    } else {
      mountWidget();
    }

    return () => {
      if (widgetId && window.turnstile?.remove) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [onVerify]);

  if (!TURNSTILE_SITE_KEY) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-alt/50 px-3 py-2 text-[11px] text-ink-muted">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-brand" />
        <span>
          Bot protection ready (set <code>VITE_TURNSTILE_SITE_KEY</code> to activate live
          Cloudflare Turnstile challenge).
        </span>
      </div>
    );
  }

  return <div ref={containerRef} className="min-h-[65px]" />;
};
