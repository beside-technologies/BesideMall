import React, { useEffect, useState } from 'react';
import { CheckCircle2, Plus } from 'lucide-react';
import { useSettings } from '../../context/SettingsContext.tsx';
import {
  getEnabledPaymentMethods,
  type PaymentMethodOption,
} from '../../lib/settings.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import {
  useAdminPromoCodes,
  useAdminTogglePromo,
  useAdminUpsertPromo,
} from '../../hooks/useGrowth.ts';

type AdminTab = 'policies' | 'promos' | 'price_reviews' | 'ads';

export const AdminSettingsPage: React.FC = () => {
  const {
    installmentSettings,
    platformSettings,
    bankAccounts,
    priceChangeRequests,
    adCampaigns,
    updateInstallmentSettings,
    updatePlatformSettings,
    saveBankAccount,
    toggleBankAccount,
    reviewPriceChangeRequest,
    createAdCampaign,
    updateAdStatus,
  } = useSettings();

  const [activeTab, setActiveTab] = useState<AdminTab>('policies');
  const { data: promoCodes = [] } = useAdminPromoCodes();
  const upsertPromo = useAdminUpsertPromo();
  const togglePromo = useAdminTogglePromo();
  const [promoCode, setPromoCode] = useState('');
  const [promoDesc, setPromoDesc] = useState('');
  const [promoType, setPromoType] = useState<'flat_kobo' | 'percent'>('flat_kobo');
  const [promoValue, setPromoValue] = useState('1000');
  const [promoMinNaira, setPromoMinNaira] = useState('5000');
  const [promoMaxUses, setPromoMaxUses] = useState('100');
  const [instDraft, setInstDraft] = useState(installmentSettings);
  const [platDraft, setPlatDraft] = useState(platformSettings);
  const [savedToast, setSavedToast] = useState<string | null>(null);

  useEffect(() => {
    setInstDraft(installmentSettings);
  }, [installmentSettings]);

  useEffect(() => {
    setPlatDraft(platformSettings);
  }, [platformSettings]);

  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');

  // New Ad Campaign draft
  const [adTitle, setAdTitle] = useState('');
  const [adSubtitle, setAdSubtitle] = useState('');
  const [adCta, setAdCta] = useState('Shop Offer');
  const [adPlacement, setAdPlacement] = useState<'home_banner' | 'category_top' | 'search_boost'>(
    'home_banner'
  );
  const [adTargetState, setAdTargetState] = useState<string>('ALL');

  const pendingPriceCount = priceChangeRequests.filter(
    (r) => r.status === 'pending_review'
  ).length;

  const handleSavePolicies = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !platDraft.enableBankTransfer &&
      !platDraft.enablePaystack &&
      !platDraft.enableFlutterwave
    ) {
      setSavedToast('Enable at least one checkout payment method (e.g. Bank Transfer).');
      return;
    }

    const { defaultMethod } = getEnabledPaymentMethods(platDraft);
    const normalizedPlat = {
      ...platDraft,
      defaultPaymentMethod: defaultMethod ?? 'bank_transfer',
    };

    const [instRes, platRes] = await Promise.all([
      updateInstallmentSettings(instDraft),
      updatePlatformSettings(normalizedPlat),
    ]);

    if (!instRes.ok || !platRes.ok) {
      setSavedToast(
        `Could not save settings: ${platRes.error || instRes.error || 'Owner MFA (aal2) required.'}`
      );
      return;
    }

    setPlatDraft(normalizedPlat);
    setSavedToast(
      `Policies saved live (${instDraft.defaultDepositPct}% deposit, bike cap ${normalizedPlat.maxBikeWeightKg} kg, payment default: ${normalizedPlat.defaultPaymentMethod.replace('_', ' ')}).`
    );
  };

  const handleAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankName.trim() || !accountName.trim() || !accountNumber.trim()) return;
    const res = await saveBankAccount({
      bankName: bankName.trim(),
      accountName: accountName.trim(),
      accountNumber: accountNumber.trim(),
      instructions: 'Use your BM-PAY reference in transfer narration.',
      isActive: true,
    });
    if (!res.ok) {
      setSavedToast(`Could not add bank account: ${res.error}`);
      return;
    }
    setBankName('');
    setAccountName('');
    setAccountNumber('');
    setSavedToast('Corporate bank account saved live in database.');
  };

  const handleCreateAd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adTitle.trim()) return;
    createAdCampaign({
      placement: adPlacement,
      title: adTitle.trim(),
      subtitle: adSubtitle.trim() || 'Featured promotion from verified BesideMall suppliers.',
      ctaLabel: adCta.trim() || 'Shop Offer',
      targetUrl: '/catalog',
      targetStates: adTargetState === 'ALL' ? null : [adTargetState],
      feeKobo: 2_500_000,
      status: 'active',
    });
    setAdTitle('');
    setAdSubtitle('');
    setSavedToast('Ad campaign published live.');
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            Owner Console
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink">
            Platform Settings, Price Reviews &amp; Advertising
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Govern Lock &amp; Pay policies, kilogram fleet limits, vendor price-change approvals,
            and sponsored placements across the storefront.
          </p>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="mb-6 flex flex-wrap gap-2 border-b border-line pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('policies')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'policies'
              ? 'bg-brand text-brand-ink'
              : 'bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          Policies &amp; Bank Accounts
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('promos')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'promos'
              ? 'bg-brand text-brand-ink'
              : 'bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          Promo Codes ({promoCodes.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('price_reviews')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'price_reviews'
              ? 'bg-brand text-brand-ink'
              : 'bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          <span>Price Review Queue</span>
          {pendingPriceCount > 0 && (
            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-white">
              {pendingPriceCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ads')}
          className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'ads'
              ? 'bg-brand text-brand-ink'
              : 'bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          Platform Ads Manager
        </button>
      </div>

      {savedToast && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-emerald/30 bg-emerald-soft px-4 py-3 text-xs font-medium text-emerald">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{savedToast}</span>
        </div>
      )}

      {activeTab === 'policies' && (
        <>
          <form onSubmit={handleSavePolicies} className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="text-base font-bold text-ink">Lock &amp; Pay Installment Policy</h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Defaults to 50% deposit and 7&ndash;10 day balance window; editable globally here
                  or per client.
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs">
                    <span className="font-medium text-ink">Default Deposit (%)</span>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={instDraft.defaultDepositPct}
                      onChange={(e) =>
                        setInstDraft({ ...instDraft, defaultDepositPct: Number(e.target.value) })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Grace Period (Hours)</span>
                    <input
                      type="number"
                      min={0}
                      max={168}
                      value={instDraft.defaultGraceHours}
                      onChange={(e) =>
                        setInstDraft({ ...instDraft, defaultGraceHours: Number(e.target.value) })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Window Min (Days)</span>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      value={instDraft.defaultWindowMinDays}
                      onChange={(e) =>
                        setInstDraft({
                          ...instDraft,
                          defaultWindowMinDays: Number(e.target.value),
                        })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Window Max (Days)</span>
                    <input
                      type="number"
                      min={instDraft.defaultWindowMinDays}
                      max={180}
                      value={instDraft.defaultWindowMaxDays}
                      onChange={(e) =>
                        setInstDraft({
                          ...instDraft,
                          defaultWindowMaxDays: Number(e.target.value),
                        })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface p-5">
                <h2 className="text-base font-bold text-ink">
                  Commissions, Escrow, Weight &amp; Returns
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Configure dynamic Trader, Farmer &amp; Restaurant fee defaults (each can also be
                  overridden per account in CRM), scale tolerance, and bike-vs-van weight cap.
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs">
                    <span className="font-medium text-ink">Default Trader Commission (%)</span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={50}
                      value={platDraft.defaultTraderCommissionPct}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setPlatDraft({
                          ...platDraft,
                          defaultTraderCommissionPct: val,
                          defaultVendorCommissionPct: val,
                        });
                      }}
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Default Farmer Commission (%)</span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={50}
                      value={platDraft.defaultFarmerCommissionPct}
                      onChange={(e) =>
                        setPlatDraft({
                          ...platDraft,
                          defaultFarmerCommissionPct: Number(e.target.value),
                        })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Default Restaurant B2B Fee (%)</span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={50}
                      value={platDraft.defaultRestaurantCommissionPct}
                      onChange={(e) =>
                        setPlatDraft({
                          ...platDraft,
                          defaultRestaurantCommissionPct: Number(e.target.value),
                        })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Default Return Shipping Payer</span>
                    <select
                      value={platDraft.defaultReturnShippingPayer}
                      onChange={(e) =>
                        setPlatDraft({
                          ...platDraft,
                          defaultReturnShippingPayer: e.target.value as
                            | 'vendor'
                            | 'customer'
                            | 'rider'
                            | 'platform'
                            | 'split',
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs font-medium text-ink"
                    >
                      <option value="vendor">Vendor pays</option>
                      <option value="customer">Customer (Client) pays</option>
                      <option value="rider">Delivery Agent pays</option>
                      <option value="split">Split 50/50</option>
                      <option value="platform">Platform absorbs</option>
                    </select>
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Max Bike Weight (kg)</span>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      value={platDraft.maxBikeWeightKg}
                      onChange={(e) =>
                        setPlatDraft({ ...platDraft, maxBikeWeightKg: Number(e.target.value) })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Scale Weight Tolerance (%)</span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={20}
                      value={platDraft.weightTolerancePct}
                      onChange={(e) =>
                        setPlatDraft({
                          ...platDraft,
                          weightTolerancePct: Number(e.target.value),
                        })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Demo Fill Threshold (slots)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={platDraft.demoFillThreshold}
                      onChange={(e) =>
                        setPlatDraft({
                          ...platDraft,
                          demoFillThreshold: Number(e.target.value),
                        })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="font-medium text-ink">Auto-Approve Vendor Score (★)</span>
                    <input
                      type="number"
                      step="0.1"
                      min={1}
                      max={5}
                      value={platDraft.autoApproveVendorMinScore}
                      onChange={(e) =>
                        setPlatDraft({
                          ...platDraft,
                          autoApproveVendorMinScore: Number(e.target.value),
                        })
                      }
                      className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink"
                    />
                  </label>

                  <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-ink sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={platDraft.showDemoFill}
                      onChange={(e) =>
                        setPlatDraft({ ...platDraft, showDemoFill: e.target.checked })
                      }
                      className="accent-brand"
                    />
                    <span>
                      Show Sample demo-fill previews on Home &amp; Catalog until live listings
                      reach the threshold (checkout always disabled on Samples)
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {/* Owner Checkout Payment Rails Kill Switches */}
            <div className="rounded-xl border border-line bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-ink">
                    Checkout Payment Methods (Owner Control)
                  </h2>
                  <p className="mt-1 text-xs text-ink-muted">
                    Choose which payment options buyers see at checkout. Keep Bank Transfer active
                    now and toggle Paystack or Flutterwave on once your live API keys are ready.
                  </p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-bg p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={platDraft.enableBankTransfer}
                    onChange={(e) =>
                      setPlatDraft({ ...platDraft, enableBankTransfer: e.target.checked })
                    }
                    className="mt-0.5 accent-brand"
                  />
                  <span>
                    <strong className="block text-ink">Direct Bank Transfer</strong>
                    <span className="text-ink-muted">Corporate NUBAN + NIP receipt proof</span>
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-bg p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={platDraft.enablePaystack}
                    onChange={(e) =>
                      setPlatDraft({ ...platDraft, enablePaystack: e.target.checked })
                    }
                    className="mt-0.5 accent-brand"
                  />
                  <span>
                    <strong className="block text-ink">Paystack</strong>
                    <span className="text-ink-muted">Card, Bank &amp; USSD (API key required)</span>
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-bg p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={platDraft.enableFlutterwave}
                    onChange={(e) =>
                      setPlatDraft({ ...platDraft, enableFlutterwave: e.target.checked })
                    }
                    className="mt-0.5 accent-brand"
                  />
                  <span>
                    <strong className="block text-ink">Flutterwave</strong>
                    <span className="text-ink-muted">Card &amp; Transfer (API key required)</span>
                  </span>
                </label>

                <label className="block text-xs">
                  <span className="font-semibold text-ink">Default Checkout Option</span>
                  <select
                    value={platDraft.defaultPaymentMethod}
                    onChange={(e) =>
                      setPlatDraft({
                        ...platDraft,
                        defaultPaymentMethod: e.target.value as PaymentMethodOption,
                      })
                    }
                    className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs font-medium text-ink"
                  >
                    <option value="bank_transfer" disabled={!platDraft.enableBankTransfer}>
                      Direct Bank Transfer
                    </option>
                    <option value="paystack" disabled={!platDraft.enablePaystack}>
                      Paystack
                    </option>
                    <option value="flutterwave" disabled={!platDraft.enableFlutterwave}>
                      Flutterwave
                    </option>
                  </select>
                </label>
              </div>
            </div>

            {/* Owner Referral Program Toggle */}
            <div className="rounded-xl border border-line bg-surface p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-ink">
                    Buyer Referral Bonus (Owner-Controlled)
                  </h2>
                  <p className="mt-1 text-xs text-ink-muted">
                    Off by default. When turned off, the Refer &amp; Earn card is hidden on user
                    accounts and referral redemptions are blocked on the server.
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    platDraft.referralProgramEnabled
                      ? 'bg-emerald-soft text-emerald'
                      : 'bg-surface-soft text-ink-muted'
                  }`}
                >
                  {platDraft.referralProgramEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-bg p-3 text-xs">
                  <input
                    type="checkbox"
                    checked={platDraft.referralProgramEnabled}
                    onChange={(e) =>
                      setPlatDraft({ ...platDraft, referralProgramEnabled: e.target.checked })
                    }
                    className="mt-0.5 accent-brand"
                  />
                  <span>
                    <strong className="block text-ink">Enable Referral Program</strong>
                    <span className="text-ink-muted">
                      Show Refer Friends &amp; Earn on buyer accounts and allow BM-REF codes
                    </span>
                  </span>
                </label>

                <label className="block text-xs">
                  <span className="font-semibold text-ink">Referral Bonus Amount (₦)</span>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    disabled={!platDraft.referralProgramEnabled}
                    value={Math.round(platDraft.referralRewardKobo / 100)}
                    onChange={(e) =>
                      setPlatDraft({
                        ...platDraft,
                        referralRewardKobo: Math.max(0, Math.round(Number(e.target.value) || 0)) * 100,
                      })
                    }
                    className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm text-ink disabled:opacity-50"
                  />
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="rounded-brand bg-brand px-5 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover"
              >
                Save All Dynamic Settings
              </button>
            </div>
          </form>

          {/* Owner-Only Corporate Bank Accounts */}
          <div className="mt-6 rounded-xl border border-line bg-surface p-5">
            <h2 className="text-base font-bold text-ink">Corporate Bank Accounts (Owner-Only)</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Zero bank account numbers are stored in code. Add corporate accounts here before
              accepting customer transfers.
            </p>

            <form onSubmit={handleAddBank} className="mt-4 grid gap-3 sm:grid-cols-4">
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Bank Name"
                className="rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
              />
              <input
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Corporate Account Name"
                className="rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
              />
              <input
                type="text"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder="10-Digit NUBAN"
                className="tabular-naira rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
              >
                <Plus className="h-3.5 w-3.5" /> Add Bank Account
              </button>
            </form>

            {bankAccounts.length > 0 && (
              <div className="mt-4 divide-y divide-line rounded-lg border border-line">
                {bankAccounts.map((b) => (
                  <div key={b.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <div>
                      <strong className="text-ink">{b.bankName}</strong> &mdash; {b.accountName}{' '}
                      <span className="tabular-naira font-semibold text-brand">
                        ({b.accountNumber})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleBankAccount(b.id)}
                      className="text-xs font-semibold text-brand hover:underline"
                    >
                      {b.isActive ? 'Active (Pause)' : 'Paused (Activate)'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {activeTab === 'price_reviews' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-base font-bold text-ink">Vendor Price Change Review Queue</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Approved vendors submit new Solo and Buy Together prices here. Approving updates the
              live storefront immediately.
            </p>

            <div className="mt-4 space-y-3">
              {priceChangeRequests.map((req) => {
                const deltaPct = Math.round(
                  ((req.requestedSoloPriceKobo - req.currentSoloPriceKobo) /
                    req.currentSoloPriceKobo) *
                    100
                );
                return (
                  <div
                    key={req.id}
                    className="flex flex-col justify-between gap-4 rounded-xl border border-line bg-bg p-4 sm:flex-row sm:items-center"
                  >
                    <div className="space-y-1 text-xs">
                      <p className="text-sm font-semibold text-ink">{req.productTitle}</p>
                      <p className="text-ink-muted">Vendor: {req.vendorName}</p>
                      <p className="text-ink">
                        Solo:{' '}
                        <span className="tabular-naira line-through text-ink-muted">
                          {formatNairaFromKobo(req.currentSoloPriceKobo)}
                        </span>{' '}
                        &rarr;{' '}
                        <strong className="tabular-naira">
                          {formatNairaFromKobo(req.requestedSoloPriceKobo)}
                        </strong>{' '}
                        ({deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`})
                        {req.requestedGroupPriceKobo !== null && (
                          <>
                            {' '}
                            | Buy Together:{' '}
                            <strong className="tabular-naira text-emerald">
                              {formatNairaFromKobo(req.requestedGroupPriceKobo)}
                            </strong>
                          </>
                        )}
                      </p>
                      <p className="text-ink-muted">Reason: {req.reason}</p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {req.status === 'pending_review' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              reviewPriceChangeRequest(req.id, 'approved');
                              setSavedToast(
                                `Approved new price for ${req.productTitle}. Live storefront updated.`
                              );
                            }}
                            className="rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
                          >
                            Approve Price
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              reviewPriceChangeRequest(req.id, 'rejected');
                              setSavedToast(`Rejected price change for ${req.productTitle}.`);
                            }}
                            className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-soft"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span className="rounded-md bg-surface-soft px-3 py-1.5 text-xs font-semibold uppercase text-ink-muted">
                          {req.status}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'promos' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!promoCode.trim()) return;
              try {
                const rawVal = Number(promoValue);
                await upsertPromo.mutateAsync({
                  code: promoCode.trim(),
                  description: promoDesc.trim() || 'BesideMall promotional discount',
                  discountType: promoType,
                  discountValue: promoType === 'flat_kobo' ? Math.round(rawVal * 100) : Math.round(rawVal),
                  minOrderKobo: Math.round(Number(promoMinNaira || 0) * 100),
                  maxUses: promoMaxUses.trim() ? Number(promoMaxUses) : null,
                  perUserLimit: 1,
                });
                setSavedToast(`Promo code ${promoCode.trim().toUpperCase()} saved live.`);
                setPromoCode('');
                setPromoDesc('');
              } catch (err) {
                setSavedToast(err instanceof Error ? err.message : 'Unable to save promo code.');
              }
            }}
            className="space-y-3 rounded-xl border border-line bg-surface p-5 text-xs lg:col-span-5"
          >
            <h2 className="text-base font-bold text-ink">Create / Update Promo Code</h2>
            <input
              type="text"
              required
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="Code (e.g. WELCOME1000)"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-ink"
            />
            <input
              type="text"
              value={promoDesc}
              onChange={(e) => setPromoDesc(e.target.value)}
              placeholder="Short description"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={promoType}
                onChange={(e) => setPromoType(e.target.value as 'flat_kobo' | 'percent')}
                className="rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              >
                <option value="flat_kobo">Flat Naira Off (₦)</option>
                <option value="percent">Percent Off (%)</option>
              </select>
              <input
                type="number"
                required
                min={1}
                max={promoType === 'percent' ? 50 : 1000000}
                value={promoValue}
                onChange={(e) => setPromoValue(e.target.value)}
                placeholder={promoType === 'percent' ? '% off (1-50)' : 'Naira off'}
                className="tabular-naira rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={0}
                value={promoMinNaira}
                onChange={(e) => setPromoMinNaira(e.target.value)}
                placeholder="Min order (₦)"
                className="tabular-naira rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
              <input
                type="number"
                min={1}
                value={promoMaxUses}
                onChange={(e) => setPromoMaxUses(e.target.value)}
                placeholder="Max total uses"
                className="tabular-naira rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
            </div>
            <button
              type="submit"
              disabled={upsertPromo.isPending}
              className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
            >
              {upsertPromo.isPending ? 'Saving...' : 'Save Promo Code Live'}
            </button>
          </form>

          <div className="rounded-xl border border-line bg-surface p-5 lg:col-span-7">
            <h2 className="text-base font-bold text-ink">Live Promo Codes</h2>
            <div className="mt-4 space-y-2.5 text-xs">
              {promoCodes.length === 0 ? (
                <p className="text-ink-muted">No promo codes created yet.</p>
              ) : (
                promoCodes.map((pc) => (
                  <div
                    key={pc.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-bg p-3.5"
                  >
                    <div>
                      <p className="font-mono text-sm font-bold text-brand">{pc.code}</p>
                      <p className="text-ink-muted">{pc.description}</p>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        Discount:{' '}
                        <strong>
                          {pc.discount_type === 'percent'
                            ? `${pc.discount_value}%`
                            : formatNairaFromKobo(pc.discount_value)}
                        </strong>{' '}
                        &middot; Min: {formatNairaFromKobo(pc.min_order_kobo)} &middot; Used:{' '}
                        {pc.uses_count}
                        {pc.max_uses ? ` / ${pc.max_uses}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={togglePromo.isPending}
                      onClick={async () => {
                        try {
                          await togglePromo.mutateAsync({
                            promoId: pc.id,
                            isActive: !pc.is_active,
                          });
                        } catch (err) {
                          setSavedToast(err instanceof Error ? err.message : 'Toggle failed.');
                        }
                      }}
                      className={`rounded-lg border px-3 py-1.5 font-semibold ${
                        pc.is_active
                          ? 'border-emerald bg-emerald-soft text-emerald'
                          : 'border-line bg-surface text-ink-muted'
                      }`}
                    >
                      {pc.is_active ? 'Active' : 'Paused'}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'ads' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-line bg-surface p-5 lg:col-span-5">
            <h2 className="text-base font-bold text-ink">Create Platform Advertisement</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Launch sponsored banners across the Home page, Category headers, or Search results,
              targeted nationwide or to a specific State.
            </p>

            <form onSubmit={handleCreateAd} className="mt-4 space-y-3 text-xs">
              <input
                type="text"
                required
                value={adTitle}
                onChange={(e) => setAdTitle(e.target.value)}
                placeholder="Campaign headline"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
              <textarea
                rows={2}
                value={adSubtitle}
                onChange={(e) => setAdSubtitle(e.target.value)}
                placeholder="Short supporting copy"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={adPlacement}
                  onChange={(e) =>
                    setAdPlacement(
                      e.target.value as 'home_banner' | 'category_top' | 'search_boost'
                    )
                  }
                  className="rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                >
                  <option value="home_banner">Home Banner</option>
                  <option value="category_top">Category Top</option>
                  <option value="search_boost">Search Boost</option>
                </select>
                <select
                  value={adTargetState}
                  onChange={(e) => setAdTargetState(e.target.value)}
                  className="rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                >
                  <option value="ALL">All 36 States + FCT</option>
                  {ALL_NIGERIA_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st} only
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={adCta}
                onChange={(e) => setAdCta(e.target.value)}
                placeholder="Button label (e.g. Browse Open Pools)"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
              <button
                type="submit"
                className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink hover:bg-brand-hover"
              >
                Publish Ad Campaign
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-line bg-surface p-5 lg:col-span-7">
            <h2 className="text-base font-bold text-ink">Active &amp; Scheduled Campaigns</h2>
            <div className="mt-4 space-y-3">
              {adCampaigns.map((ad) => (
                <div
                  key={ad.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-bg p-4 text-xs"
                >
                  <div>
                    <p className="text-sm font-semibold text-ink">{ad.title}</p>
                    <p className="mt-0.5 text-ink-muted">{ad.subtitle}</p>
                    <p className="mt-1 text-[11px] text-ink-muted">
                      Placement: {ad.placement} | States:{' '}
                      {ad.targetStates ? ad.targetStates.join(', ') : 'Nationwide'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-surface-soft px-2.5 py-1 text-[11px] font-semibold uppercase text-ink">
                      {ad.status}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateAdStatus(ad.id, ad.status === 'active' ? 'paused' : 'active')
                      }
                      className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-soft"
                    >
                      {ad.status === 'active' ? 'Pause' : 'Activate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
