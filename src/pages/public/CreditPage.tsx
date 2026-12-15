import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Landmark,
  ShieldCheck,
  Sprout,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useCredit } from '../../context/CreditContext.tsx';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import {
  calculateBusinessLoanQuote,
  getMaxCreditLimitKobo,
  type BusinessCreditType,
} from '../../lib/credit.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { Button } from '../../components/ui/Button.tsx';
import {
  useAcceptCreditOffer,
  useMyCreditApplications,
  useSubmitCreditApplication,
} from '../../hooks/useFinance.ts';

const STEP_LABELS = ['Business', 'Identity', 'Bank', 'Guarantor', 'Review'] as const;

const STATUS_TIMELINE = [
  'submitted',
  'under_review',
  'partner_submitted',
  'approved',
  'disbursed',
  'repaying',
  'repaid',
];

export const CreditPage: React.FC = () => {
  const { user, profile } = useAuth();
  const { creditSettings } = useCredit();
  const { data: myApps = [] } = useMyCreditApplications(Boolean(user));
  const submitApp = useSubmitCreditApplication();
  const acceptOffer = useAcceptCreditOffer();

  const [step, setStep] = useState<number>(1);
  const [businessType, setBusinessType] = useState<BusinessCreditType>('trader');
  const [amountNaira, setAmountNaira] = useState<number>(250_000);
  const [tenureDays, setTenureDays] = useState<number>(60);

  // Step 1: Business
  const [businessName, setBusinessName] = useState(profile?.business_name ?? '');
  const [monthlyRevNaira, setMonthlyRevNaira] = useState('1200000');
  const [purpose, setPurpose] = useState('');
  const [stateName, setStateName] = useState(profile?.default_state ?? 'Lagos');

  // Step 2: Identity
  const [applicantName, setApplicantName] = useState(profile?.full_name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [cacOrNinRef, setCacOrNinRef] = useState('');
  const [bvnLast4, setBvnLast4] = useState('');

  // Step 3: Bank
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');

  // Step 4: Guarantor
  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');

  // Step 5: NDPA Consent & Submit
  const [ndpaConsent, setNdpaConsent] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [offerNotice, setOfferNotice] = useState<string | null>(null);

  const maxLimitKobo = getMaxCreditLimitKobo(businessType, creditSettings);
  const minLimitNaira = Math.round(creditSettings.minLoanKobo / 100);
  const maxLimitNaira = Math.round(maxLimitKobo / 100);
  const clampedNaira = Math.min(Math.max(amountNaira, minLimitNaira), maxLimitNaira);

  const indicativeQuote = useMemo(
    () =>
      calculateBusinessLoanQuote(
        clampedNaira * 100,
        tenureDays,
        creditSettings.defaultMonthlyInterestPct,
        creditSettings.originationFeePct
      ),
    [clampedNaira, tenureDays, creditSettings.defaultMonthlyInterestPct, creditSettings.originationFeePct]
  );

  const validateCurrentStep = (): boolean => {
    setStepError(null);
    if (step === 1) {
      if (businessName.trim().length < 2) {
        setStepError('Enter your registered business, farm, or kitchen name.');
        return false;
      }
      if (purpose.trim().length < 5) {
        setStepError('Briefly describe how you will use the trade financing.');
        return false;
      }
    } else if (step === 2) {
      if (applicantName.trim().length < 2 || !email.includes('@') || phone.trim().length < 7) {
        setStepError('Complete your full name, email, and phone number.');
        return false;
      }
      if (cacOrNinRef.trim().length < 4 || bvnLast4.replace(/\D/g, '').length !== 4) {
        setStepError('Enter your CAC/NIN reference and the last 4 digits of your BVN.');
        return false;
      }
    } else if (step === 3) {
      if (bankName.trim().length < 2 || accountName.trim().length < 2) {
        setStepError('Enter your settlement bank name and account name.');
        return false;
      }
      if (accountNumber.replace(/\D/g, '').length !== 10) {
        setStepError('Settlement NUBAN must be exactly 10 digits.');
        return false;
      }
    } else if (step === 4) {
      if (guarantorName.trim().length < 2 || guarantorPhone.trim().length < 7) {
        setStepError('Provide a valid guarantor full name and phone number.');
        return false;
      }
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ndpaConsent) {
      setStepError(
        `Please confirm NDPA data-sharing consent with ${creditSettings.partnerLenderName}.`
      );
      return;
    }
    setStepError(null);
    try {
      const res = await submitApp.mutateAsync({
        businessType,
        businessName: businessName.trim(),
        applicantName: applicantName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        state: stateName,
        cacOrNinRef: cacOrNinRef.trim(),
        bvnLast4: bvnLast4.replace(/\D/g, '').slice(0, 4),
        monthlyRevenueKobo: Math.max(0, Math.round(Number(monthlyRevNaira) || 0)) * 100,
        purpose: purpose.trim(),
        guarantorName: guarantorName.trim(),
        guarantorPhone: guarantorPhone.trim(),
        bankName: bankName.trim(),
        accountName: accountName.trim(),
        accountNumber: accountNumber.replace(/\D/g, '').slice(0, 10),
        requestedAmountKobo: clampedNaira * 100,
        tenureDays,
        ndpaConsent: true,
      });
      setSubmittedRef(res.reference_code);
    } catch (err) {
      setStepError(
        err instanceof Error
          ? err.message
          : 'Application could not be saved. Please check your connection and retry.'
      );
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="max-w-3xl">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-soft px-3 py-1 text-xs font-semibold text-brand">
          <Landmark className="h-3.5 w-3.5" />
          BesideMall Trade &amp; Stock Finance
        </span>
        <h1 className="mt-3 text-2xl font-bold text-ink sm:text-3xl">
          Working capital for verified Restaurants, Foodstuff Traders &amp; Farmers
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-muted">
          BesideMall collects your application and shares consented verification records with{' '}
          <strong className="text-ink">{creditSettings.partnerLenderName}</strong>. All final loan
          rates, fees, disbursement, and repayment terms are decided solely by the licensed partner
          lender - never hardcoded by BesideMall.
        </p>
      </div>

      {/* My Applications & Partner Offers (Live from Server) */}
      {user && myApps.length > 0 && (
        <div className="mt-8 space-y-4">
          <h2 className="text-lg font-bold text-ink">
            Your Finance Applications &amp; Partner Offers ({myApps.length})
          </h2>
          {offerNotice && (
            <div className="rounded-xl border border-emerald/30 bg-emerald-soft px-4 py-3 text-xs font-medium text-emerald">
              {offerNotice}
            </div>
          )}
          <div className="space-y-4">
            {myApps.map((app) => {
              const activeOffer = app.offers?.find((o) => o.offer_status === 'offered');
              const currentIdx = Math.max(0, STATUS_TIMELINE.indexOf(app.status));
              return (
                <div
                  key={app.id}
                  className="rounded-2xl border border-line bg-surface p-5 shadow-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono-tabular text-xs font-bold text-brand">
                        {app.reference_code}
                      </span>
                      <h3 className="text-base font-bold text-ink">
                        {app.business_name} &middot;{' '}
                        {formatNairaFromKobo(app.approved_amount_kobo ?? app.requested_amount_kobo)}
                      </h3>
                      <p className="text-xs text-ink-muted">
                        Partner: {app.partner_lender_name} &middot; Submitted{' '}
                        {new Date(app.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="rounded-full bg-surface-soft px-3 py-1 text-xs font-semibold uppercase text-brand">
                      {app.status.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {/* Status Timeline */}
                  <div className="mt-4 grid grid-cols-4 gap-1.5 sm:grid-cols-7">
                    {STATUS_TIMELINE.map((st, idx) => (
                      <div key={st} className="text-center">
                        <div
                          className={`h-1.5 rounded-full ${
                            idx <= currentIdx ? 'bg-brand' : 'bg-surface-subtle'
                          }`}
                        />
                        <span className="mt-1 block truncate text-[10px] capitalize text-ink-muted">
                          {st.replace('_', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Partner Offer Acceptance Box (Guide 3.1 & 3.4) */}
                  {activeOffer && (
                    <div className="mt-4 rounded-xl border border-brand/30 bg-emerald-soft/40 p-4">
                      <p className="text-xs font-bold uppercase tracking-wider text-brand">
                        Official Partner Offer Ready - {activeOffer.partner_name}
                      </p>
                      <div className="mt-2 grid gap-3 text-xs sm:grid-cols-4">
                        <div>
                          <span className="text-ink-muted">You Receive (Net)</span>
                          <p className="font-mono-tabular text-sm font-bold text-ink">
                            {formatNairaFromKobo(activeOffer.net_disbursement_kobo)}
                          </p>
                        </div>
                        <div>
                          <span className="text-ink-muted">Total You Repay</span>
                          <p className="font-mono-tabular text-sm font-bold text-brand">
                            {formatNairaFromKobo(activeOffer.total_repayable_kobo)}
                          </p>
                        </div>
                        <div>
                          <span className="text-ink-muted">Partner Rate / APR</span>
                          <p className="font-mono-tabular text-sm font-semibold text-ink">
                            {activeOffer.monthly_rate_pct}%/mo ({activeOffer.interest_basis})
                            {activeOffer.effective_apr_pct
                              ? ` · ${activeOffer.effective_apr_pct}% APR`
                              : ''}
                          </p>
                        </div>
                        <div>
                          <span className="text-ink-muted">Late Terms</span>
                          <p className="font-medium text-ink">{activeOffer.late_penalty_terms}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex justify-end">
                        <Button
                          size="sm"
                          loading={acceptOffer.isPending}
                          onClick={async () => {
                            try {
                              await acceptOffer.mutateAsync(activeOffer.id);
                              setOfferNotice(
                                `Partner offer ${activeOffer.partner_reference} accepted! Your repayment schedule has been generated.`
                              );
                            } catch (err) {
                              setOfferNotice(
                                err instanceof Error ? err.message : 'Unable to accept offer.'
                              );
                            }
                          }}
                        >
                          Accept Partner Offer Terms
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main 5-Step Application Stepper + Indicative Estimator */}
      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        {/* Left: 5-Step Stepper Form */}
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-card lg:col-span-7 sm:p-7">
          {!user ? (
            <div className="py-8 text-center">
              <Landmark className="mx-auto h-10 w-10 text-brand" />
              <h2 className="mt-3 text-lg font-bold text-ink">Sign in to apply for Finance</h2>
              <p className="mt-1.5 text-sm text-ink-muted">
                Verify your email first so your application and partner offers are linked securely
                to your BesideMall account.
              </p>
              <Link to="/auth?next=%2Ffinance" className="mt-5 inline-block">
                <Button>Sign In with Email Code</Button>
              </Link>
            </div>
          ) : submittedRef ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald" />
              <h2 className="mt-3 text-xl font-bold text-ink">Application Stored Securely</h2>
              <p className="mt-1.5 text-sm text-ink-muted">
                Reference <strong className="font-mono-tabular text-brand">{submittedRef}</strong>{' '}
                has been saved and queued for review with{' '}
                <strong className="text-ink">{creditSettings.partnerLenderName}</strong>. Any
                official partner offer will appear above for your review before disbursement.
              </p>
              <div className="mt-6">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSubmittedRef(null);
                    setStep(1);
                  }}
                >
                  Start Another Application
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Stepper Progress */}
              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
                  <span>
                    Step {step} of {STEP_LABELS.length}:{' '}
                    <strong className="text-ink">{STEP_LABELS[step - 1]}</strong>
                  </span>
                </div>
                <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                  {STEP_LABELS.map((label, idx) => (
                    <div
                      key={label}
                      className={`h-1.5 rounded-full transition-colors ${
                        idx + 1 <= step ? 'bg-brand' : 'bg-surface-subtle'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* STEP 1: Business & Requested Amount */}
              {step === 1 && (
                <div className="space-y-4">
                  <div>
                    <span className="block text-xs font-semibold text-ink">Business Category</span>
                    <div className="mt-2 grid grid-cols-3 gap-2.5">
                      {[
                        { id: 'trader', label: 'Trader', Icon: Store },
                        { id: 'restaurant', label: 'Restaurant', Icon: UtensilsCrossed },
                        { id: 'farmer', label: 'Farmer', Icon: Sprout },
                      ].map(({ id, label, Icon }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setBusinessType(id as BusinessCreditType)}
                          className={`flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-semibold transition ${
                            businessType === id
                              ? 'border-brand bg-emerald-soft text-brand'
                              : 'border-line bg-bg text-ink-muted hover:text-ink'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          <span>{label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="fin-amount" className="font-semibold text-ink">
                        Requested Facility Amount
                      </label>
                      <span className="font-mono-tabular text-base font-bold text-brand">
                        {formatNairaFromKobo(clampedNaira * 100)}
                      </span>
                    </div>
                    <input
                      id="fin-amount"
                      type="range"
                      min={minLimitNaira}
                      max={maxLimitNaira}
                      step={50_000}
                      value={clampedNaira}
                      onChange={(e) => setAmountNaira(Number(e.target.value))}
                      className="mt-2 w-full accent-brand"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-semibold text-ink">Preferred Tenure</span>
                    <div className="mt-1.5 grid grid-cols-3 gap-2">
                      {creditSettings.allowedTenuresDays.map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setTenureDays(d)}
                          className={`h-10 rounded-lg border text-xs font-semibold transition ${
                            tenureDays === d
                              ? 'border-brand bg-brand text-brand-ink'
                              : 'border-line-strong bg-bg text-ink hover:bg-surface-soft'
                          }`}
                        >
                          {d} Days
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="fin-biz" className="block text-xs font-semibold text-ink">
                        Business / Farm Name
                      </label>
                      <input
                        id="fin-biz"
                        type="text"
                        required
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="fin-rev" className="block text-xs font-semibold text-ink">
                        Avg. Monthly Sales (₦)
                      </label>
                      <input
                        id="fin-rev"
                        type="number"
                        min={0}
                        value={monthlyRevNaira}
                        onChange={(e) => setMonthlyRevNaira(e.target.value)}
                        className="font-mono-tabular mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="fin-state" className="block text-xs font-semibold text-ink">
                        Operating State
                      </label>
                      <select
                        id="fin-state"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      >
                        {ALL_NIGERIA_STATES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="fin-purpose" className="block text-xs font-semibold text-ink">
                        Purpose of Stock Finance
                      </label>
                      <input
                        id="fin-purpose"
                        type="text"
                        required
                        value={purpose}
                        onChange={(e) => setPurpose(e.target.value)}
                        placeholder="e.g. Bulk 50kg rice & palm oil restock"
                        className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: Identity */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="fin-name" className="block text-xs font-semibold text-ink">
                        Applicant Full Name
                      </label>
                      <input
                        id="fin-name"
                        type="text"
                        required
                        value={applicantName}
                        onChange={(e) => setApplicantName(e.target.value)}
                        className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="fin-phone" className="block text-xs font-semibold text-ink">
                        Phone / WhatsApp
                      </label>
                      <input
                        id="fin-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="font-mono-tabular mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="fin-email" className="block text-xs font-semibold text-ink">
                      Email Address
                    </label>
                    <input
                      id="fin-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                    />
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="fin-cac" className="block text-xs font-semibold text-ink">
                        CAC RC / NIN Reference
                      </label>
                      <input
                        id="fin-cac"
                        type="text"
                        required
                        value={cacOrNinRef}
                        onChange={(e) => setCacOrNinRef(e.target.value)}
                        placeholder="RC-XXXXXXX or NIN"
                        className="font-mono-tabular mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="fin-bvn" className="block text-xs font-semibold text-ink">
                        BVN (Last 4 Digits Only)
                      </label>
                      <input
                        id="fin-bvn"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        required
                        value={bvnLast4}
                        onChange={(e) => setBvnLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="4 digits"
                        className="font-mono-tabular mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: Bank */}
              {step === 3 && (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="fin-bank" className="block text-xs font-semibold text-ink">
                      Settlement Bank Name
                    </label>
                    <input
                      id="fin-bank"
                      type="text"
                      required
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="e.g. Zenith Bank, Access Bank, GTBank"
                      className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="fin-acct-name" className="block text-xs font-semibold text-ink">
                        Account Name (Must Match Business/Applicant)
                      </label>
                      <input
                        id="fin-acct-name"
                        type="text"
                        required
                        value={accountName}
                        onChange={(e) => setAccountName(e.target.value)}
                        className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                    <div>
                      <label htmlFor="fin-nuban" className="block text-xs font-semibold text-ink">
                        10-Digit NUBAN
                      </label>
                      <input
                        id="fin-nuban"
                        type="text"
                        inputMode="numeric"
                        maxLength={10}
                        required
                        value={accountNumber}
                        onChange={(e) =>
                          setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))
                        }
                        placeholder="0123456789"
                        className="font-mono-tabular mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 4: Guarantor */}
              {step === 4 && (
                <div className="space-y-4">
                  <div>
                    <label htmlFor="fin-gname" className="block text-xs font-semibold text-ink">
                      Guarantor Full Name
                    </label>
                    <input
                      id="fin-gname"
                      type="text"
                      required
                      value={guarantorName}
                      onChange={(e) => setGuarantorName(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                    />
                  </div>
                  <div>
                    <label htmlFor="fin-gphone" className="block text-xs font-semibold text-ink">
                      Guarantor Phone Number
                    </label>
                    <input
                      id="fin-gphone"
                      type="tel"
                      required
                      value={guarantorPhone}
                      onChange={(e) => setGuarantorPhone(e.target.value)}
                      placeholder="08031234567"
                      className="font-mono-tabular mt-1 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                    />
                  </div>
                </div>
              )}

              {/* STEP 5: Review & NDPA Consent */}
              {step === 5 && (
                <div className="space-y-4">
                  <div className="rounded-xl border border-line bg-bg p-4 text-xs space-y-2">
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Business</span>
                      <strong className="text-ink">
                        {businessName} ({businessType})
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Requested Amount</span>
                      <strong className="font-mono-tabular text-brand">
                        {formatNairaFromKobo(clampedNaira * 100)} for {tenureDays} days
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Settlement Account</span>
                      <strong className="font-mono-tabular text-ink">
                        {bankName} &middot; {accountNumber}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-ink-muted">Guarantor</span>
                      <strong className="text-ink">
                        {guarantorName} ({guarantorPhone})
                      </strong>
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-brand/30 bg-emerald-soft/40 p-3.5 text-xs">
                    <input
                      type="checkbox"
                      checked={ndpaConsent}
                      onChange={(e) => setNdpaConsent(e.target.checked)}
                      className="mt-0.5 accent-brand"
                    />
                    <span className="leading-relaxed text-ink">
                      <strong>NDPA Data-Sharing Consent:</strong> I authorize BesideMall to share
                      this application and my verified BesideMall trade history with{' '}
                      <strong>{creditSettings.partnerLenderName}</strong> for underwriting. I
                      understand the partner lender sets final loan terms and I will review and
                      accept their official offer before any disbursement.
                    </span>
                  </label>
                </div>
              )}

              {stepError && (
                <div className="rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs font-medium text-danger">
                  {stepError}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
                {step > 1 ? (
                  <Button type="button" variant="secondary" onClick={() => setStep((s) => s - 1)}>
                    <ArrowLeft className="h-4 w-4" />
                    <span>Back</span>
                  </Button>
                ) : (
                  <span />
                )}

                {step < STEP_LABELS.length ? (
                  <Button
                    type="button"
                    onClick={() => {
                      if (validateCurrentStep()) setStep((s) => s + 1);
                    }}
                  >
                    <span>Continue</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : (
                  <Button type="submit" loading={submitApp.isPending} disabled={!ndpaConsent}>
                    Submit to Partner Lender
                  </Button>
                )}
              </div>
            </form>
          )}
        </div>

        {/* Right: Honest Indicative Estimator (Guide 3.4) */}
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-card lg:sticky lg:top-24">
            <span className="rounded-full bg-tint px-2.5 py-0.5 text-[11px] font-semibold text-accent">
              Estimate Only &middot; Partner Sets Final Terms
            </span>
            <h2 className="mt-2.5 text-lg font-bold text-ink">Indicative Cost Breakdown</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Based on indicative terms provided by{' '}
              <strong className="text-ink">{creditSettings.partnerLenderName}</strong>. Your actual
              partner offer may differ after underwriting.
            </p>

            <div className="mt-5 space-y-3 border-y border-line py-4 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-muted">Requested Principal</span>
                <span className="font-mono-tabular font-semibold text-ink">
                  {formatNairaFromKobo(indicativeQuote.principalKobo)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">
                  Indicative Upfront Fee ({creditSettings.originationFeePct}%)
                </span>
                <span className="font-mono-tabular text-ink">
                  -{formatNairaFromKobo(indicativeQuote.originationFeeKobo)}
                </span>
              </div>
              <div className="flex justify-between font-semibold">
                <span className="text-ink">You Receive (Est. Net)</span>
                <span className="font-mono-tabular text-emerald">
                  {formatNairaFromKobo(indicativeQuote.netDisbursementKobo)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">
                  Est. Total Cost (Interest + Fee)
                </span>
                <span className="font-mono-tabular text-ink">
                  {formatNairaFromKobo(indicativeQuote.totalCostKobo)}
                </span>
              </div>
              <div className="flex justify-between border-t border-line pt-3 text-base font-bold">
                <span className="text-ink">Total You Repay (Est.)</span>
                <span className="font-mono-tabular text-brand">
                  {formatNairaFromKobo(indicativeQuote.totalRepayableKobo)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-ink-muted">
                <span>Est. Installment ({indicativeQuote.installmentCount}x monthly)</span>
                <span className="font-mono-tabular font-semibold text-ink">
                  {formatNairaFromKobo(indicativeQuote.perInstallmentKobo)} / mo
                </span>
              </div>
              <div className="flex justify-between text-xs text-ink-muted">
                <span>Indicative Annualized Cost (APR)</span>
                <span className="font-mono-tabular font-semibold text-accent">
                  ~{indicativeQuote.effectiveAnnualizedPct}% / yr
                </span>
              </div>
            </div>

            <div className="mt-4 flex items-start gap-2 text-xs text-ink-muted">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
              <span>
                Zero hidden commitments: submitting this form does not bind you to a loan. You only
                proceed if you review and explicitly accept the partner&apos;s written offer.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
