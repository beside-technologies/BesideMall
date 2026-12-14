import React, { useEffect, useRef } from 'react';
import { ShieldCheck } from 'lucide-react';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          action?: string;
          callback: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset?: (widgetId: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  onVerify: (token: string) => void;
  action?: string;
  resetKey?: number;
}

const TURNSTILE_SITE_KEY = (
  import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined
)?.trim();

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  onVerify,
  action,
  resetKey = 0,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) {
      onVerify('dev-turnstile-bypass');
      return;
    }

    let existingScript: Element | null = null;
    const mountWidget = () => {
      if (containerRef.current && window.turnstile && !widgetIdRef.current) {
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          ...(action ? { action } : {}),
          callback: (token: string) => onVerify(token),
          'expired-callback': () => onVerify(''),
          'error-callback': () => onVerify(''),
        });
      }
    };

    if (!window.turnstile) {
      existingScript = document.querySelector('script[data-bm-turnstile="true"]');
      if (!existingScript) {
        const script = document.createElement('script');
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
        script.async = true;
        script.defer = true;
        script.setAttribute('data-bm-turnstile', 'true');
        script.onload = mountWidget;
        document.head.appendChild(script);
      } else {
        existingScript.addEventListener('load', mountWidget);
      }
    } else {
      mountWidget();
    }

    return () => {
      if (existingScript) {
        existingScript.removeEventListener('load', mountWidget);
      }
      if (widgetIdRef.current && window.turnstile?.remove) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = undefined;
    };
  }, [action, onVerify]);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || resetKey <= 0) return;
    if (widgetIdRef.current && window.turnstile?.reset) {
      window.turnstile.reset(widgetIdRef.current);
      onVerify('');
    }
  }, [resetKey, onVerify]);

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
