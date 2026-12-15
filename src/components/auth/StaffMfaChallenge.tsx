import React, { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase.ts';

interface StaffMfaChallengeProps {
  userEmail?: string | null;
  portalLabel: string;
  onVerified: () => void;
}

function toSafeQrDataUri(rawQr: string): string {
  const prefix = 'data:image/svg+xml;utf-8,';
  if (rawQr.startsWith(prefix)) {
    const body = rawQr.slice(prefix.length);
    return body.includes('<svg') ? `${prefix}${encodeURIComponent(body)}` : rawQr;
  }
  if (rawQr.trim().startsWith('<svg')) {
    return `${prefix}${encodeURIComponent(rawQr)}`;
  }
  return rawQr;
}

export const StaffMfaChallenge: React.FC<StaffMfaChallengeProps> = ({
  userEmail,
  portalLabel,
  onVerified,
}) => {
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'enroll' | 'verify'>('verify');
  const [factorId, setFactorId] = useState<string | null>(null);
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadMfaState = async () => {
    if (!supabase) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const { data: factorsData, error: listErr } = await supabase.auth.mfa.listFactors();
      if (listErr) throw listErr;

      const verifiedTotp = (factorsData?.totp ?? []).find((f) => f.status === 'verified');
      if (verifiedTotp) {
        setMode('verify');
        setFactorId(verifiedTotp.id);
        setQrSrc(null);
        setSecret(null);
        return;
      }

      // Remove any abandoned unverified TOTP factors before starting fresh enrollment
      const staleUnverified = (factorsData?.all ?? []).filter(
        (f) => f.factor_type === 'totp' && f.status === 'unverified'
      );
      for (const stale of staleUnverified) {
        await supabase.auth.mfa.unenroll({ factorId: stale.id });
      }

      const { data: enrolled, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'BesideMall Authenticator',
        issuer: 'BesideMall',
      });
      if (enrollErr) throw enrollErr;
      if (!enrolled || enrolled.type !== 'totp') {
        throw new Error('Could not initialize authenticator setup.');
      }

      setMode('enroll');
      setFactorId(enrolled.id);
      setQrSrc(toSafeQrDataUri(enrolled.totp.qr_code));
      setSecret(enrolled.totp.secret);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load MFA setup.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMfaState();
  }, []);

  const handleCopySecret = async () => {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable; user can select manually
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !factorId) return;
    const trimmed = code.replace(/\s+/g, '');
    if (trimmed.length !== 6) {
      setErrorMsg('Enter the 6-digit code from your authenticator app.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId,
        code: trimmed,
      });
      if (error) throw error;
      await supabase.auth.refreshSession();
      onVerified();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Invalid or expired 6-digit code. Try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand/10 text-brand">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-lg font-bold text-ink">
            {mode === 'enroll'
              ? 'Set Up Staff Two-Factor Auth (MFA)'
              : 'Enter Staff Authenticator Code'}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            {userEmail ? `${userEmail} - ` : ''}
            {mode === 'enroll'
              ? `One-time setup to unlock ${portalLabel}. Scan with Google Authenticator, Authy, or Apple Passwords.`
              : `Enter the 6-digit code from your authenticator app to unlock ${portalLabel}.`}
          </p>
        </div>

        {loading ? (
          <div className="my-8 flex items-center justify-center gap-2 text-xs text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-brand" />
            Preparing secure verification...
          </div>
        ) : (
          <form onSubmit={handleVerify} className="mt-5 space-y-4">
            {mode === 'enroll' && qrSrc && (
              <div className="space-y-3 rounded-xl border border-line bg-bg p-4 text-center">
                <img
                  src={qrSrc}
                  alt="Scan this QR code in your authenticator app"
                  className="mx-auto h-44 w-44 rounded-lg bg-white p-2"
                />
                {secret && (
                  <div className="space-y-1">
                    <p className="text-[11px] text-ink-muted">
                      Can&apos;t scan? Enter this setup key manually:
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <code className="select-all rounded border border-line bg-surface px-2.5 py-1 text-xs font-semibold tracking-wider text-ink">
                        {secret}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopySecret}
                        className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-medium text-ink hover:bg-surface-soft"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3 w-3 text-emerald" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="staff-mfa-code"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink"
              >
                <KeyRound className="h-3.5 w-3.5 text-brand" />
                6-Digit Authenticator Code
              </label>
              <input
                id="staff-mfa-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                className="tabular-naira w-full rounded-brand border border-line bg-bg px-3 py-2.5 text-center text-lg font-semibold tracking-[0.35em] text-ink focus:border-brand focus:outline-none"
              />
            </div>

            {errorMsg && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || code.length !== 6 || !factorId}
              className="flex w-full items-center justify-center gap-2 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {mode === 'enroll' ? 'Verify & Activate Admin MFA' : 'Verify & Unlock Admin'}
            </button>

            {errorMsg && (
              <button
                type="button"
                onClick={() => void loadMfaState()}
                className="flex w-full items-center justify-center gap-1.5 rounded-brand border border-line px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-soft hover:text-ink"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry MFA Setup
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
