import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Calculator,
  CheckCircle2,
  Landmark,
  ShieldCheck,
  Sprout,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { useCredit } from '../../context/CreditContext.tsx';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import {
  BusinessCreditType,
  calculateBusinessLoanQuote,
  getMaxCreditLimitKobo,
} from '../../lib/credit.ts';
import {
  formatNairaFromKobo,
  parseNairaToKobo,
} from '../../lib/money.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { TurnstileWidget } from '../../components/ui/TurnstileWidget.tsx';

const BUSINESS_TYPES: Array<{
  id: BusinessCreditType;
  label: string;
  subtitle: string;
  icon: React.FC<{ className?: string }>;
}> = [
  {
    id: 'restaurant',
    label: 'Restaurant / Food Business',
    subtitle: 'Kitchens, caterers & commercial food outlets',
    icon: UtensilsCrossed,
  },
  {
    id: 'trader',
    label: 'Trader (Foodstuff Vendor)',
    subtitle: 'Market stalls, wholesalers & grain depots',
    icon: Store,
  },
  {
    id: 'farmer',
    label: 'Farmer / Agro Producer',
    subtitle: 'Crop growers, harvesters & cooperatives',
    icon: Sprout,
  },
];

export const CreditPage: React.FC = () => {
  const { creditSettings, applications, submitCreditApplication } = useCredit();

  const [businessType, setBusinessType] = useState<BusinessCreditType>('restaurant');
  const [amountNaira, setAmountNaira] = useState('500000');
  const [tenureDays, setTenureDays] = useState<number>(
    creditSettings.allowedTenuresDays[1] ?? 60
  );

  const [businessName, setBusinessName] = useState('');
  const [applicantName, setApplicantName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [state, setState] = useState('Lagos');
  const [cacOrNinRef, setCacOrNinRef] = useState('');
  const [bvnLast4, setBvnLast4] = useState('');
  const [monthlyRevenueNaira, setMonthlyRevenueNaira] = useState('');
  const [purpose, setPurpose] = useState('');
  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [kycDocPath, setKycDocPath] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);

  const maxLimitKobo = getMaxCreditLimitKobo(businessType, creditSettings);
  const rawPrincipalKobo = parseNairaToKobo(amountNaira);
  const clampedPrincipalKobo = Math.min(
    maxLimitKobo,
    Math.max(creditSettings.minLoanKobo, rawPrincipalKobo)
  );

  const quote = calculateBusinessLoanQuote(
    clampedPrincipalKobo,
    tenureDays,
    creditSettings.defaultMonthlyInterestPct,
    creditSettings.originationFeePct
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const created = submitCreditApplication({
      businessType,
      businessName,
      applicantName,
      email,
      phone,
      state,
      cacOrNinRef,
      bvnLast4,
      monthlyRevenueKobo: parseNairaToKobo(monthlyRevenueNaira),
      purpose,
      guarantorName,
      guarantorPhone,
      bankName,
      accountName,
      accountNumber,
      requestedAmountKobo: clampedPrincipalKobo,
      tenureDays,
    });
    setSubmittedRef(created.referenceCode);
  };

  if (!creditSettings.isEnabled) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <h1 className="text-2xl font-bold text-ink">BesideMall Finance is Paused</h1>
          <p className="mt-2 text-sm text-ink-muted">
            New B2B financing applications are temporarily paused by administration.
          </p>
          <Link
            to="/catalog"
            className="mt-5 inline-flex rounded-brand bg-brand px-5 py-2.5 text-xs font-semibold text-white"
          >
            Return to Storefront
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
        <div className="max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand">
            BesideMall Finance · B2B Supply &amp; Farm Working Capital
          </p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Working Capital for Restaurants, Traders &amp; Farmers
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-muted">
            Apply for working capital to scale stock, fulfill bulk Buy Together pools, or finance
            harvest logistics. Verified applications are underwritten with our licensed lending
            partner ({creditSettings.partnerLenderName}) and disbursed directly to your preferred
            business bank account.
          </p>
        </div>

        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-xs">
          <p className="font-semibold text-ink">Business Accounts Only</p>
          <p className="mt-0.5 text-ink-muted">
            Individual pantry buyers can use{' '}
            <Link to="/catalog" className="font-semibold text-brand hover:underline">
              Lock &amp; Pay 50% Deposit
            </Link>
            .
          </p>
        </div>
      </div>

      {/* Role Selector Cards */}
      <div className="mt-7 grid gap-4 md:grid-cols-3">
        {BUSINESS_TYPES.map((bt) => {
          const Icon = bt.icon;
          const active = businessType === bt.id;
          const capKobo = getMaxCreditLimitKobo(bt.id, creditSettings);
          return (
            <button
              key={bt.id}
              type="button"
              onClick={() => {
                setBusinessType(bt.id);
                setSubmittedRef(null);
              }}
              className={`rounded-2xl border p-5 text-left transition-all ${
                active
                  ? 'border-brand bg-brand/5 ring-2 ring-brand/20 shadow-soft'
                  : 'border-line bg-surface hover:border-line-strong'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${
                    active ? 'bg-brand text-white' : 'bg-surface-alt text-brand'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="tabular-naira text-xs font-semibold text-brand">
                  Up to {formatNairaFromKobo(capKobo)}
                </span>
              </div>
              <h2 className="mt-3.5 text-base font-bold text-ink">{bt.label}</h2>
              <p className="mt-1 text-xs text-ink-muted">{bt.subtitle}</p>
            </button>
          );
        })}
      </div>

      {/* Calculator + Application Form */}
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.45fr] lg:items-start">
        {/* Left: Interactive Loan Quote Calculator */}
        <aside className="space-y-5">
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft">
            <div className="flex items-center gap-2">
              <Calculator className="h-4 w-4 text-brand" />
              <h2 className="text-base font-bold text-ink">Repayment Estimator</h2>
            </div>

            <div className="mt-4 space-y-4 text-sm">
              <label className="block">
                <span className="text-xs font-medium text-ink-muted">
                  Requested Facility Amount (₦)
                </span>
                <input
                  type="number"
                  min={Math.round(creditSettings.minLoanKobo / 100)}
                  max={Math.round(maxLimitKobo / 100)}
                  step={10000}
                  value={amountNaira}
                  onChange={(e) => setAmountNaira(e.target.value)}
                  className="tabular-naira mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2.5 font-semibold text-ink"
                />
                <span className="mt-1 block text-[11px] text-ink-muted">
                  Range: {formatNairaFromKobo(creditSettings.minLoanKobo)} –{' '}
                  {formatNairaFromKobo(maxLimitKobo)}
                </span>
              </label>

              <div>
                <span className="text-xs font-medium text-ink-muted">Repayment Tenure</span>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {creditSettings.allowedTenuresDays.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setTenureDays(d)}
                      className={`rounded-xl border py-2 text-xs font-semibold ${
                        tenureDays === d
                          ? 'border-brand bg-brand text-white'
                          : 'border-line bg-bg text-ink hover:bg-surface-alt'
                      }`}
                    >
                      {d} Days
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5 rounded-xl border border-line bg-bg p-4 text-xs">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Approved Principal</span>
                  <span className="tabular-naira font-semibold text-ink">
                    {formatNairaFromKobo(quote.principalKobo)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">
                    Origination Fee ({creditSettings.originationFeePct}%)
                  </span>
                  <span className="tabular-naira font-medium text-ink">
                    -{formatNairaFromKobo(quote.originationFeeKobo)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-line pt-2">
                  <span className="font-medium text-ink">Net Disbursement to Bank</span>
                  <span className="tabular-naira font-bold text-brand">
                    {formatNairaFromKobo(quote.netDisbursementKobo)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-muted">
                    Interest ({creditSettings.defaultMonthlyInterestPct}%/mo · {quote.months}{' '}
                    mo)
                  </span>
                  <span className="tabular-naira font-medium text-ink">
                    {formatNairaFromKobo(quote.interestKobo)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-line pt-2 text-sm">
                  <span className="font-semibold text-ink">Total Repayable</span>
                  <span className="tabular-naira font-bold text-ink">
                    {formatNairaFromKobo(quote.totalRepayableKobo)}
                  </span>
                </div>
                <p className="text-[11px] text-ink-muted">
                  Est. {quote.installmentCount} monthly installment(s) of{' '}
                  <strong className="tabular-naira text-ink">
                    {formatNairaFromKobo(quote.perInstallmentKobo)}
                  </strong>{' '}
                  · Grace period: {creditSettings.graceDays} days.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft text-xs text-ink-muted space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-ink">
              <Landmark className="h-4 w-4 text-brand" />
              Third-Party Partner Disbursement
            </div>
            <p>
              Proceeds are disbursed directly to your designated corporate or business bank account
              upon partner credit approval. Repayment schedules are tracked transparently in
              BesideMall.
            </p>
            <div className="flex items-center gap-2 pt-1 text-ink">
              <ShieldCheck className="h-4 w-4 text-brand" />
              <span>Need to onboard your business first?</span>
              <Link to="/join?role=trader" className="font-semibold text-brand hover:underline">
                Register here
              </Link>
            </div>
          </div>
        </aside>

        {/* Right: B2B Application Form */}
        <div className="rounded-2xl border border-line bg-surface p-6 shadow-soft sm:p-7">
          {submittedRef ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-success/30 bg-success/10 p-4">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
                <div>
                  <h3 className="text-base font-bold text-ink">
                    Business Credit Application Submitted ({submittedRef})
                  </h3>
                  <p className="mt-1 text-sm text-ink-muted">
                    Our BesideMall Finance Desk will review your business metrics and forward the
                    file to <strong>{creditSettings.partnerLenderName}</strong> for disbursement to{' '}
                    <strong>
                      {bankName} ({accountNumber})
                    </strong>
                    .
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-3">
                <Link
                  to="/admin/credit"
                  className="inline-flex items-center gap-2 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
                >
                  Open Credit Review Desk
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={() => setSubmittedRef(null)}
                  className="rounded-brand border border-line px-4 py-2.5 text-xs font-semibold text-ink hover:bg-surface-alt"
                >
                  Submit Another Request
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5 text-sm">
              <div className="border-b border-line pb-4">
                <h2 className="text-lg font-bold text-ink">
                  {BUSINESS_TYPES.find((b) => b.id === businessType)?.label} Credit Form
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Complete business KYC, guarantor details, and preferred disbursement account.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">
                    Business / Farm / Restaurant Name
                  </span>
                  <input
                    type="text"
                    required
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g., Buka House Kitchen"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Director / Owner Name</span>
                  <input
                    type="text"
                    required
                    value={applicantName}
                    onChange={(e) => setApplicantName(e.target.value)}
                    placeholder="Full legal name"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Business Email</span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="finance@yourbusiness.ng"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Phone / WhatsApp</span>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+234 803 000 0000"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Operating State</span>
                  <select
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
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
                    Estimated Monthly Revenue (₦)
                  </span>
                  <input
                    type="number"
                    required
                    min={50000}
                    value={monthlyRevenueNaira}
                    onChange={(e) => setMonthlyRevenueNaira(e.target.value)}
                    placeholder="e.g., 2500000"
                    className="tabular-naira mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">CAC RC / BN or NIN Ref</span>
                  <input
                    type="text"
                    required
                    value={cacOrNinRef}
                    onChange={(e) => setCacOrNinRef(e.target.value)}
                    placeholder="CAC-RC-123456 or NIN ref"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">
                    BVN Verification (Last 4 Digits)
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    pattern="\d{4}"
                    value={bvnLast4}
                    onChange={(e) => setBvnLast4(e.target.value.replace(/\D/g, ''))}
                    placeholder="4 digits"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>
              </div>

              <label className="block">
                <span className="text-xs font-medium text-ink-muted">
                  Working Capital Purpose (Stock / Harvest / Kitchen Expansion)
                </span>
                <textarea
                  rows={2}
                  required
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="Describe foodstuff inventory, farm inputs, or kitchen restock plan..."
                  className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                />
              </label>

              {/* Preferred Third-Party Disbursement Account */}
              <div className="rounded-xl border border-line bg-bg p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                  <Building2 className="h-4 w-4 text-brand" />
                  Preferred Disbursement Bank Account (Third-Party Partner Payout)
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="Bank name (e.g. Zenith)"
                    className="rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
                  />
                  <input
                    type="text"
                    required
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="Account name"
                    className="rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
                  />
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                    placeholder="10-digit NUBAN"
                    className="rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
                  />
                </div>
              </div>

              {/* Guarantor */}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Guarantor Full Name</span>
                  <input
                    type="text"
                    required
                    value={guarantorName}
                    onChange={(e) => setGuarantorName(e.target.value)}
                    placeholder="Trade association or business guarantor"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-medium text-ink-muted">Guarantor Phone</span>
                  <input
                    type="tel"
                    required
                    value={guarantorPhone}
                    onChange={(e) => setGuarantorPhone(e.target.value)}
                    placeholder="+234 802 000 0000"
                    className="mt-1 w-full rounded-xl border border-line bg-bg px-3.5 py-2 text-ink"
                  />
                </label>
              </div>

              <div className="rounded-xl border border-line bg-bg p-4 text-xs">
                <span className="font-medium text-ink">
                  CAC Certificate or Gov ID Upload (Optional — stored encrypted in kyc-documents)
                </span>
                <label className="mt-2 flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-line-strong bg-surface px-3 py-2 text-ink hover:border-brand">
                  <span>{kycDocPath || 'Select JPG, PNG, WebP, or PDF (max 5 MB)'}</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const res = await uploadBesideMallFile('kyc-documents', 'credit', file);
                      setKycDocPath(res.ok ? res.path : res.error ?? 'Upload failed');
                    }}
                    className="hidden"
                  />
                </label>
              </div>

              <TurnstileWidget action="credit_application" onVerify={setTurnstileToken} />

              <label className="flex items-start gap-2.5 rounded-xl border border-line bg-bg p-3.5 text-xs text-ink-muted">
                <input type="checkbox" required className="mt-0.5" />
                <span>
                  I confirm this facility is strictly for business use (Restaurant, Trader, or
                  Farmer) and consent to CAC/NIN, NUBAN, and third-party lending partner credit
                  checks under the{' '}
                  <Link to="/legal/privacy" className="font-semibold text-brand hover:underline">
                    NDPA 2023 Privacy Policy
                  </Link>{' '}
                  and{' '}
                  <Link to="/legal/terms" className="font-semibold text-brand hover:underline">
                    B2B Credit Terms
                  </Link>
                  .
                </span>
              </label>

              <button
                type="submit"
                disabled={!turnstileToken}
                className="inline-flex w-full items-center justify-center gap-2 rounded-brand bg-brand px-5 py-3 text-sm font-semibold text-white transition hover:bg-brand-hover disabled:opacity-50"
              >
                Submit Business Credit Application ({formatNairaFromKobo(clampedPrincipalKobo)})
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Submitted Applications Tracker */}
      <section className="mt-10 rounded-2xl border border-line bg-surface p-6 shadow-soft">
        <h2 className="text-base font-bold text-ink">
          Active &amp; Recent Business Credit Requests ({applications.length})
        </h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          {applications.map((app) => (
            <div
              key={app.id}
              className="rounded-xl border border-line bg-bg p-4 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-brand">{app.referenceCode}</span>
                <span className="rounded-full bg-surface px-2.5 py-0.5 text-[10px] font-semibold uppercase text-ink">
                  {app.status.replace('_', ' ')}
                </span>
              </div>
              <p className="mt-1.5 text-sm font-bold text-ink">{app.businessName}</p>
              <p className="text-ink-muted">
                {app.businessType.toUpperCase()} · {app.state} · {app.tenureDays} days
              </p>
              <p className="mt-2 font-semibold text-ink tabular-naira">
                Facility: {formatNairaFromKobo(app.approvedAmountKobo ?? app.requestedAmountKobo)}
              </p>
              <p className="mt-0.5 text-ink-muted">
                Disbursement: {app.bankName} ({app.accountNumber})
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
