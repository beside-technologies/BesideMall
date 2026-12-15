import React, { useState } from 'react';
import { CheckCircle2, FileText, ShieldCheck, Upload, UserCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { supabase } from '../../lib/supabase.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { Button } from '../ui/Button.tsx';

export const BusinessKycCard: React.FC = () => {
  const { user, profile, portalAccess, refreshAccountData } = useAuth();
  const [cacRef, setCacRef] = useState(profile?.cac_or_nin ?? '');
  const [cacUrl, setCacUrl] = useState(profile?.cac_document_url ?? '');
  const [passportUrl, setPassportUrl] = useState(profile?.passport_photo_url ?? '');
  const [uploadingCac, setUploadingCac] = useState(false);
  const [uploadingPassport, setUploadingPassport] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!user || !profile) return null;

  const isBusiness =
    profile.account_type === 'restaurant' ||
    profile.account_type === 'trader' ||
    profile.account_type === 'farmer' ||
    portalAccess.isVendor;

  if (!isBusiness) return null;

  const status = profile.kyc_status || 'unverified';

  const handleUploadCac = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCac(true);
    setNotice(null);
    const res = await uploadBesideMallFile('kyc-documents', 'cac', file);
    setUploadingCac(false);
    if (res.ok && res.path) {
      setCacUrl(res.path);
      setNotice({ type: 'ok', text: `Attached CAC document: ${file.name}` });
    } else {
      setNotice({ type: 'err', text: res.error || 'CAC upload failed.' });
    }
    e.target.value = '';
  };

  const handleUploadPassport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPassport(true);
    setNotice(null);
    const res = await uploadBesideMallFile('kyc-documents', 'passport', file);
    setUploadingPassport(false);
    if (res.ok && res.path) {
      setPassportUrl(res.path);
      setNotice({ type: 'ok', text: `Attached passport photo: ${file.name}` });
    } else {
      setNotice({ type: 'err', text: res.error || 'Passport photo upload failed.' });
    }
    e.target.value = '';
  };

  const handleSubmitKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (!cacUrl && !passportUrl && !cacRef.trim()) {
      setNotice({ type: 'err', text: 'Upload your CAC document and passport photograph first.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const { error } = await supabase.rpc('submit_profile_kyc_documents', {
        p_cac_or_nin: cacRef.trim() || null,
        p_cac_document_url: cacUrl || null,
        p_passport_photo_url: passportUrl || null,
      });
      if (error) throw error;
      await refreshAccountData();
      setNotice({
        type: 'ok',
        text: 'KYC documents submitted. BesideMall Admin will verify your business shortly.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save KYC documents.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      id="kyc"
      onSubmit={handleSubmitKyc}
      className="space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand">
            <ShieldCheck className="h-4 w-4" />
            Business KYC / KYB
          </div>
          <h3 className="mt-1 text-sm font-bold text-ink">
            CAC Certificate &amp; Passport Photograph
          </h3>
          <p className="mt-0.5 text-xs text-ink-muted">
            Required for verified business status and unrestricted product listings.
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold uppercase ${
            status === 'verified'
              ? 'bg-emerald-100 text-emerald-800'
              : status === 'pending_review'
                ? 'bg-amber-100 text-amber-800'
                : status === 'rejected'
                  ? 'bg-red-100 text-red-700'
                  : 'bg-surface-subtle text-ink-muted'
          }`}
        >
          {status === 'verified'
            ? 'KYC Verified'
            : status === 'pending_review'
              ? 'Under Review'
              : status === 'rejected'
                ? 'Action Needed'
                : 'Not Verified'}
        </span>
      </div>

      <div>
        <label htmlFor="profile-cac-ref" className="block text-xs font-semibold text-ink-muted">
          CAC RC / BN Number or NIN
        </label>
        <input
          id="profile-cac-ref"
          type="text"
          value={cacRef}
          onChange={(e) => setCacRef(e.target.value)}
          placeholder="RC-XXXXXXX / BN-XXXXXXX"
          className="font-mono-tabular mt-1 h-10 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-dashed border-line-strong bg-surface-soft p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <FileText className="h-3.5 w-3.5 text-brand" />
            CAC Certificate (PDF/Image)
          </div>
          <p className="mt-1 text-[11px] text-ink-muted">
            {cacUrl ? 'Document attached' : 'Not uploaded yet'}
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:border-brand">
              <Upload className="h-3 w-3 text-brand" />
              <span>{uploadingCac ? 'Uploading...' : cacUrl ? 'Replace CAC' : 'Upload CAC'}</span>
              <input
                type="file"
                accept="image/*,application/pdf"
                onChange={handleUploadCac}
                className="hidden"
              />
            </label>
            {cacUrl && /^https?:\/\//i.test(cacUrl) && (
              <a
                href={cacUrl}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-semibold text-brand hover:underline"
              >
                View
              </a>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-dashed border-line-strong bg-surface-soft p-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <UserCheck className="h-3.5 w-3.5 text-brand" />
            Passport Photograph
          </div>
          <div className="mt-1.5 flex items-center gap-2.5">
            {passportUrl && /^https?:\/\//i.test(passportUrl) && (
              <img
                src={passportUrl}
                alt="Passport preview"
                className="h-10 w-10 rounded-full border border-line object-cover"
              />
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:border-brand">
              <Upload className="h-3 w-3 text-brand" />
              <span>
                {uploadingPassport
                  ? 'Uploading...'
                  : passportUrl
                    ? 'Replace Photo'
                    : 'Upload Photo'}
              </span>
              <input
                type="file"
                accept="image/*"
                onChange={handleUploadPassport}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium ${
            notice.type === 'ok'
              ? 'bg-emerald-50 text-emerald-800'
              : 'bg-red-50 text-red-700'
          }`}
        >
          {notice.type === 'ok' && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      <Button type="submit" size="sm" loading={saving} className="w-full">
        {status === 'verified' ? 'Update KYC Documents' : 'Submit KYC for Admin Verification'}
      </Button>
    </form>
  );
};
