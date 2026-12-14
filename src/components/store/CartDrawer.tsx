import React, { useEffect, useState } from 'react';
import { CheckCircle2, MapPin, Trash2, X } from 'lucide-react';
import { useCart } from '../../context/CartContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { ALL_NIGERIA_STATES, DELIVERY_ZONES } from '../../lib/catalogData.ts';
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

  const [checkoutSubmitted, setCheckoutSubmitted] = useState<string | null>(null);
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
  const [addressError, setAddressError] = useState<string | null>(null);
  const [senderName, setSenderName] = useState('');
  const [senderBank, setSenderBank] = useState('');
  const [receiptFileName, setReceiptFileName] = useState<string | null>(null);

  const hubStates = DELIVERY_ZONES[0]?.states ?? [];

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
      setAddressError(null);
    }

    void hydrateAddress();
    return () => {
      active = false;
    };
  }, [isDrawerOpen, setSelectedState, user?.id]);

  if (!isDrawerOpen) return null;

  const activeAddressState =
    !isEditingAddress && savedAddress ? savedAddress.state : addressDraft.state;
  const supportsHubPickup = hubStates.includes(activeAddressState);

  const deliveryFeeKobo =
    items.length === 0
      ? 0
      : calculateWeightBasedDeliveryFee(
          totalWeightGrams,
          activeZone.baseFeeKobo,
          activeZone.perKgFeeKobo
        );

  const vehicleType = selectRequiredVehicleType(
    totalWeightGrams,
    platformSettings.maxBikeWeightKg
  );

  const grandTotalKobo = subtotalKobo + deliveryFeeKobo;
  const hasLockPayItems = items.some((i) => i.mode === 'lock_pay');
  const lockSummary = calculateLockAndPay(grandTotalKobo, {
    depositPct: installmentSettings.defaultDepositPct,
    windowMinDays: installmentSettings.defaultWindowMinDays,
    windowMaxDays: installmentSettings.defaultWindowMaxDays,
    graceHours: installmentSettings.defaultGraceHours,
  });

  const activeBanks = bankAccounts.filter((b) => b.isActive);

  const handleStateSelection = (nextState: string) => {
    setAddressDraft((prev) => ({ ...prev, state: nextState }));
    setSelectedState(nextState);
    if (!hubStates.includes(nextState) && preferHubPickup) {
      setPreferHubPickup(false);
    }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressError(null);

    const usingSaved = Boolean(!isEditingAddress && savedAddress);
    const effectiveAddress = usingSaved && savedAddress ? savedAddress : addressDraft;

    if (usingSaved) {
      if (!confirmSavedAddress) {
        setAddressError('Please confirm delivery to your saved address or click Change.');
        return;
      }
    } else {
      if (!isValidDeliveryAddress(effectiveAddress)) {
        setAddressError(
          'Please enter recipient full name, phone, state, city/LGA, and street address.'
        );
        return;
      }
      if (saveAsDefault) {
        await saveDeliveryAddress(effectiveAddress, user?.id);
        setSavedAddress(effectiveAddress);
      }
    }

    const ref = `BM-PAY-${Math.floor(100000 + Math.random() * 900000)}`;
    setCheckoutSubmitted(
      `Order reference ${ref} created for delivery to ${effectiveAddress.city}, ${effectiveAddress.state} (${formatWeightFromGrams(
        totalWeightGrams
      )} via ${vehicleType === 'bike' ? 'Dispatch Bike' : 'Car / Van'}). Awaiting Finance verification.`
    );
    clearCart();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="text-base font-bold text-ink">Your Basket</h2>
            <p className="text-xs text-ink-muted">
              Destination: {selectedState} ({activeZone.name})
            </p>
          </div>
          <button
            type="button"
            aria-label="Close basket"
            onClick={() => {
              setDrawerOpen(false);
              setCheckoutSubmitted(null);
            }}
            className="rounded-lg p-1.5 text-ink-muted hover:bg-surface-soft hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Items */}
        <div className="flex-1 overflow-y-auto p-5">
          {checkoutSubmitted ? (
            <div className="rounded-xl border border-emerald/30 bg-emerald-soft p-4 text-xs text-emerald">
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Transfer Proof Submitted</span>
              </div>
              <p className="mt-2 leading-relaxed">{checkoutSubmitted}</p>
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-ink-muted">
              Your foodstuff basket is empty. Add rice, produce, oils, or a gift hamper to start.
            </div>
          ) : (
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
                        {item.variantLabel} &mdash; {formatWeightFromGrams(item.weightGrams * item.qty)}
                      </p>
                      <p className="mt-0.5 text-[11px] font-medium text-brand">
                        Mode: {item.mode.replace('_', ' ')}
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

              {/* Weight & Vehicle Summary */}
              <div className="rounded-xl border border-line bg-surface-soft p-3.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-ink-muted">Total Measured Weight</span>
                  <span className="tabular-naira font-semibold text-ink">
                    {formatWeightFromGrams(totalWeightGrams)}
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
                    {deliveryFeeKobo === 0 ? '₦0 Hub Pickup' : formatNairaFromKobo(deliveryFeeKobo)}
                  </span>
                </div>
                <div className="mt-2.5 flex justify-between border-t border-line pt-2.5 text-sm">
                  <span className="font-bold text-ink">
                    {hasLockPayItems ? `Due Today (${lockSummary.depositPct}% Lock & Pay)` : 'Total'}
                  </span>
                  <span className="tabular-naira font-bold text-brand">
                    {formatNairaFromKobo(hasLockPayItems ? lockSummary.depositKobo : grandTotalKobo)}
                  </span>
                </div>
              </div>

              {/* Corporate Bank Transfer Checkout */}
              <form onSubmit={handleCheckoutSubmit} className="space-y-3 rounded-xl border border-line bg-surface p-4 text-xs">
                {/* Delivery Address Section (Temu / AliExpress style) */}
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
                          setAddressError(null);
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
                          setAddressError(null);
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
                            setAddressError(null);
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

                  {addressError && (
                    <p className="rounded-md bg-red-500/10 px-2.5 py-1.5 text-[11px] font-medium text-red-600">
                      {addressError}
                    </p>
                  )}
                </div>

                <p className="font-semibold text-ink">Direct Corporate Bank Transfer</p>
                {activeBanks.length === 0 ? (
                  <p className="text-ink-muted">
                    Add an active corporate bank account in Owner Settings to display settlement
                    account details here.
                  </p>
                ) : (
                  <div className="space-y-1.5 rounded-lg bg-surface-soft p-2.5">
                    {activeBanks.map((b) => (
                      <div key={b.id}>
                        <strong className="text-ink">{b.bankName}</strong> &mdash; {b.accountName}{' '}
                        <span className="tabular-naira font-semibold text-brand">
                          ({b.accountNumber})
                        </span>
                      </div>
                    ))}
                  </div>
                )}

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
                  placeholder="Sender bank (e.g., GTBank, Kuda)"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                />
                <label className="block">
                  <span className="text-ink-muted">Upload transfer receipt (image/PDF)</span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) =>
                      setReceiptFileName(e.target.files?.[0]?.name ?? null)
                    }
                    className="mt-1 block w-full text-[11px] text-ink-muted"
                  />
                  {receiptFileName && (
                    <span className="mt-1 block text-[11px] text-emerald">
                      Attached: {receiptFileName}
                    </span>
                  )}
                </label>
                <button
                  type="submit"
                  className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink transition hover:bg-brand-hover"
                >
                  Submit Transfer Proof ({platformSettings.stockHoldMinutes}m Hold)
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
