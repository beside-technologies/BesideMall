import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.ts';
import {
  ALLOWED_VENDOR_PORTAL_STATUSES,
  shouldFailClosedPortal,
} from '../../lib/securityUtils.ts';
import { StaffMfaChallenge } from './StaffMfaChallenge.tsx';

interface PortalGuardProps {
  requiredPortal: 'admin' | 'vendor' | 'rider';
  children: React.ReactNode;
}

interface PortalAccessRpcResult {
  is_staff?: boolean;
  staff_active_unverified_mfa?: boolean;
  is_vendor?: boolean;
  is_rider?: boolean;
}

const PORTAL_LABELS: Record<PortalGuardProps['requiredPortal'], string> = {
  admin: 'BesideMall Operations & Admin Command Center',
  vendor: 'Verified Vendor & Farmer Portal',
  rider: 'Verified Delivery Agent Portal',
};

export const PortalGuard: React.FC<PortalGuardProps> = ({
  requiredPortal,
  children,
}) => {
  const { user, loading } = useAuth();
  const location = useLocation();
  const failClosedUnconfigured = shouldFailClosedPortal(
    import.meta.env.PROD,
    isSupabaseConfigured
  );
  const devSandboxAllowed = import.meta.env.DEV && !isSupabaseConfigured;

  const [checkingRole, setCheckingRole] = useState(
    Boolean(isSupabaseConfigured && supabase && user)
  );
  const [authorized, setAuthorized] = useState<boolean>(devSandboxAllowed);
  const [mfaRequired, setMfaRequired] = useState<boolean>(false);
  const [recheckNonce, setRecheckNonce] = useState<number>(0);

  useEffect(() => {
    if (failClosedUnconfigured) {
      setAuthorized(false);
      setMfaRequired(false);
      setCheckingRole(false);
      return;
    }

    if (devSandboxAllowed || !supabase) {
      setAuthorized(devSandboxAllowed);
      setMfaRequired(false);
      setCheckingRole(false);
      return;
    }

    if (!user) {
      setAuthorized(false);
      setMfaRequired(false);
      setCheckingRole(false);
      return;
    }

    let active = true;
    setCheckingRole(true);
    setMfaRequired(false);

    async function verifyMembership() {
      if (!supabase || !user) return;
      try {
        // Primary: hardened SECURITY DEFINER portal clearance RPC (Migration 0012)
        const { data: rpcData, error: rpcError } = await supabase.rpc('get_my_portal_access');
        if (!rpcError && rpcData) {
          const access = rpcData as PortalAccessRpcResult;
          if (!active) return;
          if (requiredPortal === 'admin') {
            setMfaRequired(Boolean(access.staff_active_unverified_mfa));
            setAuthorized(Boolean(access.is_staff));
          } else if (requiredPortal === 'vendor') {
            setAuthorized(Boolean(access.is_vendor));
          } else {
            setAuthorized(Boolean(access.is_rider));
          }
          return;
        }

        // Fallback if Migration 0012 RPC is not deployed yet (fixed status 'active', not 'approved')
        if (requiredPortal === 'admin') {
          const { data } = await supabase
            .from('staff')
            .select('user_id, is_active')
            .eq('user_id', user.id)
            .eq('is_active', true)
            .maybeSingle();
          if (active) setAuthorized(Boolean(data));
        } else if (requiredPortal === 'vendor') {
          const { data } = await supabase
            .from('vendors')
            .select('id, status')
            .eq('owner_user_id', user.id)
            .in('status', [...ALLOWED_VENDOR_PORTAL_STATUSES])
            .maybeSingle();
          if (active) setAuthorized(Boolean(data));
        } else {
          const { data } = await supabase
            .from('delivery_agents')
            .select('id, status')
            .eq('user_id', user.id)
            .eq('status', 'active')
            .maybeSingle();
          if (active) setAuthorized(Boolean(data));
        }
      } catch {
        if (active) setAuthorized(false);
      } finally {
        if (active) setCheckingRole(false);
      }
    }

    void verifyMembership();

    return () => {
      active = false;
    };
  }, [devSandboxAllowed, failClosedUnconfigured, recheckNonce, requiredPortal, user]);

  if (failClosedUnconfigured) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="rounded-2xl border border-danger/30 bg-surface p-7 text-center shadow-soft">
          <ShieldAlert className="mx-auto h-8 w-8 text-danger" />
          <h1 className="mt-3 text-xl font-bold text-ink">Portal Locked (Missing Auth Config)</h1>
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            Production environment configuration for Supabase authentication is missing.{' '}
            <strong className="text-ink">{PORTAL_LABELS[requiredPortal]}</strong> is locked by
            default to prevent unauthorized access.
          </p>
        </div>
      </div>
    );
  }

  if (loading || checkingRole) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center text-sm text-ink-muted">
        Verifying portal security clearance...
      </div>
    );
  }

  if (isSupabaseConfigured && !user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="rounded-2xl border border-line bg-surface p-7 text-center shadow-soft">
          <Lock className="mx-auto h-8 w-8 text-brand" />
          <h1 className="mt-3 text-xl font-bold text-ink">Authentication Required</h1>
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            Sign in with your authorized account to access{' '}
            <strong className="text-ink">{PORTAL_LABELS[requiredPortal]}</strong>.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              to={`/auth?next=${encodeURIComponent(location.pathname)}`}
              className="rounded-brand bg-brand px-5 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              Sign In with Email Code
            </Link>
            <Link
              to="/"
              className="rounded-brand border border-line px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-alt"
            >
              Back to Store
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (isSupabaseConfigured && !authorized) {
    if (mfaRequired) {
      return (
        <StaffMfaChallenge
          userEmail={user?.email}
          portalLabel={PORTAL_LABELS[requiredPortal]}
          onVerified={() => setRecheckNonce((n) => n + 1)}
        />
      );
    }

    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="rounded-2xl border border-danger/30 bg-surface p-7 text-center shadow-soft">
          <Lock className="mx-auto h-8 w-8 text-danger" />
          <h1 className="mt-3 text-xl font-bold text-ink">Access Restricted</h1>
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            Your signed-in account ({user?.email}) does not hold active clearance for{' '}
            <strong className="text-ink">{PORTAL_LABELS[requiredPortal]}</strong>. Contact
            BesideMall Admin if you recently submitted onboarding.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Link
              to="/join"
              className="rounded-brand bg-brand px-5 py-2.5 text-xs font-semibold text-white"
            >
              Onboarding Portal
            </Link>
            <Link
              to="/"
              className="rounded-brand border border-line px-4 py-2.5 text-xs font-semibold text-ink"
            >
              Return Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {devSandboxAllowed && (
        <div className="border-b border-line bg-surface-alt/70 px-4 py-1.5 text-center text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-brand" />
            Local development sandbox — live JWT &amp; Postgres RBAC clearance for{' '}
            <strong className="text-ink">{PORTAL_LABELS[requiredPortal]}</strong> enforces
            automatically in production builds.
          </span>
        </div>
      )}
      {children}
    </>
  );
};
