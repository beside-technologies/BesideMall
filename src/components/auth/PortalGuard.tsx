import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.ts';

interface PortalGuardProps {
  requiredPortal: 'admin' | 'vendor' | 'rider';
  children: React.ReactNode;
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
  const [checkingRole, setCheckingRole] = useState(
    Boolean(isSupabaseConfigured && supabase && user)
  );
  const [authorized, setAuthorized] = useState<boolean>(!isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthorized(true);
      setCheckingRole(false);
      return;
    }

    if (!user) {
      setAuthorized(false);
      setCheckingRole(false);
      return;
    }

    let active = true;
    setCheckingRole(true);

    async function verifyMembership() {
      if (!supabase || !user) return;
      try {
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
            .in('status', ['approved', 'warning'])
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

    verifyMembership();

    return () => {
      active = false;
    };
  }, [requiredPortal, user]);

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
              to="/auth"
              className="rounded-brand bg-brand px-5 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
            >
              Sign In with OTP / Google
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
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <div className="rounded-2xl border border-danger/30 bg-surface p-7 text-center shadow-soft">
          <Lock className="mx-auto h-8 w-8 text-danger" />
          <h1 className="mt-3 text-xl font-bold text-ink">Access Restricted</h1>
          <p className="mt-2 text-xs leading-relaxed text-ink-muted">
            Your signed-in account ({user?.email}) does not hold active clearance for{' '}
            <strong className="text-ink">{PORTAL_LABELS[requiredPortal]}</strong>. Contact BesideMall
            Admin if you recently submitted onboarding.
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
      {!isSupabaseConfigured && (
        <div className="border-b border-line bg-surface-alt/70 px-4 py-1.5 text-center text-[11px] text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-brand" />
            Local sandbox preview — live JWT &amp; Postgres RBAC clearance for{' '}
            <strong className="text-ink">{PORTAL_LABELS[requiredPortal]}</strong> enforces
            automatically when Supabase keys are set in <code>.env.local</code>.
          </span>
        </div>
      )}
      {children}
    </>
  );
};
