import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, KeyRound, Loader2, Mail, ShieldCheck } from 'lucide-react';
import { useAuth, type RememberDuration } from '../../context/AuthContext.tsx';
import { isSupabaseConfigured } from '../../lib/supabase.ts';
import { BrandLogo } from '../../components/ui/BrandLogo.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { TurnstileWidget } from '../../components/ui/TurnstileWidget.tsx';

function getSafeNextPath(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/account';
  if (raw === '/auth' || raw.startsWith('/auth?')) return '/account';
  return raw;
}

export const AuthPage: React.FC = () => {
  const { user, loading, accountLoaded, needsOnboarding, sendEmailOtp, verifyEmailOtp, refreshAccountData } =
    useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = getSafeNextPath(searchParams.get('next'));
  const preselectedRole = searchParams.get('role');

  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [rememberDuration, setRememberDuration] = useState<RememberDuration>('30d');
  const [otpSent, setOtpSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  useEffect(() => {
    if (!loading && accountLoaded && user) {
      if (needsOnboarding) {
        const dest = preselectedRole
          ? `/onboarding?role=${encodeURIComponent(preselectedRole)}`
          : '/onboarding';
        navigate(dest, { replace: true });
      } else {
        navigate(nextPath, { replace: true });
      }
    }
  }, [accountLoaded, loading, navigate, needsOnboarding, nextPath, preselectedRole, user]);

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
      setCooldown(60);
      setStatusMsg({ type: 'ok', text: `6-digit verification code sent to ${email.trim()}.` });
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || submitting) return;
    setSubmitting(true);
    setStatusMsg(null);
    const err = await sendEmailOtp(email, turnstileToken);
    setSubmitting(false);
    if (err) {
      setStatusMsg({ type: 'err', text: err });
      setOtpSent(false);
      setTurnstileResetKey((k) => k + 1);
    } else {
      setCooldown(60);
      setStatusMsg({ type: 'ok', text: `New 6-digit code sent to ${email.trim()}.` });
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusMsg(null);
    const err = await verifyEmailOtp(email, otp, rememberDuration);
    if (err) {
      setSubmitting(false);
      setStatusMsg({ type: 'err', text: err });
      return;
    }
    const { needsOnboarding: freshNeedsOnboarding } = await refreshAccountData();
    setSubmitting(false);
    if (freshNeedsOnboarding) {
      const dest = preselectedRole
        ? `/onboarding?role=${encodeURIComponent(preselectedRole)}`
        : '/onboarding';
      navigate(dest, { replace: true });
    } else {
      navigate(nextPath, { replace: true });
    }
  };

  if (loading || (user && !accountLoaded) || user) {
    return (
      <div className="mx-auto flex max-w-md items-center justify-center gap-2 px-4 py-24 text-sm text-ink-muted">
        <Loader2 className="h-4 w-4 animate-spin text-brand" />
        <span>Opening your BesideMall account...</span>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <BrandLogo size="md" />

        {!otpSent ? (
          <>
            <h1 className="mt-6 text-2xl font-bold text-ink">Sign in to BesideMall</h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              Enter your email address and we will send a 6-digit verification code. New accounts
              complete quick setup right after verification.
            </p>

            {!isSupabaseConfigured && (
              <div className="mt-4 rounded-brand border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                Local preview mode: connect <code>.env.local</code> with your Supabase project to
                activate live email OTP authentication.
              </div>
            )}

            <form onSubmit={handleSendOtp} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="signin-email"
                  className="block text-xs font-semibold text-ink-muted"
                >
                  Email Address
                </label>
                <input
                  id="signin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
                />
              </div>

              <div>
                <label
                  htmlFor="remember-duration"
                  className="block text-xs font-semibold text-ink-muted"
                >
                  Keep Me Signed In On This Device
                </label>
                <select
                  id="remember-duration"
                  value={rememberDuration}
                  onChange={(e) => setRememberDuration(e.target.value as RememberDuration)}
                  className="mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
                >
                  <option value="30d">30 days (Recommended for personal devices)</option>
                  <option value="14d">14 days</option>
                  <option value="1d">1 day (24 hours)</option>
                  <option value="session">This browser session only (Shared computer)</option>
                </select>
                <p className="mt-1 text-[11px] text-ink-muted">
                  Applies to your shopping account only. Admin consoles always enforce a separate
                  inactivity lock.
                </p>
              </div>

              <TurnstileWidget
                action="auth_otp"
                resetKey={turnstileResetKey}
                onVerify={setTurnstileToken}
              />

              {statusMsg && (
                <p
                  className={`rounded-lg px-3 py-2 text-xs font-medium ${
                    statusMsg.type === 'err'
                      ? 'border border-danger/30 bg-danger/10 text-danger'
                      : 'bg-emerald-soft text-emerald'
                  }`}
                >
                  {statusMsg.text}
                </p>
              )}

              <Button
                type="submit"
                className="w-full"
                loading={submitting}
                disabled={!turnstileToken}
              >
                <Mail className="h-4 w-4" />
                <span>Send 6-Digit Sign-In Code</span>
              </Button>
            </form>

            <div className="mt-6 flex items-start gap-2.5 border-t border-line pt-4 text-xs text-ink-muted">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
              <span>
                Passwordless sign-in protected by one-time email codes. Shoppers, restaurants,
                foodstuff traders, and farmers all start from this single sign-in.
              </span>
            </div>
          </>
        ) : (
          <>
            <h1 className="mt-6 text-2xl font-bold text-ink">Enter 6-Digit Code</h1>
            <p className="mt-1.5 text-sm text-ink-muted">
              Check your inbox for the verification code sent to{' '}
              <strong className="text-ink">{email.trim()}</strong>.
            </p>

            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
              <div>
                <label htmlFor="otp-code" className="block text-xs font-semibold text-ink-muted">
                  6-Digit Code
                </label>
                <input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="font-mono-tabular mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-3 text-center text-2xl font-bold tracking-[0.35em] text-ink"
                />
              </div>

              {statusMsg && (
                <p
                  className={`rounded-lg px-3 py-2 text-xs font-medium ${
                    statusMsg.type === 'err'
                      ? 'border border-danger/30 bg-danger/10 text-danger'
                      : 'bg-emerald-soft text-emerald'
                  }`}
                >
                  {statusMsg.text}
                </p>
              )}

              <Button
                type="submit"
                className="w-full"
                loading={submitting}
                disabled={otp.length !== 6}
              >
                <KeyRound className="h-4 w-4" />
                <span>Verify &amp; Continue</span>
              </Button>
            </form>

            <div className="mt-5 flex items-center justify-between text-xs text-ink-muted">
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setOtp('');
                  setStatusMsg(null);
                  setTurnstileToken('');
                  setTurnstileResetKey((k) => k + 1);
                }}
                className="inline-flex items-center gap-1 hover:text-ink"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Use another email
              </button>
              <button
                type="button"
                disabled={cooldown > 0 || submitting}
                onClick={() => void handleResend()}
                className="font-semibold text-brand disabled:opacity-50"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
