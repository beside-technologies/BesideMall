import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';

export interface UserProfile {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  account_type: 'individual' | 'restaurant' | 'trader' | 'farmer';
  business_name: string | null;
  default_state: string | null;
  default_city: string | null;
  default_address: string | null;
  kyc_status?: 'unverified' | 'pending_review' | 'verified' | 'rejected' | null;
  cac_or_nin?: string | null;
  cac_document_url?: string | null;
  passport_photo_url?: string | null;
  onboarding_completed_at: string | null;
}

export interface PortalAccessState {
  isStaff: boolean;
  staffNeedsMfa: boolean;
  canAccessAdmin: boolean;
  staffRoles: string[];
  isVendor: boolean;
  vendorId: string | null;
  vendorStatus: string | null;
  isRider: boolean;
}

const EMPTY_PORTAL_ACCESS: PortalAccessState = {
  isStaff: false,
  staffNeedsMfa: false,
  canAccessAdmin: false,
  staffRoles: [],
  isVendor: false,
  vendorId: null,
  vendorStatus: null,
  isRider: false,
};

export type RememberDuration = 'session' | '1d' | '14d' | '30d';

const SESSION_MODE_KEY = 'besidemall_session_mode';
const SESSION_EXPIRES_AT_KEY = 'besidemall_session_expires_at';
const EPHEMERAL_ALIVE_KEY = 'besidemall_ephemeral_alive';

function applyRememberDuration(duration: RememberDuration): void {
  try {
    if (duration === 'session') {
      localStorage.setItem(SESSION_MODE_KEY, 'ephemeral');
      localStorage.removeItem(SESSION_EXPIRES_AT_KEY);
      sessionStorage.setItem(EPHEMERAL_ALIVE_KEY, '1');
      return;
    }
    const days = duration === '1d' ? 1 : duration === '14d' ? 14 : 30;
    localStorage.setItem(SESSION_MODE_KEY, 'timed');
    localStorage.setItem(SESSION_EXPIRES_AT_KEY, String(Date.now() + days * 24 * 60 * 60 * 1000));
    sessionStorage.removeItem(EPHEMERAL_ALIVE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function clearRememberDuration(): void {
  try {
    localStorage.removeItem(SESSION_MODE_KEY);
    localStorage.removeItem(SESSION_EXPIRES_AT_KEY);
    sessionStorage.removeItem(EPHEMERAL_ALIVE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function isUserSessionExpired(): boolean {
  try {
    const mode = localStorage.getItem(SESSION_MODE_KEY);
    if (mode === 'ephemeral') {
      return sessionStorage.getItem(EPHEMERAL_ALIVE_KEY) !== '1';
    }
    if (mode === 'timed') {
      const raw = localStorage.getItem(SESSION_EXPIRES_AT_KEY);
      const ts = raw ? Number(raw) : NaN;
      return Number.isFinite(ts) && Date.now() >= ts;
    }
    return false;
  } catch {
    return false;
  }
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  portalAccess: PortalAccessState;
  loading: boolean;
  accountLoaded: boolean;
  needsOnboarding: boolean;
  refreshAccountData: () => Promise<{ needsOnboarding: boolean; portalAccess: PortalAccessState }>;
  signInWithGoogle: () => Promise<string | null>;
  sendEmailOtp: (email: string, captchaToken?: string) => Promise<string | null>;
  verifyEmailOtp: (
    email: string,
    token: string,
    rememberDuration?: RememberDuration
  ) => Promise<string | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [portalAccess, setPortalAccess] = useState<PortalAccessState>(EMPTY_PORTAL_ACCESS);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [accountLoaded, setAccountLoaded] = useState<boolean>(!isSupabaseConfigured);

  const hydrateAccount = useCallback(
    async (
      targetUser: User | null
    ): Promise<{ needsOnboarding: boolean; portalAccess: PortalAccessState }> => {
      if (!isSupabaseConfigured || !supabase || !targetUser) {
        setProfile(null);
        setPortalAccess(EMPTY_PORTAL_ACCESS);
        setAccountLoaded(true);
        return { needsOnboarding: false, portalAccess: EMPTY_PORTAL_ACCESS };
      }

      try {
        const [profileRes, accessRes] = await Promise.all([
          supabase
            .from('profiles')
            .select(
              'id, full_name, email, phone, account_type, business_name, default_state, default_city, default_address, kyc_status, cac_or_nin, cac_document_url, passport_photo_url, onboarding_completed_at'
            )
            .eq('id', targetUser.id)
            .maybeSingle(),
          supabase.rpc('get_my_portal_access'),
        ]);

        const nextProfile = (profileRes.data as UserProfile | null) ?? null;
        const rawAccess = (accessRes.data ?? {}) as {
          is_staff?: boolean;
          staff_active_unverified_mfa?: boolean;
          staff_roles?: string[];
          is_vendor?: boolean;
          vendor_id?: string | null;
          vendor_status?: string | null;
          is_rider?: boolean;
        };

        const isStaff = Boolean(rawAccess.is_staff);
        const staffNeedsMfa = Boolean(rawAccess.staff_active_unverified_mfa);
        const nextAccess: PortalAccessState = {
          isStaff,
          staffNeedsMfa,
          canAccessAdmin: isStaff || staffNeedsMfa,
          staffRoles: Array.isArray(rawAccess.staff_roles) ? rawAccess.staff_roles : [],
          isVendor: Boolean(rawAccess.is_vendor),
          vendorId: rawAccess.vendor_id ?? null,
          vendorStatus: rawAccess.vendor_status ?? null,
          isRider: Boolean(rawAccess.is_rider),
        };

        setProfile(nextProfile);
        setPortalAccess(nextAccess);
        setAccountLoaded(true);

        const skipForPrivileged =
          nextAccess.canAccessAdmin || nextAccess.isVendor || nextAccess.isRider;
        const needs =
          !skipForPrivileged &&
          (!nextProfile || !nextProfile.onboarding_completed_at);

        return { needsOnboarding: needs, portalAccess: nextAccess };
      } catch {
        setAccountLoaded(true);
        return { needsOnboarding: false, portalAccess: EMPTY_PORTAL_ACCESS };
      }
    },
    []
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      setAccountLoaded(true);
      return;
    }

    let mounted = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      const sess = data.session ?? null;
      if (sess && isUserSessionExpired()) {
        clearRememberDuration();
        await supabase?.auth.signOut();
        if (!mounted) return;
        setSession(null);
        setLoading(false);
        setProfile(null);
        setPortalAccess(EMPTY_PORTAL_ACCESS);
        setAccountLoaded(true);
        return;
      }
      setSession(sess);
      setLoading(false);
      void hydrateAccount(sess?.user ?? null);
    });

    const handleVisibilityCheck = () => {
      if (document.visibilityState === 'visible' && isUserSessionExpired()) {
        clearRememberDuration();
        void supabase?.auth.signOut();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityCheck);

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession ?? null);
      if (nextSession?.user) {
        setAccountLoaded(false);
        void hydrateAccount(nextSession.user);
      } else {
        setProfile(null);
        setPortalAccess(EMPTY_PORTAL_ACCESS);
        setAccountLoaded(true);
      }
    });

    return () => {
      mounted = false;
      document.removeEventListener('visibilitychange', handleVisibilityCheck);
      sub.subscription.unsubscribe();
    };
  }, [hydrateAccount]);

  const refreshAccountData = useCallback(async () => {
    if (!supabase) return { needsOnboarding: false, portalAccess: EMPTY_PORTAL_ACCESS };
    const { data } = await supabase.auth.getUser();
    return hydrateAccount(data.user ?? null);
  }, [hydrateAccount]);

  const signInWithGoogle = async (): Promise<string | null> => {
    if (!supabase) return 'Supabase is not configured yet (.env.local).';
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    return error ? error.message : null;
  };

  const sendEmailOtp = async (
    email: string,
    captchaToken?: string
  ): Promise<string | null> => {
    if (!supabase) return 'Supabase is not configured yet (.env.local).';
    const validCaptcha =
      captchaToken && captchaToken !== 'dev-turnstile-bypass' ? captchaToken : undefined;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: {
        shouldCreateUser: true,
        ...(validCaptcha ? { captchaToken: validCaptcha } : {}),
      },
    });
    return error ? error.message : null;
  };

  const verifyEmailOtp = async (
    email: string,
    token: string,
    rememberDuration: RememberDuration = '30d'
  ): Promise<string | null> => {
    if (!supabase) return 'Supabase is not configured yet (.env.local).';
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: token.trim(),
      type: 'email',
    });
    if (!error) {
      applyRememberDuration(rememberDuration);
      try {
        localStorage.removeItem('besidemall_admin_last_active_at');
        sessionStorage.removeItem('besidemall_admin_last_active_at');
      } catch {
        // Ignore storage errors
      }
    }
    return error ? error.message : null;
  };

  const signOut = useCallback(async () => {
    clearRememberDuration();
    try {
      localStorage.removeItem('besidemall_admin_last_active_at');
      sessionStorage.removeItem('besidemall_admin_last_active_at');
    } catch {
      // Ignore storage errors
    }
    if (supabase) await supabase.auth.signOut();
    setProfile(null);
    setPortalAccess(EMPTY_PORTAL_ACCESS);
  }, []);

  const user = session?.user ?? null;
  const skipOnboarding =
    portalAccess.canAccessAdmin || portalAccess.isVendor || portalAccess.isRider;
  const needsOnboarding = Boolean(
    isSupabaseConfigured &&
      user &&
      accountLoaded &&
      !skipOnboarding &&
      (!profile || !profile.onboarding_completed_at)
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        portalAccess,
        loading,
        accountLoaded,
        needsOnboarding,
        refreshAccountData,
        signInWithGoogle,
        sendEmailOtp,
        verifyEmailOtp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
