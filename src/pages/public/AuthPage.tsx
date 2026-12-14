import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.tsx';
import { isSupabaseConfigured } from '../../lib/supabase.ts';
import { BrandLogo } from '../../components/ui/BrandLogo.tsx';
import { TurnstileWidget } from '../../components/ui/TurnstileWidget.tsx';

export const AuthPage: React.FC = () => {
  const { user, signInWithGoogle, sendEmailOtp, verifyEmailOtp, signOut } = useAuth();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = await sendEmailOtp(email, turnstileToken);
    if (err) {
      setStatusMsg(err);
      setTurnstileResetKey((k) => k + 1);
    } else {
      setOtpSent(true);
      setStatusMsg('6-digit OTP sent to your email.');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = await verifyEmailOtp(email, otp);
    setStatusMsg(err ?? 'Signed in successfully.');
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="mb-5 text-center">
          <BrandLogo size="md" />
          <h1 className="mt-3 text-xl font-bold text-ink">Sign in to BesideMall</h1>
          <p className="mt-1 text-xs text-ink-muted">
            One account for Foodstuff Orders, Buy Together Pools, Lock &amp; Pay, Vendor and Rider
            portals.
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
            Local preview mode: connect .env.local with your Staging Supabase project to activate
            Google sign-in and 6-digit email OTP.
          </div>
        )}

        {user ? (
          <div className="space-y-4 text-center">
            <div className="rounded-lg bg-emerald-soft p-3 text-xs font-medium text-emerald">
              Signed in as {user.email}
            </div>
            <button
              type="button"
              onClick={() => signOut()}
              className="w-full rounded-brand border border-line px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-soft"
            >
              Sign Out
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <button
              type="button"
              onClick={async () => {
                const err = await signInWithGoogle();
                if (err) setStatusMsg(err);
              }}
              className="flex w-full items-center justify-center rounded-brand border border-line bg-surface px-4 py-2.5 text-xs font-semibold text-ink transition hover:bg-surface-soft"
            >
              Continue with Google
            </button>

            <div className="relative py-1 text-center text-xs text-ink-muted">
              <span className="bg-surface px-2">or sign in with email code</span>
            </div>

            {!otpSent ? (
              <form onSubmit={handleSendOtp} className="space-y-3">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-brand border border-line bg-bg px-3 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
                <TurnstileWidget
                  action="auth_otp"
                  resetKey={turnstileResetKey}
                  onVerify={setTurnstileToken}
                />
                <button
                  type="submit"
                  disabled={!turnstileToken}
                  className="w-full rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Send 6-Digit Code
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-3">
                <input
                  type="text"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="tabular-naira w-full rounded-brand border border-line bg-bg px-3 py-2.5 text-center text-base tracking-widest text-ink focus:border-brand focus:outline-none"
                />
                <button
                  type="submit"
                  className="w-full rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover"
                >
                  Verify &amp; Continue
                </button>
              </form>
            )}

            {statusMsg && (
              <p className="rounded-lg bg-surface-soft px-3 py-2 text-center text-xs text-ink-muted">
                {statusMsg}
              </p>
            )}

            <div className="border-t border-line pt-3 text-center text-xs text-ink-muted">
              New to BesideMall?{' '}
              <Link to="/join" className="font-semibold text-brand hover:underline">
                Onboard as Shopper, Restaurant, Trader, or Farmer
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
