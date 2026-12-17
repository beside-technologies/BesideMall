import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  CreditCard,
  Landmark,
  Lock,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  PackageCheck,
  Settings,
  ShieldCheck,
  Store,
  Truck,
  User,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { Button } from '../components/ui/Button.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { OfflineBanner } from '../components/ui/OfflineBanner.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import { useAdminCrm } from '../context/AdminCrmContext.tsx';
import { useCredit } from '../context/CreditContext.tsx';
import { useOperations } from '../context/OperationsContext.tsx';
import { useSettings } from '../context/SettingsContext.tsx';

const ADMIN_LAST_ACTIVE_KEY = 'besidemall_admin_last_active_at';

const navItemClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
    isActive
      ? 'bg-emerald-soft text-brand font-semibold'
      : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
  }`;

export const AdminLayout: React.FC = () => {
  const { user, portalAccess, signOut, sendEmailOtp, verifyEmailOtp } = useAuth();
  const { supportThreads } = useAdminCrm();
  const { applications: creditApps } = useCredit();
  const { riderQueries, disputes } = useOperations();
  const { priceChangeRequests, platformSettings } = useSettings();
  const navigate = useNavigate();

  const idleTimeoutMins = Math.max(5, Math.min(240, platformSettings.adminIdleTimeoutMins || 30));
  const idleTimeoutMs = idleTimeoutMins * 60 * 1000;
  const lockOnPortalLeave = platformSettings.adminLockOnPortalLeave !== false;

  const readLastActiveTs = (): number | null => {
    try {
      const raw =
        localStorage.getItem(ADMIN_LAST_ACTIVE_KEY) ??
        sessionStorage.getItem(ADMIN_LAST_ACTIVE_KEY);
      if (!raw) return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sessionLocked, setSessionLocked] = useState(() => {
    if (!lockOnPortalLeave) return false;
    const lastTs = readLastActiveTs();
    return lastTs !== null && Date.now() - lastTs >= idleTimeoutMs;
  });
  const timerRef = useRef<number | null>(null);
  const lockedRef = useRef<boolean>(sessionLocked);
  lockedRef.current = sessionLocked;

  // Step-up re-authentication state (unlocks Admin Portal ONLY while keeping normal user session signed in)
  const [totpFactorId, setTotpFactorId] = useState<string | null>(null);
  const [unlockMethod, setUnlockMethod] = useState<'totp' | 'email'>('email');
  const [unlockCode, setUnlockCode] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionLocked || !isSupabaseConfigured || !supabase) return;
    let active = true;
    supabase.auth.mfa
      .listFactors()
      .then(({ data }) => {
        if (!active) return;
        const verifiedTotp = data?.totp?.find((f) => f.status === 'verified');
        if (verifiedTotp) {
          setTotpFactorId(verifiedTotp.id);
          setUnlockMethod('totp');
        } else {
          setTotpFactorId(null);
          setUnlockMethod('email');
        }
      })
      .catch(() => {
        if (active) setUnlockMethod('email');
      });
    return () => {
      active = false;
    };
  }, [sessionLocked]);

  useEffect(() => {
    if (sessionLocked) return;

    const triggerLock = () => {
      lockedRef.current = true;
      setSessionLocked(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };

    const isExpiredNow = (): boolean => {
      const lastTs = readLastActiveTs();
      return lastTs !== null && Date.now() - lastTs >= idleTimeoutMs;
    };

    // Check immediately on mount / policy change if admin was away longer than timeout
    if (lockOnPortalLeave && isExpiredNow()) {
      triggerLock();
      return;
    }

    const markActive = () => {
      try {
        localStorage.setItem(ADMIN_LAST_ACTIVE_KEY, String(Date.now()));
      } catch {
        // Ignore storage errors
      }
    };

    const scheduleTimer = () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      const lastTs = readLastActiveTs() ?? Date.now();
      const remaining = Math.max(1000, idleTimeoutMs - (Date.now() - lastTs));
      timerRef.current = window.setTimeout(() => {
        if (isExpiredNow()) {
          triggerLock();
        } else {
          scheduleTimer();
        }
      }, remaining);
    };

    const handleUserActivity = () => {
      if (lockedRef.current) return;
      // Check expiration BEFORE overwriting the timestamp
      if (isExpiredNow()) {
        triggerLock();
        return;
      }
      markActive();
      scheduleTimer();
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && isExpiredNow()) {
        triggerLock();
      }
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'] as const;
    events.forEach((evt) => window.addEventListener(evt, handleUserActivity, { passive: true }));
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    const heartbeat = window.setInterval(() => {
      if (isExpiredNow()) {
        triggerLock();
      }
    }, 10_000);

    // Only initialize timestamp if none exists yet (do not reset an existing countdown on re-render)
    if (readLastActiveTs() === null) {
      markActive();
    }
    scheduleTimer();

    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      window.clearInterval(heartbeat);
      events.forEach((evt) => window.removeEventListener(evt, handleUserActivity));
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [idleTimeoutMs, lockOnPortalLeave, sessionLocked]);

  const handleSendUnlockEmailOtp = async () => {
    if (!user?.email) return;
    setUnlockBusy(true);
    setUnlockError(null);
    const err = await sendEmailOtp(user.email);
    setUnlockBusy(false);
    if (err) {
      setUnlockError(err);
    } else {
      setEmailOtpSent(true);
    }
  };

  const handleVerifyUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || unlockCode.trim().length < 6) return;
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      if (unlockMethod === 'totp' && totpFactorId) {
        const { error } = await supabase.auth.mfa.challengeAndVerify({
          factorId: totpFactorId,
          code: unlockCode.trim(),
        });
        if (error) {
          setUnlockError(error.message || 'Invalid 6-digit authenticator code.');
          setUnlockBusy(false);
          return;
        }
      } else {
        if (!user?.email) {
          setUnlockError('Account email missing. Please sign in again.');
          setUnlockBusy(false);
          return;
        }
        const err = await verifyEmailOtp(user.email, unlockCode.trim());
        if (err) {
          setUnlockError(err);
          setUnlockBusy(false);
          return;
        }
      }

      try {
        localStorage.setItem(ADMIN_LAST_ACTIVE_KEY, String(Date.now()));
      } catch {
        // Ignore storage errors
      }
      setUnlockCode('');
      setEmailOtpSent(false);
      setUnlockError(null);
      setSessionLocked(false);
    } finally {
      setUnlockBusy(false);
    }
  };

  const openThreadsCount = supportThreads.filter((t) => t.status !== 'resolved').length;
  const pendingCreditCount = creditApps.filter((a) =>
    ['submitted', 'under_review', 'partner_submitted', 'approved'].includes(a.status)
  ).length;
  const openLogisticsCount =
    riderQueries.filter((q) => q.status !== 'resolved').length +
    disputes.filter((d) => d.status === 'open').length;
  const pendingPricesCount = priceChangeRequests.filter(
    (r) => r.status === 'pending_review'
  ).length;

  const primaryRoleLabel =
    portalAccess.staffRoles[0]?.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) ||
    'Operations Staff';

  const handleSignOut = async () => {
    try {
      localStorage.removeItem(ADMIN_LAST_ACTIVE_KEY);
      sessionStorage.removeItem(ADMIN_LAST_ACTIVE_KEY);
    } catch {
      // Ignore storage errors
    }
    await signOut();
    navigate('/');
  };

  if (sessionLocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-soft px-4 dark:bg-bg">
        <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-7 shadow-card">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-soft text-brand">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-center text-xl font-bold text-ink">Admin Portal Locked</h1>
          <p className="mt-2 text-center text-xs leading-relaxed text-ink-muted">
            Admin consoles automatically lock after {idleTimeoutMins} minutes of inactivity
            {lockOnPortalLeave ? ' or time away from the Admin Portal' : ''}. Your normal buyer
            account ({user?.email || 'signed in'}) remains active.
          </p>

          <form onSubmit={handleVerifyUnlock} className="mt-5 space-y-3.5">
            {unlockMethod === 'totp' && totpFactorId ? (
              <div>
                <label className="block text-xs font-semibold text-ink-muted">
                  Authenticator App 6-Digit Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={unlockCode}
                  onChange={(e) => setUnlockCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="font-mono-tabular mt-1.5 w-full rounded-xl border border-line-strong bg-surface-soft px-3.5 py-2.5 text-center text-xl font-bold tracking-[0.35em] text-ink"
                />
              </div>
            ) : !emailOtpSent ? (
              <Button
                type="button"
                className="w-full"
                loading={unlockBusy}
                onClick={() => void handleSendUnlockEmailOtp()}
              >
                Send 6-Digit Code to {user?.email}
              </Button>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-ink-muted">
                  Email 6-Digit Verification Code
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={unlockCode}
                  onChange={(e) => setUnlockCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="font-mono-tabular mt-1.5 w-full rounded-xl border border-line-strong bg-surface-soft px-3.5 py-2.5 text-center text-xl font-bold tracking-[0.35em] text-ink"
                />
              </div>
            )}

            {unlockError && (
              <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs font-medium text-danger">
                {unlockError}
              </p>
            )}

            {(unlockMethod === 'totp' || emailOtpSent) && (
              <Button
                type="submit"
                className="w-full"
                loading={unlockBusy}
                disabled={unlockCode.length !== 6}
              >
                Unlock Admin Portal
              </Button>
            )}
          </form>

          {totpFactorId && (
            <button
              type="button"
              onClick={() => {
                setUnlockMethod((m) => (m === 'totp' ? 'email' : 'totp'));
                setUnlockCode('');
                setUnlockError(null);
              }}
              className="mt-3 block w-full text-center text-xs font-semibold text-brand hover:underline"
            >
              {unlockMethod === 'totp'
                ? 'Use email verification code instead'
                : 'Use Authenticator App code instead'}
            </button>
          )}

          <div className="mt-5 flex items-center justify-between border-t border-line pt-4 text-xs">
            <Link to="/" className="font-semibold text-ink hover:text-brand">
              &larr; Return to Storefront
            </Link>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="font-semibold text-danger hover:underline"
            >
              Sign Out Completely
            </button>
          </div>
        </div>
      </div>
    );
  }

  const navItems = [
    { to: '/admin', label: 'Overview KPIs', end: true, Icon: BarChart3, badge: 0 },
    { to: '/admin/moderation', label: 'Catalog & Vendors', end: false, Icon: PackageCheck, badge: 0 },
    { to: '/admin/payments', label: 'Payments & Escrow', end: false, Icon: CreditCard, badge: 0 },
    {
      to: '/admin/logistics',
      label: 'Fleet & Payouts',
      end: false,
      Icon: Truck,
      badge: openLogisticsCount,
    },
    { to: '/admin/crm', label: 'CRM & Lock Overrides', end: false, Icon: Users, badge: 0 },
    {
      to: '/admin/messages',
      label: 'Support & Alerts',
      end: false,
      Icon: MessageSquare,
      badge: openThreadsCount,
    },
    { to: '/admin/marketing', label: 'Email Marketing', end: false, Icon: Mail, badge: 0 },
    {
      to: '/admin/credit',
      label: 'BesideMall Finance',
      end: false,
      Icon: Landmark,
      badge: pendingCreditCount,
    },
    {
      to: '/admin/settings',
      label: 'Settings, Promos & Ads',
      end: false,
      Icon: Settings,
      badge: pendingPricesCount,
    },
    { to: '/admin/security', label: 'Staff Roles & Audit', end: false, Icon: ShieldCheck, badge: 0 },
  ];

  return (
    <div className="flex min-h-screen bg-surface-soft text-ink dark:bg-bg">
      {/* Desktop Sticky Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-[100dvh] lg:overflow-hidden">
        <div className="shrink-0 border-b border-line px-5 py-5">
          <Link to="/admin" aria-label="BesideMall Admin Console">
            <BrandLogo size="sm" />
          </Link>
          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-ink">{primaryRoleLabel}</span>
            <span className="rounded-full bg-emerald-soft px-2 py-0.5 text-[10px] font-semibold text-brand">
              MFA
            </span>
          </div>
          {user?.email && (
            <div className="mt-0.5 truncate text-xs text-ink-muted">{user.email}</div>
          )}
        </div>

        <nav
          className="sidebar-scroll min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3"
          aria-label="Admin sections"
        >
          {navItems.map(({ to, label, end, Icon, badge }) => (
            <NavLink key={to} to={to} end={end} className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{label}</span>
              </span>
              {badge > 0 && (
                <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="shrink-0 space-y-2 border-t border-line p-4">
          <Link
            to="/"
            className="flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface-soft px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle"
          >
            <Store className="h-4 w-4 text-brand" />
            <span>View Live Storefront</span>
          </Link>
          <Link
            to="/account"
            className="flex h-9 items-center gap-2 rounded-lg border border-line bg-surface px-3 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <User className="h-4 w-4 text-brand" />
            <span>Switch to Buyer Account</span>
          </Link>
          <div className="flex items-center justify-between pt-1">
            <ThemeSwitcher />
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-soft hover:text-danger"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />

        {/* Mobile Admin Header */}
        <div className="no-print sticky top-0 z-30 lg:hidden">
          <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3">
            <Link to="/admin">
              <BrandLogo size="sm" />
            </Link>
            <div className="flex items-center gap-2">
              <ThemeSwitcher />
              <button
                type="button"
                onClick={() => setDrawerOpen((o) => !o)}
                aria-label="Toggle admin menu"
                className="rounded-lg border border-line p-2 text-ink"
              >
                {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </header>

          {drawerOpen && (
            <div className="sidebar-scroll max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain border-b border-line bg-surface p-3 shadow-sm">
              <nav className="space-y-1">
                {navItems.map(({ to, label, end, Icon, badge }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    onClick={() => setDrawerOpen(false)}
                    className={navItemClass}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{label}</span>
                    </span>
                    {badge > 0 && (
                      <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                        {badge}
                      </span>
                    )}
                  </NavLink>
                ))}
                <Link
                  to="/"
                  onClick={() => setDrawerOpen(false)}
                  className="mt-2 flex items-center gap-2.5 rounded-lg border border-line bg-surface-soft px-3 py-2 text-sm font-medium text-ink"
                >
                  <Store className="h-4 w-4 text-brand" />
                  <span>View Live Storefront</span>
                </Link>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-danger"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </nav>
            </div>
          )}
        </div>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
