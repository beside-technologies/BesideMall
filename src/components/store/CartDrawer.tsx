import React, { useState } from 'react';
import { CheckCircle2, Trash2, X } from 'lucide-react';
import { useCart } from '../../context/CartContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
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
    activeZone,
    platformSettings,
    installmentSettings,
    bankAccounts,
  } = useSettings();

  const [checkoutSubmitted, setCheckoutSubmitted] = useState<string | null>(null);
  const [senderName, setSenderName] = useState('');
  const [senderBank, setSenderBank] = useState('');
  const [receiptFileName, setReceiptFileName] = useState<string | null>(null);

  if (!isDrawerOpen) return null;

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

  const handleCheckoutSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ref = `BM-PAY-${Math.floor(100000 + Math.random() * 900000)}`;
    setCheckoutSubmitted(
      `Order reference ${ref} created (${formatWeightFromGrams(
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
