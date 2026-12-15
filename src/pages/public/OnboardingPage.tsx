import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Scale,
  ShoppingBag,
  Sprout,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import {
  FulfillmentMode,
  OnboardingRole,
  slugifyBusinessName,
  useAdminCrm,
} from '../../context/AdminCrmContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.ts';
import { reportError } from '../../lib/telemetry.ts';
import { NDPA_CONSENT_VERSION } from '../../lib/securityUtils.ts';
import { TurnstileWidget } from '../../components/ui/TurnstileWidget.tsx';

interface RoleOption {
  id: OnboardingRole;
  title: string;
  subtitle: string;
  badge: string;
  icon: React.FC<{ className?: string }>;
  highlights: string[];
}

const ROLE_OPTIONS: RoleOption[] = [
  {
    id: 'individual',
    title: 'Individual Shopper',
    subtitle: 'For families & personal pantry buying',
    badge: 'Instant Activation',
    icon: ShoppingBag,
    highlights: [
      'Order sealed sacks or custom kilograms across 36 states + FCT',
      'Use Lock & Pay 50% upfront (7–10 day window) or split Group Pools',
      'Send price-hidden Surprise Gift Drops and Pay For Me links',
    ],
  },
  {
    id: 'restaurant',
    title: 'Restaurant / Food Business',
    subtitle: 'For kitchens, caterers, hotels & bukas',
    badge: 'B2B Verification',
    icon: UtensilsCrossed,
    highlights: [
      'Reliable weekly wholesale bags, cooking oils, and smoked protein',
      'Scheduled restock drops paired with digital-scale weight guarantee',
      'Eligible for VIP tier and extended B2B Lock & Pay payment windows',
    ],
  },
  {
    id: 'trader',
    title: 'Trader (Foodstuff Vendor)',
    subtitle: 'For market stalls, wholesalers & processors',
    badge: 'Admin Vetted Storefront',
    icon: Store,
    highlights: [
      'Your own shareable storefront URL (/store/your-shop-name)',
      'Submit catalog price updates to Owner review anytime grain costs shift',
      'Escrow protection plus automatic Wave-1 dispatch rider matching',
    ],
  },
  {
    id: 'farmer',
    title: 'Farmer / Farm-Gate Producer',
    subtitle: 'For growers & agro cooperatives',
    badge: 'Farm-Gate Track',
    icon: Sprout,
    highlights: [
      'List seasonal harvests cleanly for neighborhood Group Pools & Pre-orders',
      'Farmer-tier platform commission (customizable per farm) plus Hub Drop-Off or Farm-Gate Pickup',
      'Guaranteed digital-scale weigh-in transparency for every crate or sack',
    ],
  },
];

export const OnboardingPage: React.FC = () => {
  const { submitOnboardingApplication } = useAdminCrm();
  const { platformSettings } = useSettings();
  const { user, sendEmailOtp, verifyEmailOtp } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramRole = searchParams.get('role') as OnboardingRole | null;

  const [role, setRole] = useState<OnboardingRole>(
    paramRole && ['individual', 'restaurant', 'trader', 'farmer'].includes(paramRole)
      ? paramRole
      : 'individual'
  );

  useEffect(() => {
    if (
      paramRole &&
      ['individual', 'restaurant', 'trader', 'farmer'].includes(paramRole) &&
      paramRole !== role
    ) {
      setRole(paramRole);
    }
  }, [paramRole, role]);

  const [applicantName, setApplicantName] = useState('');
  const [businessOrFarmName, setBusinessOrFarmName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [state, setState] = useState('Lagos');
  const [lgaOrMarket, setLgaOrMarket] = useState('');
  const [primaryItems, setPrimaryItems] = useState('');
  const [cycleOrVolume, setCycleOrVolume] = useState('');
  const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentMode>('auto_dispatch');
  const [hasDigitalScale, setHasDigitalScale] = useState(true);
  const [payoutBankName, setPayoutBankName] = useState('');
  const [payoutAccountNumber, setPayoutAccountNumber] = useState('');
  const [idOrCacRef, setIdOrCacRef] = useState('');
  const [ndpaConsentAccepted, setNdpaConsentAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [otpStep, setOtpStep] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [submissionResult, setSubmissionResult] = useState<{
    status: 'active_now' | 'pending_review';
    proposedSlug?: string;
    message: string;
    role: OnboardingRole;
  } | null>(null);

  useEffect(() => {
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [user?.email, email]);

  const selectedOption = ROLE_OPTIONS.find((r) => r.id === role) ?? ROLE_OPTIONS[0];

  const handleSelectRole = (nextRole: OnboardingRole) => {
    setRole(nextRole);
    setSubmissionResult(null);
    setOtpStep(false);
    setOtpCode('');
    setOtpError(null);
    setSearchParams({ role: nextRole });
    if (nextRole === 'farmer') setFulfillmentMode('hub_dropoff');
    else if (nextRole === 'trader') setFulfillmentMode('auto_dispatch');
    else setFulfillmentMode('buyer_delivery');
  };

  const finalizeOnboarding = async (verifiedUserId: string | null) => {
    if (isSupabaseConfigured && supabase && verifiedUserId) {
      const { error: profileErr } = await supabase
        .from('profiles')
        .update({
          full_name: applicantName.trim(),
          phone: phone.trim(),
          default_state: state,
          default_city: lgaOrMarket.trim() || state,
        })
        .eq('id', verifiedUserId);

      if (profileErr) {
        reportError(profileErr, { area: 'onboarding', action: 'sync_profile' });
      }
    }

    const res = submitOnboardingApplication({
      roleType: role,
      applicantName,
      businessOrFarmName:
        role === 'individual' ? applicantName : businessOrFarmName || applicantName,
      email,
      phone,
      state,
      lgaOrMarket: lgaOrMarket || `${state} Metro`,
      primaryItems:
        primaryItems ||
        (role === 'individual'
          ? 'Family pantry foodstuff & cooking oils'
          : 'Rice, beans, garri & fresh produce'),
      cycleOrVolume:
        cycleOrVolume ||
        (role === 'farmer'
          ? 'Weekly harvest cycle'
          : role === 'restaurant'
          ? 'Weekly kitchen restock'
          : 'Daily dispatch ready'),
      fulfillmentMode,
      hasDigitalScale: role === 'trader' || role === 'farmer' ? hasDigitalScale : false,
      payoutBankName,
      payoutAccountNumber,
      idOrCacRef,
      userId: verifiedUserId,
      ndpaConsentAccepted,
      ndpaConsentVersion: NDPA_CONSENT_VERSION,
    });

    setOtpStep(false);
    setOtpCode('');
    setOtpError(null);
    setSubmissionResult({ ...res, role });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError(null);

    if (!isSupabaseConfigured || user) {
      await finalizeOnboarding(user?.id ?? null);
      return;
    }

    setOtpBusy(true);
    const err = await sendEmailOtp(email, turnstileToken);
    setOtpBusy(false);

    if (err) {
      setOtpError(err);
      setTurnstileResetKey((k) => k + 1);
      return;
    }

    setOtpStep(true);
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtpError(null);
    setOtpBusy(true);
    const err = await verifyEmailOtp(email, otpCode);
    if (err) {
      setOtpBusy(false);
      setOtpError(err);
      return;
    }

    let verifiedUserId: string | null = user?.id ?? null;
    if (supabase) {
      const { data } = await supabase.auth.getUser();
      verifiedUserId = data.user?.id ?? verifiedUserId;
    }

    await finalizeOnboarding(verifiedUserId);
    setOtpBusy(false);
  };

  const previewSlug = slugifyBusinessName(businessOrFarmName || applicantName || 'your-store');
  const isSellerTrack = role === 'trader' || role === 'farmer';

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand">
          Join BesideMall Marketplace
        </p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
          Onboard as a Shopper, Restaurant, Trader, or Farmer
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-muted">
          Choose the account role that matches how you buy or supply foodstuff on BesideMall.
          Individual pantry shoppers activate immediately; Restaurants, Traders, and Farmers pass a
          fast verification check to protect kg weight accuracy and Escrow trust.
        </p>
      </div>

      {/* 4-Role Cards */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {ROLE_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = role === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectRole(opt.id)}
              className={`flex flex-col rounded-2xl border p-5 text-left transition-all ${
                active
                  ? 'border-brand bg-brand/5 ring-2 ring-brand/20 shadow-soft'
                  : 'border-line bg-surface hover:border-line-strong'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${
                    active ? 'bg-brand text-white' : 'bg-surface-alt text-brand'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    opt.id === 'individual'
                      ? 'bg-success/15 text-success'
                      : 'bg-surface-alt text-ink-muted'
                  }`}
                >
                  {opt.badge}
                </span>
              </div>
              <h2 className="mt-4 text-base font-bold text-ink">{opt.title}</h2>
              <p className="mt-1 text-xs text-ink-muted">{opt.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Main 2-Column Intake Layout */}
      <div className="mt-8 grid gap-8 lg:grid-cols-[1.4fr_1fr] lg:items-start">
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft sm:p-7">
          {submissionResult ? (
            <div className="space-y-5">
              <div className="flex items-start gap-3 rounded-xl border border-success/30 bg-success/10 p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
                <div>
                  <h3 className="text-base font-bold text-ink">
                    {submissionResult.status === 'active_now'
                      ? 'Shopper Account Activated'
                      : 'Application Submitted for Verification'}
                  </h3>
                  <p className="mt-1 text-sm text-ink-muted">{submissionResult.message}</p>
                </div>
              </div>

              {submissionResult.proposedSlug && (
                <div className="rounded-xl border border-line bg-bg p-4 text-xs">
                  <p className="font-semibold text-ink">Reserved Storefront Link Preview</p>
                  <p className="mt-1 text-brand font-semibold">
                    https://besidemall.com/store/{submissionResult.proposedSlug}
                  </p>
                  <p className="mt-1 text-ink-muted">
                    Goes live automatically once our CRM Operations Desk approves your application.
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                {submissionResult.role === 'individual' || submissionResult.role === 'restaurant' ? (
                  <>
                    <Link
                      to="/catalog"
                      className="inline-flex items-center gap-2 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
                    >
                      Browse Foodstuff Catalog
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      to="/group"
                      className="inline-flex items-center gap-2 rounded-brand border border-line bg-bg px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-alt"
                    >
                      Join Active Group Pools
                    </Link>
                  </>
                ) : (
                  <>
                    <Link
                      to="/vendor"
                      className="inline-flex items-center gap-2 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
                    >
                      Preview Vendor Portal
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                    <Link
                      to="/admin/crm"
                      className="inline-flex items-center gap-2 rounded-brand border border-line bg-bg px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-alt"
                    >
                      View in Admin Review Queue
                    </Link>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setSubmissionResult(null)}
                  className="rounded-brand border border-line px-4 py-2.5 text-xs font-medium text-ink-muted hover:text-ink"
                >
                  Submit Another Role
                </button>
              </div>
            </div>
          ) : otpStep ? (
            <form onSubmit={handleVerifyOtp} className="space-y-4 text-sm">
              <div className="border-b border-line pb-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-brand">
                  Step 2 of 2 · Email Verification
                </p>
                <h2 className="mt-1 text-lg font-bold text-ink">
                  Verify Your Email (6-Digit Code)
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  We sent a 6-digit verification code to <strong className="text-ink">{email}</strong>.
                  Enter it below to create your BesideMall account and{' '}
                  {role === 'individual'
                    ? 'activate shopping immediately.'
                    : `submit your ${selectedOption.title} application.`}
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">
                  6-Digit Verification Code *
                </label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  inputMode="numeric"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="Enter 6-digit code"
                  className="tabular-naira w-full rounded-brand border border-line bg-bg px-3.5 py-2.5 text-center text-base tracking-widest text-ink focus:border-brand focus:outline-none"
                />
              </div>

              {otpError && (
                <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600">
                  {otpError}
                </p>
              )}

              <div className="flex flex-wrap gap-3">
                <button
                  type="submit"
                  disabled={otpBusy || otpCode.trim().length < 6}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-brand bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
                >
                  {otpBusy ? 'Verifying...' : 'Verify & Complete Onboarding'}
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOtpStep(false);
                    setOtpCode('');
                    setOtpError(null);
                  }}
                  className="rounded-brand border border-line px-4 py-3 text-xs font-medium text-ink-muted hover:text-ink"
                >
                  Back to edit details
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5 text-sm">
              <div className="border-b border-line pb-4">
                <h2 className="text-lg font-bold text-ink">{selectedOption.title} Registration</h2>
                <p className="mt-0.5 text-xs text-ink-muted">{selectedOption.subtitle}</p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Full Name</span>
                  <input
                    type="text"
                    required
                    value={applicantName}
                    onChange={(e) => setApplicantName(e.target.value)}
                    placeholder="e.g., Chinedu Okorie"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                  />
                </label>

                {role !== 'individual' && (
                  <label className="block">
                    <span className="text-xs font-medium text-ink-muted">
                      {role === 'farmer'
                        ? 'Farm or Cooperative Name'
                        : role === 'restaurant'
                        ? 'Restaurant / Kitchen Name'
                        : 'Shop / Trading Business Name'}
                    </span>
                    <input
                      type="text"
                      required
                      value={businessOrFarmName}
                      onChange={(e) => setBusinessOrFarmName(e.target.value)}
                      placeholder={
                        role === 'farmer'
                          ? 'e.g., Oche Agro Farms'
                          : role === 'restaurant'
                          ? 'e.g., Buka House Kitchen'
                          : 'e.g., Dawanau Select Grains'
                      }
                      className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                    />
                  </label>
                )}

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Email Address</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">WhatsApp / Phone</span>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+234 803 000 0000"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">State</span>
                  <select
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                  >
                    {ALL_NIGERIA_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">
                    {role === 'farmer'
                      ? 'LGA / Farm Belt Location'
                      : role === 'trader'
                      ? 'Market Name / Warehouse Area'
                      : 'Delivery Area / Estate'}
                  </span>
                  <input
                    type="text"
                    required
                    value={lgaOrMarket}
                    onChange={(e) => setLgaOrMarket(e.target.value)}
                    placeholder={
                      role === 'farmer'
                        ? 'e.g., Gboko East'
                        : role === 'trader'
                        ? 'e.g., Mile 12 Market'
                        : 'e.g., Lekki Phase 1'
                    }
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                  />
                </label>
              </div>

              {role !== 'individual' && (
                <>
                  <label className="block">
                    <span className="text-xs font-medium text-ink-muted">
                      {role === 'restaurant'
                        ? 'Core Pantry Staples Ordered Weekly'
                        : 'Primary Foodstuff Items & Packaging Sizes (kg / litres)'}
                    </span>
                    <input
                      type="text"
                      required
                      value={primaryItems}
                      onChange={(e) => setPrimaryItems(e.target.value)}
                      placeholder="e.g., 25kg Ofada rice, 5kg sealed garri pouches, 25L palm oil"
                      className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                    />
                  </label>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-medium text-ink-muted">
                        {role === 'farmer'
                          ? 'Harvest & Dispatch Schedule'
                          : role === 'restaurant'
                          ? 'Preferred Restock Frequency'
                          : 'Fulfillment Readiness'}
                      </span>
                      <input
                        type="text"
                        value={cycleOrVolume}
                        onChange={(e) => setCycleOrVolume(e.target.value)}
                        placeholder={
                          role === 'farmer'
                            ? 'e.g., Mondays & Thursdays'
                            : role === 'restaurant'
                            ? 'e.g., Weekly (~₦400k)'
                            : 'e.g., Same-day prep before 3pm'
                        }
                        className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                      />
                    </label>

                    {isSellerTrack && (
                      <label className="block">
                        <span className="text-xs font-medium text-ink-muted">
                          Pickup / Handoff Method
                        </span>
                        <select
                          value={fulfillmentMode}
                          onChange={(e) => setFulfillmentMode(e.target.value as FulfillmentMode)}
                          className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                        >
                          <option value="auto_dispatch">
                            BesideMall Wave-1 Auto-Dispatch Pickup
                          </option>
                          <option value="hub_dropoff">Drop at Nearest BesideMall State Hub</option>
                          <option value="farm_gate_pickup">
                            Scheduled Farm-Gate Bulk Collection
                          </option>
                        </select>
                      </label>
                    )}

                    <label className="block">
                      <span className="text-xs font-medium text-ink-muted">
                        NIN or CAC Reference
                      </span>
                      <input
                        type="text"
                        required
                        value={idOrCacRef}
                        onChange={(e) => setIdOrCacRef(e.target.value)}
                        placeholder="e.g., CAC-BN-441092 or NIN ref"
                        className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 text-ink"
                      />
                    </label>

                    {isSellerTrack && (
                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="block">
                          <span className="text-xs font-medium text-ink-muted">Payout Bank</span>
                          <input
                            type="text"
                            required
                            value={payoutBankName}
                            onChange={(e) => setPayoutBankName(e.target.value)}
                            placeholder="e.g., GTBank"
                            className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-ink"
                          />
                        </label>
                        <label className="block">
                          <span className="text-xs font-medium text-ink-muted">Account No.</span>
                          <input
                            type="text"
                            required
                            maxLength={10}
                            value={payoutAccountNumber}
                            onChange={(e) => setPayoutAccountNumber(e.target.value)}
                            placeholder="0123456789"
                            className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2.5 text-ink"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {isSellerTrack && (
                    <label className="flex items-start gap-2.5 rounded-xl border border-line bg-bg p-3.5 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={hasDigitalScale}
                        onChange={(e) => setHasDigitalScale(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        I pack clean sealed food items and confirm my stall/farm can record digital
                        kg scale weights plus pre-dispatch photos before rider handoff.
                      </span>
                    </label>
                  )}

                  {isSellerTrack && (
                    <div className="rounded-xl border border-line bg-surface-alt/40 px-3.5 py-2.5 text-xs text-ink-muted">
                      Preview storefront link upon approval:{' '}
                      <strong className="text-brand">besidemall.com/store/{previewSlug}</strong>
                    </div>
                  )}
                </>
              )}

              <TurnstileWidget
                action="partner_onboarding"
                resetKey={turnstileResetKey}
                onVerify={setTurnstileToken}
              />

              {otpError && (
                <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs font-medium text-red-600">
                  {otpError}
                </p>
              )}

              <label className="flex items-start gap-2.5 rounded-xl border border-line bg-bg p-3.5 text-xs text-ink-muted">
                <input
                  type="checkbox"
                  required
                  checked={ndpaConsentAccepted}
                  onChange={(e) => setNdpaConsentAccepted(e.target.checked)}
                  className="mt-0.5 accent-brand"
                />
                <span>
                  I explicitly consent (version <code>{NDPA_CONSENT_VERSION}</code>) to BesideMall
                  processing my onboarding and verification records in line with the{' '}
                  <Link to="/legal/privacy" className="font-semibold text-brand hover:underline">
                    NDPA 2023 Privacy Policy
                  </Link>{' '}
                  and{' '}
                  <Link to="/legal/terms" className="font-semibold text-brand hover:underline">
                    Marketplace Terms
                  </Link>
                  .
                </span>
              </label>

              <button
                type="submit"
                disabled={!turnstileToken || !ndpaConsentAccepted || otpBusy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-brand bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
              >
                {otpBusy
                  ? 'Sending Verification Code...'
                  : !user && isSupabaseConfigured
                  ? role === 'individual'
                    ? 'Verify Email & Activate Shopper Account'
                    : 'Verify Email & Submit Application'
                  : role === 'individual'
                  ? 'Activate Shopper Account Now'
                  : `Submit ${selectedOption.title} Application`}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>

        {/* Right Info Column */}
        <aside className="space-y-5">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand">
              Included With {selectedOption.title}
            </p>
            <ul className="mt-4 space-y-3 text-sm text-ink-muted">
              {selectedOption.highlights.map((item, idx) => {
                let rendered = item;
                if (role === 'farmer' && idx === 1) {
                  rendered = `Current ${platformSettings.defaultFarmerCommissionPct}% farmer-tier commission (customizable per farm) plus Hub Drop-Off or Farm-Gate Pickup`;
                } else if (role === 'trader' && idx === 2) {
                  rendered = `Current ${platformSettings.defaultTraderCommissionPct}% trader-tier commission with Escrow protection and Wave-1 dispatch`;
                } else if (role === 'restaurant' && idx === 2) {
                  rendered = `VIP procurement support (${platformSettings.defaultRestaurantCommissionPct}% B2B service fee, customizable per account) & extended Lock & Pay`;
                }
                return (
                  <li key={item} className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                    <span>{rendered}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft text-xs text-ink-muted space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Scale className="h-4 w-4 text-brand" />
              BesideMall Quality &amp; Escrow Standard
            </div>
            <p>
              All Traders and Farmers pass Admin verification before listings go live. Every parcel
              tracks measured kg weight and photo proof prior to Escrow release.
            </p>
            <div className="flex items-center gap-2 pt-1 text-ink">
              <Building2 className="h-4 w-4 text-brand" />
              <span>Already registered?</span>
              <Link to="/auth" className="font-semibold text-brand hover:underline">
                Sign in with OTP or Google
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
