import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { SHOWCASE_PRODUCTS, resolveZoneForState } from '../../lib/catalogData.ts';
import {
  calculateWeightBasedDeliveryFee,
  formatNairaFromKobo,
  formatWeightFromGrams,
} from '../../lib/money.ts';
import { useSettings } from '../../context/SettingsContext.tsx';

export const PayForMePage: React.FC = () => {
  const { code } = useParams<{ code: string }>();
  const shareCode = (code ?? 'BM-PFM-4109').toUpperCase();
  const { bankAccounts } = useSettings();

  const requesterName = 'Amaka Nwosu';
  const destinationState = 'Enugu';
  const zone = resolveZoneForState(destinationState, false);

  const requestedItems = [
    { product: SHOWCASE_PRODUCTS[0], qty: 1 },
    { product: SHOWCASE_PRODUCTS[2], qty: 1 },
  ];

  const itemsSubtotal = requestedItems.reduce((sum, i) => sum + i.product.soloPriceKobo * i.qty, 0);
  const totalGrams = requestedItems.reduce((sum, i) => sum + i.product.weightGrams * i.qty, 0);
  const shippingFee = calculateWeightBasedDeliveryFee(
    totalGrams,
    zone.baseFeeKobo,
    zone.perKgFeeKobo
  );
  const grandTotal = itemsSubtotal + shippingFee;

  const [payerName, setPayerName] = useState('');
  const [submitted, setSubmitted] = useState(false);

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="rounded-2xl border border-line bg-surface p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand">
          Pay For Me Verified Cart &mdash; {shareCode}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-ink">
          {requesterName} asked you to pay for this BesideMall foodstuff order
        </h1>
        <p className="mt-1 text-xs text-ink-muted">
          Pay directly into BesideMall&rsquo;s verified corporate account. Funds stay protected in
          Escrow until pre-dispatch photo proof and doorstep delivery are confirmed.
        </p>

        <div className="mt-5 divide-y divide-line rounded-xl border border-line bg-bg">
          {requestedItems.map(({ product, qty }) => (
            <div key={product.id} className="flex items-center justify-between gap-4 p-4 text-xs">
              <div className="flex items-center gap-3">
                <img
                  src={product.imageUrl}
                  alt={product.title}
                  className="h-12 w-16 rounded-lg border border-line object-cover"
                />
                <div>
                  <p className="font-semibold text-ink">{product.title}</p>
                  <p className="text-ink-muted">
                    Qty {qty} &mdash; {formatWeightFromGrams(product.weightGrams * qty)}
                  </p>
                </div>
              </div>
              <span className="tabular-naira font-bold text-ink">
                {formatNairaFromKobo(product.soloPriceKobo * qty)}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded-xl border border-line bg-surface-soft p-4 text-xs">
          <div className="flex justify-between">
            <span className="text-ink-muted">
              Shipping ({destinationState}, {formatWeightFromGrams(totalGrams)})
            </span>
            <span className="tabular-naira font-semibold text-ink">
              {formatNairaFromKobo(shippingFee)}
            </span>
          </div>
          <div className="mt-2 flex justify-between border-t border-line pt-2 text-sm font-bold text-ink">
            <span>Total to Pay</span>
            <span className="tabular-naira text-brand">{formatNairaFromKobo(grandTotal)}</span>
          </div>
        </div>

        {submitted ? (
          <div className="mt-5 flex items-center gap-2 rounded-xl border border-emerald/30 bg-emerald-soft p-4 text-xs font-medium text-emerald">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Thank you, {payerName}. Your transfer proof for {shareCode} has been queued for
              Finance verification.
            </span>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSubmitted(true);
            }}
            className="mt-5 space-y-3 text-xs"
          >
            {bankAccounts.filter((b) => b.isActive).length > 0 && (
              <div className="rounded-lg bg-surface-soft p-3">
                {bankAccounts
                  .filter((b) => b.isActive)
                  .map((b) => (
                    <div key={b.id}>
                      <strong>{b.bankName}</strong> &mdash; {b.accountName} ({b.accountNumber})
                    </div>
                  ))}
              </div>
            )}
            <input
              type="text"
              required
              value={payerName}
              onChange={(e) => setPayerName(e.target.value)}
              placeholder="Your name (sender)"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2.5 text-ink"
            />
            <button
              type="submit"
              className="w-full rounded-brand bg-brand px-4 py-3 text-sm font-semibold text-brand-ink transition hover:bg-brand-hover"
            >
              Confirm Payment Transfer for {requesterName}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
