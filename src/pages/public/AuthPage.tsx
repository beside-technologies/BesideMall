import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { isSupabaseConfigured } from '../../lib/supabase.ts';
import { BrandLogo } from '../../components/ui/BrandLogo.tsx';
import { TurnstileWidget } from '../../components/ui/TurnstileWidget.tsx';

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/account';
  if (raw === '/auth' || raw.startsWith('/auth?')) return '/account';
  return raw;
}

export const AuthPage: React.FC = () => {
  const { user, loading, sendEmailOtp, verifyEmailOtp } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!loading && user) {
      navigate(nextPath, { replace: true });
    }
  }, [loading, navigate, nextPath, user]);

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg(null);
    const err = await sendEmailOtp(email, turnstileToken);
    setSubmitting(false);
    if (err) {
      setStatusMsg({ type: 'err', text: err });
      setTurnstileResetKey((k) => k + 1);
    } else {
      setOtpSent(true);
      setStatusMsg({ type: 'ok', text: `6-digit sign-in code sent to ${email.trim()}.` });
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg(null);
    const err = await verifyEmailOtp(email, otp);
    setSubmitting(false);
    if (err) {
      setStatusMsg({ type: 'err', text: err });
    } else {
      navigate(nextPath, { replace: true });
    }
  };

  if (loading || user) {
    return (
      <div className="mx-auto flex max-w-md items-center justify-center gap-2 px-4 py-20 text-xs text-ink-muted">
        <Loader2 className="h-4 w-4 animate-spin text-brand" />
        Redirecting to your account...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
        <div className="mb-5 text-center">
          <div className="inline-flex justify-center">
            <BrandLogo size="md" />
          </div>
          <h1 className="mt-3 text-xl font-bold text-ink">Sign in to BesideMall</h1>
          <p className="mt-1 text-xs text-ink-muted">
            One account for Foodstuff Orders, Buy Together Pools, Vendor, and Rider portals.
          </p>
        </div>

        {!isSupabaseConfigured && (
          <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
            Local preview mode: connect <code>.env.local</code> with your Supabase project to
            activate 6-digit email OTP sign-in.
          </div>
        )}

        <div className="space-y-4">
          {!otpSent ? (
            <form onSubmit={handleSendOtp} className="space-y-3">
              <div>
                <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-ink">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-brand border border-line bg-bg px-3 py-2.5 text-sm text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <TurnstileWidget
                action="auth_otp"
                resetKey={turnstileResetKey}
                onVerify={setTurnstileToken}
              />
              <button
                type="submit"
                disabled={!turnstileToken || submitting}
                className="flex w-full items-center justify-center gap-2 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Send 6-Digit Code
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div>
                <label htmlFor="auth-otp" className="mb-1 block text-xs font-medium text-ink">
                  6-Digit Email Code
                </label>
                <input
                  id="auth-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="tabular-naira w-full rounded-brand border border-line bg-bg px-3 py-2.5 text-center text-base font-semibold tracking-[0.35em] text-ink focus:border-brand focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting || otp.length !== 6}
                className="flex w-full items-center justify-center gap-2 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Verify &amp; Continue
              </button>
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setOtp('');
                  setStatusMsg(null);
                  setTurnstileToken('');
                  setTurnstileResetKey((k) => k + 1);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-brand border border-line px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Use a different email or resend code
              </button>
            </form>
          )}

          {statusMsg && (
            <p
              className={`rounded-lg px-3 py-2 text-center text-xs ${
                statusMsg.type === 'err'
                  ? 'border border-danger/30 bg-danger/10 text-danger'
                  : 'bg-emerald-soft text-emerald'
              }`}
            >
              {statusMsg.text}
            </p>
          )}

          <div className="border-t border-line pt-3 text-center text-xs text-ink-muted">
            New to BesideMall?{' '}
            <Link to="/join" className="font-semibold text-brand hover:underline">
              Onboard as Shopper, Restaurant, Trader, or Farmer
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
