import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ShoppingBag,
  Sprout,
  Store,
  Upload,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { BrandLogo } from '../../components/ui/BrandLogo.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';

type AccountRoleOption = 'individual' | 'restaurant' | 'trader' | 'farmer';

const ROLE_OPTIONS: Array<{
  value: AccountRoleOption;
  title: string;
  desc: string;
  badge: string;
  Icon: React.FC<{ className?: string }>;
}> = [
  {
    value: 'individual',
    title: 'Individual Shopper',
    desc: 'Order pantry staples, join Buy Together pools, and send food hampers.',
    badge: 'Instant access',
    Icon: ShoppingBag,
  },
  {
    value: 'restaurant',
    title: 'Restaurant / Food Business',
    desc: 'Bulk procurement for kitchens, caterers, hotels, and bukas.',
    badge: 'B2B track',
    Icon: UtensilsCrossed,
  },
  {
    value: 'trader',
    title: 'Foodstuff Trader / Vendor',
    desc: 'Open your branded BesideMall storefront with shareable link & QR code.',
    badge: 'Storefront',
    Icon: Store,
  },
  {
    value: 'farmer',
    title: 'Farmer / Agro Cooperative',
    desc: 'Sell harvest-direct produce straight from farm gate to buyers nationwide.',
    badge: 'Farm-gate',
    Icon: Sprout,
  },
];

export const OnboardingPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, profile, loading, accountLoaded, refreshAccountData } = useAuth();

  const initialRoleParam = searchParams.get('role');
  const validInitialRole: AccountRoleOption | null =
    initialRoleParam === 'individual' ||
    initialRoleParam === 'restaurant' ||
    initialRoleParam === 'trader' ||
    initialRoleParam === 'farmer'
      ? initialRoleParam
      : null;

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [accountType, setAccountType] = useState<AccountRoleOption | null>(validInitialRole);
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [stateName, setStateName] = useState(profile?.default_state ?? 'Lagos');
  const [city, setCity] = useState(profile?.default_city ?? '');
  const [streetAddress, setStreetAddress] = useState(profile?.default_address ?? '');
  const [businessName, setBusinessName] = useState(profile?.business_name ?? '');
  const [businessAddress, setBusinessAddress] = useState('');
  const [cacOrNin, setCacOrNin] = useState('');
  const [harvestSchedule, setHarvestSchedule] = useState('');
  const [kycDocName, setKycDocName] = useState<string | null>(null);
  const [cacDocUrl, setCacDocUrl] = useState<string | null>(null);
  const [passportName, setPassportName] = useState<string | null>(null);
  const [passportPhotoUrl, setPassportPhotoUrl] = useState<string | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadingPassport, setUploadingPassport] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedAppId, setSubmittedAppId] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      if (!phone && profile.phone) setPhone(profile.phone);
      if (!fullName && profile.full_name) setFullName(profile.full_name);
      if (!city && profile.default_city) setCity(profile.default_city);
      if (!streetAddress && profile.default_address) setStreetAddress(profile.default_address);
      if (profile.default_state) setStateName(profile.default_state);
    }
  }, [city, fullName, phone, profile, streetAddress]);

  // Enforce email verification FIRST - just like MyElectrade
  useEffect(() => {
    if (!loading && !user && isSupabaseConfigured) {
      const next = validInitialRole
        ? `/onboarding?role=${encodeURIComponent(validInitialRole)}`
        : '/onboarding';
      const rolePart = validInitialRole ? `&role=${encodeURIComponent(validInitialRole)}` : '';
      navigate(`/auth?next=${encodeURIComponent(next)}${rolePart}`, { replace: true });
    }
  }, [loading, navigate, user, validInitialRole]);

  const totalSteps = accountType === 'individual' ? 2 : 3;

  const validateStep1 = (): boolean => {
    setError(null);
    if (!accountType) {
      setError('Select how you want to use BesideMall to continue.');
      return false;
    }
    if (phone.replace(/\D/g, '').length < 7) {
      setError('Enter a valid Nigerian phone or WhatsApp number (e.g. 08031234567).');
      return false;
    }
    return true;
  };

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDoc(true);
    setError(null);
    const res = await uploadBesideMallFile('kyc-documents', 'onboarding', file);
    setUploadingDoc(false);
    if (res.ok) {
      setKycDocName(file.name);
      setCacDocUrl(res.path || null);
    } else {
      setError(res.error || 'Document upload failed.');
    }
    e.target.value = '';
  };

  const handlePassportUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPassport(true);
    setError(null);
    const res = await uploadBesideMallFile('kyc-documents', 'passport', file);
    setUploadingPassport(false);
    if (res.ok) {
      setPassportName(file.name);
      setPassportPhotoUrl(res.path || null);
    } else {
      setError(res.error || 'Passport photo upload failed.');
    }
    e.target.value = '';
  };

  const commitOnboarding = async (includeOptional: boolean) => {
    if (!validateStep1()) {
      setStep(1);
      return;
    }

    if (!accountType) return;

    if (
      includeOptional &&
      accountType !== 'individual' &&
      step === 3 &&
      !businessName.trim()
    ) {
      setError(
        accountType === 'farmer'
          ? 'Enter your farm or cooperative name (or click Skip to set up later).'
          : 'Enter your business or store name (or click Skip to set up later).'
      );
      return;
    }

    setSaving(true);
    setError(null);

    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error: rpcErr } = await supabase.rpc('complete_user_onboarding', {
          p_role_type: accountType,
          p_phone: phone.trim(),
          p_full_name: includeOptional ? fullName.trim() || null : null,
          p_state: includeOptional ? stateName.trim() || null : null,
          p_city: includeOptional ? city.trim() || null : null,
          p_street_address: includeOptional ? streetAddress.trim() || null : null,
          p_business_name:
            includeOptional && accountType !== 'individual'
              ? businessName.trim() || null
              : null,
          p_business_address:
            includeOptional && accountType !== 'individual'
              ? businessAddress.trim() || null
              : null,
          p_cac_or_nin:
            includeOptional && accountType !== 'individual' ? cacOrNin.trim() || null : null,
          p_harvest_schedule:
            includeOptional && accountType === 'farmer'
              ? harvestSchedule.trim() || null
              : null,
          p_cac_document_url:
            includeOptional && accountType !== 'individual' ? cacDocUrl : null,
          p_passport_photo_url:
            includeOptional && accountType !== 'individual' ? passportPhotoUrl : null,
        });
        if (rpcErr) throw rpcErr;

        await refreshAccountData();

        const appId = (data as { application_id?: string | null } | null)?.application_id ?? null;
        if (appId) {
          setSubmittedAppId(appId);
          setSaving(false);
          return;
        }
      }
      setSaving(false);
      navigate('/account', { replace: true });
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : 'Unable to save onboarding details.');
    }
  };

  if (loading || (user && !accountLoaded)) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <StateBlock mode="loading" title="Preparing your account setup" />
      </div>
    );
  }

  if (submittedAppId) {
    return (
      <div className="mx-auto max-w-lg px-4 py-14 sm:px-6">
        <div className="rounded-xl border border-line bg-surface p-6 text-center shadow-card sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-soft text-emerald">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-ink">Partner Application Submitted</h1>
          <p className="mt-2 text-sm text-ink-muted">
            Your <strong className="text-ink">{businessName}</strong> application has been queued
            for BesideMall verification. Once approved, your branded storefront &amp; portal will
            unlock automatically in your account menu.
          </p>
          <p className="font-mono-tabular mt-3 text-xs text-ink-muted">
            Ref: {submittedAppId.slice(0, 8).toUpperCase()}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to="/account">
              <Button>Open My Account</Button>
            </Link>
            <Link to="/catalog">
              <Button variant="secondary">Browse Live Market</Button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="flex items-center justify-between">
          <BrandLogo size="sm" />
          <span className="text-xs font-medium text-ink-muted">
            Step {step} of {totalSteps}
          </span>
        </div>

        {/* Dynamic Progress Bar */}
        <div
          className={`mt-4 grid gap-2 ${totalSteps === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}
          aria-label="Onboarding progress"
        >
          {Array.from({ length: totalSteps }, (_, i) => i + 1).map((idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-colors ${
                idx <= step ? 'bg-brand' : 'bg-surface-subtle'
              }`}
            />
          ))}
        </div>

        {/* STAGE 1: Role + Phone */}
        {step === 1 && (
          <div className="mt-6 space-y-5">
            <div>
              <h1 className="text-xl font-bold text-ink">Quick Account Setup</h1>
              <p className="mt-1 text-sm text-ink-muted">
                {user?.email ? `Signed in as ${user.email}. ` : ''}
                Choose how you want to use BesideMall and add your phone number.
              </p>
            </div>

            <div className="space-y-2.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Account Type (Required)
              </label>
              {ROLE_OPTIONS.map(({ value, title, desc, badge, Icon }) => {
                const selected = accountType === value;
                return (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setAccountType(value)}
                    className={`flex w-full items-start gap-3 rounded-brand border p-3.5 text-left transition-colors ${
                      selected
                        ? 'border-brand bg-emerald-soft/60'
                        : 'border-line bg-surface-soft hover:border-line-strong'
                    }`}
                  >
                    <Icon
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        selected ? 'text-brand' : 'text-ink-muted'
                      }`}
                    />
                    <div className="flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-ink">{title}</span>
                        <span className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
                          {badge}
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs text-ink-muted">{desc}</div>
                    </div>
                    {selected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand" />}
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="onb-phone"
                className="block text-xs font-semibold uppercase tracking-wider text-ink-muted"
              >
                Direct Phone / WhatsApp Number (Required)
              </label>
              <input
                id="onb-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="e.g. 08031234567"
                className="font-mono-tabular mt-1.5 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
              />
              <p className="mt-1 text-[11px] text-ink-muted">
                Used for delivery handoff PINs, dispatch coordination, and order alerts.
              </p>
            </div>

            {error && <p className="text-xs font-medium text-danger">{error}</p>}

            <div className="flex items-center justify-between gap-3 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                loading={saving}
                onClick={() => void commitOnboarding(false)}
              >
                Skip optional steps
              </Button>
              <Button
                type="button"
                onClick={() => {
                  if (validateStep1()) setStep(2);
                }}
              >
                <span>Continue</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {/* STAGE 2: Contact & Default Delivery Location */}
        {step === 2 && (
          <div className="mt-6 space-y-4">
            <div>
              <h1 className="text-xl font-bold text-ink">
                {accountType === 'individual'
                  ? 'Your Name & Delivery Location'
                  : 'Primary Contact & Hub Location'}
              </h1>
              <p className="mt-1 text-xs text-ink-muted">
                Prefills checkout addresses and delivery zones automatically. You can update this
                anytime in your account.
              </p>
            </div>

            <div>
              <label htmlFor="onb-name" className="block text-xs font-semibold text-ink-muted">
                Full Name
              </label>
              <input
                id="onb-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Chinedu Okafor"
                className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="onb-state" className="block text-xs font-semibold text-ink-muted">
                  State
                </label>
                <select
                  id="onb-state"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2.5 text-sm text-ink"
                >
                  {ALL_NIGERIA_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="onb-city" className="block text-xs font-semibold text-ink-muted">
                  City / LGA
                </label>
                <input
                  id="onb-city"
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Yaba, Wuse II, Ikeja"
                  className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
                />
              </div>
            </div>

            <div>
              <label htmlFor="onb-street" className="block text-xs font-semibold text-ink-muted">
                Street Address &amp; Landmark (Optional)
              </label>
              <input
                id="onb-street"
                type="text"
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
                placeholder="House / shop number, street, nearest bus stop"
                className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
              />
            </div>

            {error && <p className="text-xs font-medium text-danger">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep(1)}>
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </Button>
              {accountType === 'individual' ? (
                <Button
                  type="button"
                  size="sm"
                  loading={saving}
                  onClick={() => void commitOnboarding(true)}
                >
                  {fullName.trim() || city.trim() ? 'Save & Open Account' : 'Skip & Open Account'}
                </Button>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={saving}
                    onClick={() => void commitOnboarding(false)}
                  >
                    Finish Later
                  </Button>
                  <Button type="button" size="sm" onClick={() => setStep(3)}>
                    <span>Business Details</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STAGE 3: Business / Storefront / Farm Details */}
        {step === 3 && accountType && accountType !== 'individual' && (
          <div className="mt-6 space-y-4">
            <div>
              <h1 className="text-xl font-bold text-ink">
                {accountType === 'farmer'
                  ? 'Farm & Harvest Details'
                  : accountType === 'restaurant'
                    ? 'Kitchen / Restaurant Details'
                    : 'Storefront & Market Details'}
              </h1>
              <p className="mt-1 text-xs text-ink-muted">
                Submitted directly to BesideMall vetting. Once approved, you can upload your store
                logo, cover banner, and share your custom store link.
              </p>
            </div>

            <div>
              <label htmlFor="onb-biz" className="block text-xs font-semibold text-ink-muted">
                {accountType === 'farmer'
                  ? 'Farm or Cooperative Name'
                  : accountType === 'restaurant'
                    ? 'Restaurant / Catering Brand Name'
                    : 'Business / Stall Name'}
              </label>
              <input
                id="onb-biz"
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder={
                  accountType === 'farmer'
                    ? 'e.g. Benue Valley Agro Cooperative'
                    : accountType === 'restaurant'
                      ? 'e.g. Mama Put Kitchen Yaba'
                      : 'e.g. Ogun Staples Wholesale Depot'
                }
                className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
              />
            </div>

            <div>
              <label htmlFor="onb-biz-addr" className="block text-xs font-semibold text-ink-muted">
                Pickup / Stall / Farm Address
              </label>
              <input
                id="onb-biz-addr"
                type="text"
                value={businessAddress}
                onChange={(e) => setBusinessAddress(e.target.value)}
                placeholder="Market plaza, warehouse line, or farm gate address"
                className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3.5 py-2.5 text-sm text-ink"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="onb-cac" className="block text-xs font-semibold text-ink-muted">
                  CAC RC / NIN Ref (Optional)
                </label>
                <input
                  id="onb-cac"
                  type="text"
                  value={cacOrNin}
                  onChange={(e) => setCacOrNin(e.target.value)}
                  placeholder="RC-XXXXXXX or NIN"
                  className="font-mono-tabular mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-sm text-ink"
                />
              </div>

              {accountType === 'farmer' && (
                <div>
                  <label
                    htmlFor="onb-harvest"
                    className="block text-xs font-semibold text-ink-muted"
                  >
                    Harvest Schedule (Optional)
                  </label>
                  <input
                    id="onb-harvest"
                    type="text"
                    value={harvestSchedule}
                    onChange={(e) => setHarvestSchedule(e.target.value)}
                    placeholder="e.g. Weekly Fridays"
                    className="mt-1 w-full rounded-brand border border-line-strong bg-surface-soft px-3 py-2 text-sm text-ink"
                  />
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-dashed border-line-strong bg-surface-soft p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {kycDocName
                      ? `CAC: ${kycDocName}`
                      : 'CAC Certificate (PDF/JPG/PNG)'}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-brand">
                    <Upload className="h-3.5 w-3.5 text-brand" />
                    <span>{uploadingDoc ? 'Uploading...' : 'Upload CAC'}</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={handleDocUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="rounded-lg border border-dashed border-line-strong bg-surface-soft p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-ink-muted">
                    {passportName
                      ? `Passport: ${passportName}`
                      : 'Passport Photograph (JPG/PNG)'}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-brand">
                    <Upload className="h-3.5 w-3.5 text-brand" />
                    <span>{uploadingPassport ? 'Uploading...' : 'Upload Photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePassportUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>
            <p className="text-[11px] text-ink-muted">
              You can also upload or update your CAC document and passport photograph later inside Profile Settings.
            </p>

            {error && <p className="text-xs font-medium text-danger">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setStep(2)}>
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  loading={saving}
                  onClick={() => void commitOnboarding(false)}
                >
                  Skip for Now
                </Button>
                <Button
                  type="button"
                  size="sm"
                  loading={saving}
                  onClick={() => void commitOnboarding(true)}
                >
                  Submit Application
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
