import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Cookie, SlidersHorizontal, X } from 'lucide-react';

export const COOKIE_CONSENT_STORAGE_KEY = 'besidemall_cookie_consent_v1';
export const OPEN_COOKIE_PREFS_EVENT = 'besidemall:open-cookie-preferences';

export interface CookieConsentState {
  version: '1';
  essential: true;
  analytics: boolean;
  marketing: boolean;
  updatedAt: string;
}

export function loadCookieConsent(): CookieConsentState | null {
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsentState>;
    if (parsed && parsed.version === '1') {
      return {
        version: '1',
        essential: true,
        analytics: Boolean(parsed.analytics),
        marketing: Boolean(parsed.marketing),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function openCookiePreferences(): void {
  window.dispatchEvent(new CustomEvent(OPEN_COOKIE_PREFS_EVENT));
}

export const CookieConsentBanner: React.FC = () => {
  const [existing, setExisting] = useState<CookieConsentState | null>(() => loadCookieConsent());
  const [visible, setVisible] = useState<boolean>(() => loadCookieConsent() === null);
  const [showManage, setShowManage] = useState(false);
  const [analytics, setAnalytics] = useState<boolean>(() => existing?.analytics ?? true);
  const [marketing, setMarketing] = useState<boolean>(() => existing?.marketing ?? false);

  useEffect(() => {
    const handleOpen = () => {
      const current = loadCookieConsent();
      if (current) {
        setExisting(current);
        setAnalytics(current.analytics);
        setMarketing(current.marketing);
      }
      setShowManage(true);
      setVisible(true);
    };

    window.addEventListener(OPEN_COOKIE_PREFS_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_COOKIE_PREFS_EVENT, handleOpen);
  }, []);

  if (!visible) return null;

  const saveChoice = (nextAnalytics: boolean, nextMarketing: boolean) => {
    const next: CookieConsentState = {
      version: '1',
      essential: true,
      analytics: nextAnalytics,
      marketing: nextMarketing,
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
    setExisting(next);
    setAnalytics(nextAnalytics);
    setMarketing(nextMarketing);
    setShowManage(false);
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Cookie preferences"
      className="no-print fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-2xl rounded-2xl border border-line bg-surface p-4 shadow-lift sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-soft text-brand">
            <Cookie className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-ink">Cookie &amp; Privacy Preferences</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              BesideMall uses essential cookies to keep your cart, login session, and checkout secure,
              plus optional cookies to improve performance and offers in line with NDPA 2023. Read our{' '}
              <Link to="/legal/privacy" className="font-semibold text-brand hover:underline">
                Privacy Policy
              </Link>
              .
            </p>
          </div>
        </div>

        {existing && (
          <button
            type="button"
            onClick={() => setVisible(false)}
            aria-label="Close cookie preferences"
            className="rounded-lg p-1 text-ink-muted hover:bg-surface-soft hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {showManage && (
        <div className="mt-4 space-y-2.5 rounded-xl border border-line bg-bg p-3.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-ink">Essential Cookies</p>
              <p className="text-[11px] text-ink-muted">
                Required for sign-in security, shopping basket, and escrow checkout. Always active.
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-soft px-2.5 py-0.5 text-[10px] font-semibold uppercase text-brand">
              Always On
            </span>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-line pt-2.5">
            <div>
              <p className="font-semibold text-ink">Analytics &amp; Performance</p>
              <p className="text-[11px] text-ink-muted">
                Helps us understand page speed and foodstuff catalog discovery across states.
              </p>
            </div>
            <input
              type="checkbox"
              checked={analytics}
              onChange={(e) => setAnalytics(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-line pt-2.5">
            <div>
              <p className="font-semibold text-ink">Promotions &amp; Personalization</p>
              <p className="text-[11px] text-ink-muted">
                Enables tailored seasonal staple alerts, hampers, and Buying Room reminders.
              </p>
            </div>
            <input
              type="checkbox"
              checked={marketing}
              onChange={(e) => setMarketing(e.target.checked)}
              className="h-4 w-4 accent-brand"
            />
          </label>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {!showManage ? (
          <>
            <button
              type="button"
              onClick={() => setShowManage(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-bg px-3.5 py-2 text-xs font-semibold text-ink hover:border-brand"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Manage
            </button>
            <button
              type="button"
              onClick={() => saveChoice(false, false)}
              className="rounded-xl border border-line bg-bg px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-soft"
            >
              Essential Only
            </button>
            <button
              type="button"
              onClick={() => saveChoice(true, true)}
              className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              Accept All
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => saveChoice(false, false)}
              className="rounded-xl border border-line bg-bg px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-soft"
            >
              Essential Only
            </button>
            <button
              type="button"
              onClick={() => saveChoice(analytics, marketing)}
              className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              Save Preferences
            </button>
          </>
        )}
      </div>
    </div>
  );
};
