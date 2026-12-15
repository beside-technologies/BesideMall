import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Landmark,
  MapPin,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCart } from '../../context/CartContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { ALL_NIGERIA_STATES, DELIVERY_ZONES } from '../../lib/catalogData.ts';
import {
  getEnabledPaymentMethods,
  type PaymentMethodOption,
} from '../../lib/settings.ts';
import {
  isValidDeliveryAddress,
  loadSavedDeliveryAddress,
  saveDeliveryAddress,
  type SavedDeliveryAddress,
} from '../../lib/address.ts';
import {
  calculateLockAndPay,
  calculateWeightBasedDeliveryFee,
  formatNairaFromKobo,
  formatWeightFromGrams,
  selectRequiredVehicleType,
} from '../../lib/money.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import {
  useCreateCheckoutSession,
  useQuoteCart,
  useSubmitBankTransferProof,
  type CheckoutSessionResponse,
} from '../../hooks/useOrders.ts';
import {
  useApplyPromoToSession,
  useValidatePromo,
  type ValidatedPromoResult,
} from '../../hooks/useGrowth.ts';
import { useCreatePayForMeRequest } from '../../hooks/useCommerceFlows.ts';

const PAYMENT_METHOD_LABELS: Record<
  PaymentMethodOption,
  { title: string; subtitle: string }
> = {
  bank_transfer: {
    title: 'Direct Bank Transfer',
    subtitle: 'Transfer to BesideMall corporate NUBAN & upload NIP receipt',
  },
  paystack: {
    title: 'Paystack',
    subtitle: 'Instant card, USSD & Pay with Transfer',
  },
  flutterwave: {
    title: 'Flutterwave',
    subtitle: 'Card & instant mobile bank transfer',
  },
};

export const CartDrawer: React.FC = () => {
  const {
    items,
    subtotalKobo,
    totalWeightGrams,
    isDrawerOpen,
    setDrawerOpen,
    updateQty,
    removeItem,
    clearCart,
  } = useCart();

  const {
    selectedState,
    setSelectedState,
    preferHubPickup,
    setPreferHubPickup,
    activeZone,
    platformSettings,
    installmentSettings,
    bankAccounts,
  } = useSettings();
  const { user } = useAuth();

  const createSession = useCreateCheckoutSession();
  const submitProof = useSubmitBankTransferProof();
  const validatePromo = useValidatePromo();
  const applyPromo = useApplyPromoToSession();
  const createPayForMe = useCreatePayForMeRequest();
  const [pfmShareUrl, setPfmShareUrl] = useState<string | null>(null);
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState<string>(() =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `chk_${crypto.randomUUID()}`
      : `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  );

  // Reset idempotency key whenever cart contents change so a fresh order gets a fresh key
  const cartFingerprint = items.map((i) => `${i.key}:${i.qty}`).join('|');
  useEffect(() => {
    setCheckoutIdempotencyKey(
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `chk_${crypto.randomUUID()}`
        : `chk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    );
  }, [cartFingerprint]);

  // Accessible Escape key close handler (Guide 4.1)
  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDrawerOpen, setDrawerOpen]);

  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<ValidatedPromoResult | null>(null);
  const [promoMsg, setPromoMsg] = useState<string | null>(null);

  const { methods: enabledMethods, defaultMethod } = useMemo(
    () => getEnabledPaymentMethods(platformSettings),
    [platformSettings]
  );

  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethodOption>(
    defaultMethod ?? 'bank_transfer'
  );
  const [activeSession, setActiveSession] = useState<CheckoutSessionResponse | null>(null);
  const [proofDoneBanner, setProofDoneBanner] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Delivery Address state
  const [savedAddress, setSavedAddress] = useState<SavedDeliveryAddress | null>(null);
  const [addressDraft, setAddressDraft] = useState<SavedDeliveryAddress>({
    fullName: '',
    phone: '',
    state: selectedState || 'Lagos',
    city: '',
    streetAddress: '',
  });
  const [isEditingAddress, setIsEditingAddress] = useState(true);
  const [confirmSavedAddress, setConfirmSavedAddress] = useState(false);
  const [saveAsDefault, setSaveAsDefault] = useState(true);

  // Bank transfer proof state (Step 2)
  const [selectedBankId, setSelectedBankId] = useState<string>('');
  const [senderName, setSenderName] = useState('');
  const [senderBank, setSenderBank] = useState('');
  const [bankSessionId, setBankSessionId] = useState('');
  const [receiptPath, setReceiptPath] = useState<string>('');
  const [receiptFileName, setReceiptFileName] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  const hubStates = DELIVERY_ZONES[0]?.states ?? [];
  const activeBanks = bankAccounts.filter((b) => b.isActive);

  useEffect(() => {
    if (defaultMethod && !enabledMethods.includes(selectedPaymentMethod)) {
      setSelectedPaymentMethod(defaultMethod);
    }
  }, [defaultMethod, enabledMethods, selectedPaymentMethod]);

  useEffect(() => {
    if (!selectedBankId && activeBanks[0]) {
      setSelectedBankId(activeBanks[0].id);
    }
  }, [activeBanks, selectedBankId]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    let active = true;

    async function hydrateAddress() {
      const loaded = await loadSavedDeliveryAddress(user?.id);
      if (!active) return;
      if (loaded && isValidDeliveryAddress(loaded)) {
        setSavedAddress(loaded);
        setAddressDraft(loaded);
        setIsEditingAddress(false);
        setConfirmSavedAddress(false);
        setSelectedState(loaded.state);
      } else {
        setSavedAddress(null);
        setIsEditingAddress(true);
        if (loaded) {
          setAddressDraft((prev) => ({
            fullName: loaded.fullName || prev.fullName,
            phone: loaded.phone || prev.phone,
            state: loaded.state || prev.state,
            city: loaded.city || prev.city,
            streetAddress: loaded.streetAddress || prev.streetAddress,
          }));
        }
      }
      setCheckoutError(null);
    }

    void hydrateAddress();
    return () => {
      active = false;
    };
  }, [isDrawerOpen, setSelectedState, user?.id]);

  // Live server-authoritative quote when signed in
  const quoteItems = useMemo(
    () => items.map((i) => ({ variant_id: i.variantId, qty: i.qty })),
    [items]
  );

  const { data: serverQuote } = useQuoteCart({
    items: quoteItems,
    deliveryZoneCode: activeZone.code,
    deliveryState: selectedState,
    includeGiftWrap: false,
    enabled: Boolean(isDrawerOpen && user && items.length > 0 && !activeSession),
  });

  if (!isDrawerOpen) return null;

  const activeAddressState =
    !isEditingAddress && savedAddress ? savedAddress.state : addressDraft.state;
  const supportsHubPickup = hubStates.includes(activeAddressState);

  const fallbackDeliveryFeeKobo =
    items.length === 0
      ? 0
      : calculateWeightBasedDeliveryFee(
          totalWeightGrams,
          activeZone.baseFeeKobo,
          activeZone.perKgFeeKobo
        );

  const displaySubtotalKobo = serverQuote ? serverQuote.subtotal_kobo : subtotalKobo;
  const displayDeliveryFeeKobo = serverQuote ? serverQuote.delivery_fee_kobo : fallbackDeliveryFeeKobo;
  const displayWeightGrams = serverQuote ? serverQuote.total_weight_grams : totalWeightGrams;
  const displayGrandTotalKobo = serverQuote
    ? serverQuote.total_kobo
    : displaySubtotalKobo + displayDeliveryFeeKobo;

  const vehicleType = serverQuote
    ? serverQuote.vehicle_type
    : selectRequiredVehicleType(displayWeightGrams, platformSettings.maxBikeWeightKg);

  const hasLockPayItems = items.some((i) => i.mode === 'lock_pay');
  const lockSummary = calculateLockAndPay(displayGrandTotalKobo, {
    depositPct: installmentSettings.defaultDepositPct,
    windowMinDays: installmentSettings.defaultWindowMinDays,
    windowMaxDays: installmentSettings.defaultWindowMaxDays,
    graceHours: installmentSettings.defaultGraceHours,
  });

  const handleCopyText = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleStateSelection = (nextState: string) => {
    setAddressDraft((prev) => ({ ...prev, state: nextState }));
    setSelectedState(nextState);
    if (!hubStates.includes(nextState) && preferHubPickup) {
      setPreferHubPickup(false);
    }
  };

  // Step 1: Reserve real stock & create server-authoritative order(s)
  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);

    if (!user) {
      setCheckoutError('Please sign in first to place a verified BesideMall order.');
      return;
    }

    if (enabledMethods.length === 0) {
      setCheckoutError('Checkout payments are temporarily paused. Please try again shortly.');
      return;
    }

    const usingSaved = Boolean(!isEditingAddress && savedAddress);
    const effectiveAddress = usingSaved && savedAddress ? savedAddress : addressDraft;

    if (usingSaved) {
      if (!confirmSavedAddress) {
        setCheckoutError('Please confirm delivery to your saved address or click Change.');
        return;
      }
    } else {
      if (!isValidDeliveryAddress(effectiveAddress)) {
        setCheckoutError(
          'Please enter recipient full name, phone, state, city/LGA, and street address.'
        );
        return;
      }
      if (saveAsDefault) {
        await saveDeliveryAddress(effectiveAddress, user.id);
        setSavedAddress(effectiveAddress);
      }
    }

    try {
      const session = await createSession.mutateAsync({
        idempotencyKey: checkoutIdempotencyKey,
        items: items.map((i) => ({
          variant_id: i.variantId,
          qty: i.qty,
          mode: i.mode,
          include_gift_wrap: false,
        })),
        paymentProvider: selectedPaymentMethod,
        deliveryZoneCode: activeZone.code,
        deliveryState: effectiveAddress.state,
        deliveryCity: effectiveAddress.city,
        deliveryAddress: effectiveAddress.streetAddress,
        recipientName: effectiveAddress.fullName,
        recipientPhone: effectiveAddress.phone,
      });

      let finalSession = session;
      if (appliedPromo) {
        try {
          const disc = await applyPromo.mutateAsync({
            checkoutSessionId: session.checkout_session_id,
            code: appliedPromo.code,
          });
          finalSession = {
            ...session,
            total_kobo: disc.new_total_kobo,
            due_now_kobo: disc.new_due_now_kobo,
          };
        } catch {
          // Order still proceeds cleanly at full verified price if promo just hit cap
        }
      }

      setActiveSession(finalSession);
      setAppliedPromo(null);
      setPromoInput('');
      setPromoMsg(null);
      setSenderName(effectiveAddress.fullName);
      clearCart();
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to create order right now.');
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingReceipt(true);
    setCheckoutError(null);

    const folder = activeSession?.session_reference || user?.id || 'receipts';
    const res = await uploadBesideMallFile('payment-receipts', folder, file);
    if (res.ok && res.path) {
      setReceiptPath(res.path);
      setReceiptFileName(file.name);
    } else {
      setCheckoutError(res.error || 'Could not upload receipt file.');
    }
    setUploadingReceipt(false);
    e.target.value = '';
  };

  // Step 2: Submit Bank Transfer Proof for the created checkout session
  const handleProofSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession) return;
    setCheckoutError(null);

    if (!receiptPath) {
      setCheckoutError('Please upload a clear screenshot or PDF of your bank transfer receipt.');
      return;
    }

    try {
      const res = await submitProof.mutateAsync({
        checkoutSessionId: activeSession.checkout_session_id,
        bankAccountId: selectedBankId || null,
        senderName,
        senderBank,
        bankSessionId,
        receiptPath,
        paymentStage: activeSession.orders.some((o) => o.order_mode === 'lock_pay')
          ? 'deposit'
          : 'full',
      });

      setProofDoneBanner(
        `Bank transfer proof (${res.bank_session_id}) received for ${activeSession.orders.length} order${
          activeSession.orders.length === 1 ? '' : 's'
        } (${formatNairaFromKobo(activeSession.due_now_kobo)}). Finance will verify and notify you in /account.`
      );
      setActiveSession(null);
      setBankSessionId('');
      setReceiptPath('');
      setReceiptFileName(null);
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Unable to submit transfer proof.');
    }
  };

  const closeDrawer = () => {
    setDrawerOpen(false);
    setProofDoneBanner(null);
    setCheckoutError(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={activeSession ? 'Complete Payment' : 'Your Basket'}
      className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-ink">
              {activeSession ? 'Complete Payment' : 'Your Basket'}
            </h2>
            <p className="text-xs text-ink-muted">
              Destination: {selectedState} ({activeZone.name})
            </p>
          </div>
          <button
            type="button"
            aria-label="Close basket"
            onClick={closeDrawer}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-soft hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {proofDoneBanner ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald/30 bg-emerald-soft p-4 text-xs text-emerald">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>Transfer Proof Submitted</span>
                </div>
                <p className="mt-2 leading-relaxed">{proofDoneBanner}</p>
              </div>
              <Link
                to="/account"
                onClick={closeDrawer}
                className="flex w-full items-center justify-center rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
              >
                Track My Order Status
              </Link>
            </div>
          ) : activeSession ? (
            /* STEP 2: COMPLETE PAYMENT FOR RESERVED ORDER SESSION */
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-emerald/30 bg-emerald-soft p-4 text-emerald">
                <p className="font-bold">
                  Stock Reserved ({platformSettings.stockHoldMinutes} mins hold)
                </p>
                <p className="mt-1">
                  Order{activeSession.orders.length > 1 ? 's' : ''}:{' '}
                  <strong>{activeSession.orders.map((o) => o.order_number).join(', ')}</strong>
                </p>
                <p className="mt-1">
                  Amount Due Now:{' '}
                  <strong className="tabular-naira text-sm">
                    {formatNairaFromKobo(activeSession.due_now_kobo)}
                  </strong>
                </p>
              </div>

              {/* Payment Reference Box */}
              <div className="rounded-xl border border-line bg-bg p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] text-ink-muted">Use this Narration / Reference</p>
                    <p className="font-mono text-sm font-bold text-brand">
                      {activeSession.orders[0]?.payment_reference ?? activeSession.session_reference}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopyText(
                        'ref',
                        activeSession.orders[0]?.payment_reference ??
                          activeSession.session_reference
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink hover:border-brand"
                  >
                    {copiedKey === 'ref' ? (
                      <Check className="h-3 w-3 text-emerald" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedKey === 'ref' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {activeSession.payment_provider === 'bank_transfer' ? (
                <form onSubmit={handleProofSubmit} className="space-y-3">
                  <div>
                    <p className="mb-1.5 font-semibold text-ink">
                      1. Transfer {formatNairaFromKobo(activeSession.due_now_kobo)} to:
                    </p>
                    {activeBanks.length === 0 ? (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-950">
                        No corporate bank account is active yet. Owner can add one under Admin &rarr;
                        Policies &amp; Bank Accounts. Your order is saved in{' '}
                        <Link to="/account" onClick={closeDrawer} className="font-bold underline">
                          My Orders
                        </Link>
                        .
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {activeBanks.map((b) => (
                          <label
                            key={b.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border p-3 ${
                              selectedBankId === b.id
                                ? 'border-brand bg-brand/5'
                                : 'border-line bg-surface-soft'
                            }`}
                          >
                            <div className="flex items-start gap-2">
                              <input
                                type="radio"
                                name="bank_account"
                                checked={selectedBankId === b.id}
                                onChange={() => setSelectedBankId(b.id)}
                                className="mt-0.5 accent-brand"
                              />
                              <div>
                                <p className="font-bold text-ink">{b.bankName}</p>
                                <p className="text-ink-muted">{b.accountName}</p>
                                <p className="tabular-naira font-mono text-sm font-bold text-brand">
                                  {b.accountNumber}
                                </p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.preventDefault();
                                void handleCopyText(b.id, b.accountNumber);
                              }}
                              className="rounded border border-line bg-surface px-2 py-1 text-[11px] font-semibold text-ink"
                            >
                              {copiedKey === b.id ? 'Copied' : 'Copy'}
                            </button>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5 border-t border-line pt-3">
                    <p className="font-semibold text-ink">2. Submit Bank Transfer Proof</p>
                    <input
                      type="text"
                      required
                      value={senderName}
                      onChange={(e) => setSenderName(e.target.value)}
                      placeholder="Sender account name"
                      className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                    />
                    <input
                      type="text"
                      required
                      value={senderBank}
                      onChange={(e) => setSenderBank(e.target.value)}
                      placeholder="Sender bank (e.g. GTBank, Kuda, OPay)"
                      className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                    />
                    <input
                      type="text"
                      required
                      minLength={6}
                      value={bankSessionId}
                      onChange={(e) => setBankSessionId(e.target.value)}
                      placeholder="NIP Session ID / Bank Transfer Reference"
                      className="w-full rounded-lg border border-line bg-bg px-3 py-2 font-mono text-xs text-ink"
                    />

                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface-soft px-3 py-3 font-medium text-ink hover:border-brand">
                      <Upload className="h-4 w-4 text-brand" />
                      <span>
                        {uploadingReceipt
                          ? 'Uploading receipt...'
                          : receiptFileName
                            ? `Attached: ${receiptFileName}`
                            : 'Upload Transfer Receipt (Image / PDF)'}
                      </span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        disabled={uploadingReceipt}
                        onChange={handleReceiptUpload}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {checkoutError && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-2.5 text-red-900">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{checkoutError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitProof.isPending || uploadingReceipt}
                    className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink transition hover:bg-brand-hover disabled:opacity-50"
                  >
                    {submitProof.isPending
                      ? 'Submitting Proof...'
                      : 'Submit Transfer Proof for Verification'}
                  </button>

                  <Link
                    to="/account"
                    onClick={closeDrawer}
                    className="block text-center text-[11px] font-semibold text-ink-muted hover:text-ink"
                  >
                    Pay later from My Orders &rarr;
                  </Link>

                  {/* 1-Tap Ask Someone Else to Pay (Pay-for-Me) */}
                  {activeSession.orders[0] && (
                    <div className="rounded-xl border border-dashed border-brand/35 bg-emerald-soft/40 p-3.5 text-xs">
                      <p className="font-semibold text-ink">Want someone else to pay for this basket?</p>
                      {pfmShareUrl ? (
                        <div className="mt-2 space-y-2">
                          <p className="font-mono-tabular truncate rounded border border-line bg-surface px-2.5 py-1.5 text-[11px] text-brand">
                            {pfmShareUrl}
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleCopyText('pfm', pfmShareUrl)}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-semibold text-ink hover:border-brand"
                            >
                              {copiedKey === 'pfm' ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
                              {copiedKey === 'pfm' ? 'Copied' : 'Copy Link'}
                            </button>
                            <a
                              href={`https://wa.me/?text=${encodeURIComponent(
                                `Hi! Please help settle my BesideMall foodstuff order (${formatNairaFromKobo(
                                  activeSession.due_now_kobo
                                )}): ${pfmShareUrl}`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-emerald px-2.5 py-1.5 font-semibold text-white hover:opacity-90"
                            >
                              <Share2 className="h-3.5 w-3.5" /> WhatsApp
                            </a>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={createPayForMe.isPending}
                          onClick={async () => {
                            setCheckoutError(null);
                            try {
                              const res = await createPayForMe.mutateAsync({
                                orderId: activeSession.orders[0].order_id,
                              });
                              setPfmShareUrl(res.share_url);
                            } catch (err) {
                              setCheckoutError(
                                err instanceof Error ? err.message : 'Unable to generate Pay-for-Me link.'
                              );
                            }
                          }}
                          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-brand bg-surface px-3 py-2 font-semibold text-brand hover:bg-brand hover:text-brand-ink disabled:opacity-50"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                          {createPayForMe.isPending
                            ? 'Generating Secure Link...'
                            : 'Generate Pay-for-Me Link'}
                        </button>
                      )}
                    </div>
                  )}
                </form>
              ) : (
                <div className="space-y-3 rounded-xl border border-line bg-surface-soft p-4">
                  <p className="font-semibold text-ink">
                    Online Gateway ({PAYMENT_METHOD_LABELS[activeSession.payment_provider].title})
                  </p>
                  <p className="text-ink-muted">
                    Your order is reserved with reference{' '}
                    <strong>{activeSession.orders[0]?.payment_reference}</strong>. Complete payment
                    once the live {activeSession.payment_provider} checkout endpoint keys are added,
                    or manage this order in My Orders.
                  </p>
                  <Link
                    to="/account"
                    onClick={closeDrawer}
                    className="flex w-full items-center justify-center rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink"
                  >
                    View Order in My Account
                  </Link>
                </div>
              )}
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-ink-muted">
              Your foodstuff basket is empty. Add live vendor items to start.
            </div>
          ) : (
            /* STEP 1: BASKET REVIEW, ADDRESS & PAYMENT METHOD SELECTION */
            <div className="space-y-4">
              {items.map((item) => (
                <div
                  key={item.key}
                  className="rounded-xl border border-line bg-bg p-3.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">{item.title}</p>
                      <p className="mt-0.5 text-ink-muted">
                        {item.variantLabel} &mdash;{' '}
                        {formatWeightFromGrams(item.weightGrams * item.qty)}
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium capitalize text-brand">
                        Mode: {item.mode.replace(/_/g, ' ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove item"
                      onClick={() => removeItem(item.key)}
                      className="text-ink-muted hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <div className="inline-flex items-center rounded-md border border-line bg-surface">
                      <button
                        type="button"
                        onClick={() => updateQty(item.key, -1)}
                        className="px-2.5 py-1 font-semibold text-ink hover:bg-surface-soft"
                      >
                        -
                      </button>
                      <span className="tabular-naira px-2.5 text-xs font-semibold text-ink">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQty(item.key, 1)}
                        className="px-2.5 py-1 font-semibold text-ink hover:bg-surface-soft"
                      >
                        +
                      </button>
                    </div>
                    <span className="tabular-naira text-sm font-bold text-ink">
                      {formatNairaFromKobo(item.unitPriceKobo * item.qty)}
                    </span>
                  </div>
                </div>
              ))}

              {/* Server-Verified Totals */}
              <div className="rounded-xl border border-line bg-surface-soft p-3.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Total Measured Weight</span>
                  <span className="tabular-naira font-semibold text-ink">
                    {formatWeightFromGrams(displayWeightGrams)}
                  </span>
                </div>
                <div className="mt-1.5 flex justify-between">
                  <span className="text-ink-muted">Assigned Fleet Type</span>
                  <span className="font-semibold text-ink">
                    {vehicleType === 'bike'
                      ? `Dispatch Bike (<= ${platformSettings.maxBikeWeightKg} kg)`
                      : `Car / Van (> ${platformSettings.maxBikeWeightKg} kg)`}
                  </span>
                </div>
                <div className="mt-1.5 flex justify-between">
                  <span className="text-ink-muted">
                    Weight-Based Shipping ({selectedState})
                  </span>
                  <span className="tabular-naira font-semibold text-ink">
                    {displayDeliveryFeeKobo === 0
                      ? '₦0 Hub Pickup'
                      : formatNairaFromKobo(displayDeliveryFeeKobo)}
                  </span>
                </div>
                {appliedPromo && (
                  <div className="mt-1.5 flex justify-between text-emerald">
                    <span>Promo ({appliedPromo.code})</span>
                    <span className="tabular-naira font-semibold">
                      &minus;{formatNairaFromKobo(appliedPromo.discount_kobo)}
                    </span>
                  </div>
                )}
                <div className="mt-2.5 flex justify-between border-t border-line pt-2.5 text-sm">
                  <span className="font-bold text-ink">
                    {hasLockPayItems
                      ? `Due Today (${lockSummary.depositPct}% Lock & Pay)`
                      : 'Server-Verified Total'}
                  </span>
                  <span className="tabular-naira font-bold text-brand">
                    {formatNairaFromKobo(
                      Math.max(
                        100,
                        (hasLockPayItems ? lockSummary.depositKobo : displayGrandTotalKobo) -
                          (appliedPromo?.discount_kobo ?? 0)
                      )
                    )}
                  </span>
                </div>
              </div>

              {user && (
                <div className="rounded-xl border border-line bg-surface p-3 text-xs">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                      placeholder="Promo code (e.g. WELCOME1000)"
                      className="flex-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-mono text-xs text-ink"
                    />
                    <button
                      type="button"
                      disabled={validatePromo.isPending || !promoInput.trim()}
                      onClick={async () => {
                        setPromoMsg(null);
                        try {
                          const res = await validatePromo.mutateAsync({
                            code: promoInput.trim(),
                            subtotalKobo: displaySubtotalKobo,
                          });
                          setAppliedPromo(res);
                          setPromoMsg(
                            `Applied ${res.code} (-${formatNairaFromKobo(res.discount_kobo)})`
                          );
                        } catch (err) {
                          setAppliedPromo(null);
                          setPromoMsg(
                            err instanceof Error ? err.message : 'Invalid promo code.'
                          );
                        }
                      }}
                      className="rounded-lg border border-brand bg-brand/5 px-3 py-1.5 font-semibold text-brand hover:bg-brand/10 disabled:opacity-50"
                    >
                      Apply
                    </button>
                  </div>
                  {promoMsg && (
                    <p
                      className={`mt-1.5 text-[11px] ${
                        appliedPromo ? 'text-emerald' : 'text-red-600'
                      }`}
                    >
                      {promoMsg}
                    </p>
                  )}
                </div>
              )}

              {!user ? (
                <div className="space-y-3 rounded-xl border border-line bg-surface p-4 text-xs">
                  <p className="font-semibold text-ink">Sign in to complete checkout</p>
                  <p className="text-ink-muted">
                    Your basket stays ready while you verify your email code so we can hold your
                    stock and issue an official payment reference.
                  </p>
                  <Link
                    to="/auth"
                    onClick={closeDrawer}
                    className="flex w-full items-center justify-center rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink hover:bg-brand-hover"
                  >
                    Sign In / Create Account
                  </Link>
                </div>
              ) : (
                <form
                  onSubmit={handlePlaceOrder}
                  className="space-y-3.5 rounded-xl border border-line bg-surface p-4 text-xs"
                >
                  {/* Delivery Address Section */}
                  <div className="space-y-2.5 border-b border-line pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                        <MapPin className="h-3.5 w-3.5 text-brand" />
                        Delivery Address
                      </span>
                      {savedAddress && !isEditingAddress ? (
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingAddress(true);
                            setCheckoutError(null);
                          }}
                          className="font-semibold text-brand hover:underline"
                        >
                          Change
                        </button>
                      ) : savedAddress && isEditingAddress ? (
                        <button
                          type="button"
                          onClick={() => {
                            setIsEditingAddress(false);
                            setAddressDraft(savedAddress);
                            setSelectedState(savedAddress.state);
                            if (!hubStates.includes(savedAddress.state) && preferHubPickup) {
                              setPreferHubPickup(false);
                            }
                            setCheckoutError(null);
                          }}
                          className="font-semibold text-brand hover:underline"
                        >
                          Use saved address
                        </button>
                      ) : null}
                    </div>

                    {savedAddress && !isEditingAddress ? (
                      <div className="space-y-2 rounded-lg border border-line bg-surface-soft p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-ink">{savedAddress.fullName}</span>
                          <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand">
                            Saved Profile Address
                          </span>
                        </div>
                        <p className="text-ink-muted">{savedAddress.phone}</p>
                        <p className="text-ink">
                          {savedAddress.streetAddress}, {savedAddress.city}, {savedAddress.state}
                        </p>

                        <label className="flex cursor-pointer items-center gap-2 pt-1 font-medium text-ink">
                          <input
                            type="checkbox"
                            checked={confirmSavedAddress}
                            onChange={(e) => {
                              setConfirmSavedAddress(e.target.checked);
                              setCheckoutError(null);
                            }}
                            className="accent-brand"
                          />
                          Confirm delivery to this address
                        </label>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            required
                            value={addressDraft.fullName}
                            onChange={(e) =>
                              setAddressDraft((prev) => ({ ...prev, fullName: e.target.value }))
                            }
                            placeholder="Recipient full name"
                            className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                          />
                          <input
                            type="tel"
                            required
                            value={addressDraft.phone}
                            onChange={(e) =>
                              setAddressDraft((prev) => ({ ...prev, phone: e.target.value }))
                            }
                            placeholder="Phone number"
                            className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                          />
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <select
                            aria-label="Delivery state"
                            value={addressDraft.state}
                            onChange={(e) => handleStateSelection(e.target.value)}
                            className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                          >
                            {ALL_NIGERIA_STATES.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            required
                            value={addressDraft.city}
                            onChange={(e) =>
                              setAddressDraft((prev) => ({ ...prev, city: e.target.value }))
                            }
                            placeholder="City / LGA (e.g. Yaba)"
                            className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                          />
                        </div>
                        <input
                          type="text"
                          required
                          value={addressDraft.streetAddress}
                          onChange={(e) =>
                            setAddressDraft((prev) => ({ ...prev, streetAddress: e.target.value }))
                          }
                          placeholder="Street address & nearest landmark"
                          className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                        />
                        <label className="flex cursor-pointer items-center gap-2 text-ink-muted">
                          <input
                            type="checkbox"
                            checked={saveAsDefault}
                            onChange={(e) => setSaveAsDefault(e.target.checked)}
                            className="accent-brand"
                          />
                          Save as my default delivery address
                        </label>
                      </div>
                    )}

                    {supportsHubPickup && (
                      <label className="flex cursor-pointer items-center gap-2 text-ink-muted">
                        <input
                          type="checkbox"
                          checked={preferHubPickup}
                          onChange={(e) => setPreferHubPickup(e.target.checked)}
                          className="accent-brand"
                        />
                        Use BesideMall Hub Pickup in {activeAddressState} (₦0 delivery)
                      </label>
                    )}
                  </div>

                  {/* Owner-Controlled Payment Method Selection */}
                  <div className="space-y-2">
                    <p className="font-semibold text-ink">Payment Method</p>
                    {enabledMethods.length === 0 ? (
                      <p className="rounded-lg bg-amber-50 p-2.5 text-amber-950">
                        All payment methods are temporarily disabled in platform settings.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {enabledMethods.map((method) => {
                          const meta = PAYMENT_METHOD_LABELS[method];
                          const isSelected = selectedPaymentMethod === method;
                          return (
                            <label
                              key={method}
                              className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition ${
                                isSelected
                                  ? 'border-brand bg-brand/5'
                                  : 'border-line bg-surface-soft hover:border-line-strong'
                              }`}
                            >
                              <input
                                type="radio"
                                name="payment_provider"
                                checked={isSelected}
                                onChange={() => setSelectedPaymentMethod(method)}
                                className="mt-0.5 accent-brand"
                              />
                              <div className="min-w-0">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                                  {method === 'bank_transfer' ? (
                                    <Landmark className="h-3.5 w-3.5 text-brand" />
                                  ) : (
                                    <CreditCard className="h-3.5 w-3.5 text-brand" />
                                  )}
                                  {meta.title}
                                </span>
                                <p className="mt-0.5 text-[11px] text-ink-muted">{meta.subtitle}</p>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {checkoutError && (
                    <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-2.5 text-[11px] text-red-900">
                      <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{checkoutError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={createSession.isPending || enabledMethods.length === 0}
                    className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink transition hover:bg-brand-hover disabled:opacity-50"
                  >
                    {createSession.isPending
                      ? 'Reserving Stock...'
                      : `Place Order & Hold Stock (${platformSettings.stockHoldMinutes}m)`}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
