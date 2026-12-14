import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Gift } from 'lucide-react';
import { ALL_NIGERIA_STATES, SHOWCASE_PRODUCTS } from '../../lib/catalogData.ts';
import { formatWeightFromGrams } from '../../lib/money.ts';

/**
 * Strictly Price-Hidden Surprise Gift Claim Experience (/gift/:giftCode).
 * Zero Naira figures or payment amounts may ever appear on this page.
 */
export const GiftClaimPage: React.FC = () => {
  const { giftCode } = useParams<{ giftCode: string }>();
  const code = (giftCode ?? 'BM-GIFT-3310').toUpperCase();
  const giftProduct = SHOWCASE_PRODUCTS[5]; // BesideMall Family Foodstuff Gift Box

  const [selectedVariantId, setSelectedVariantId] = useState(giftProduct.variants[0].id);
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [deliveryState, setDeliveryState] = useState('Lagos');
  const [deliveryCity, setDeliveryCity] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [claimed, setClaimed] = useState(false);

  const chosenVariant =
    giftProduct.variants.find((v) => v.id === selectedVariantId) ?? giftProduct.variants[0];

  const handleClaim = (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipientName.trim() || !recipientPhone.trim() || !deliveryAddress.trim()) return;
    setClaimed(true);
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="border-b border-line bg-tint px-6 py-6">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-accent">
            <Gift className="h-4 w-4" /> BesideMall Gift Drop &mdash; {code}
          </div>
          <h1 className="mt-2 text-2xl font-bold text-ink">
            Someone special sent you a foodstuff gift box.
          </h1>
          <p className="mt-2 rounded-xl border border-line bg-surface p-4 text-sm italic text-ink">
            &ldquo;Wishing the whole family an abundant, joyful month ahead. Enjoy these clean
            pantry staples with love.&rdquo;
            <span className="mt-1.5 block text-xs font-semibold not-italic text-ink-muted">
              &mdash; From Chinedu &amp; Family
            </span>
          </p>
        </div>

        <div className="grid gap-6 p-6 md:grid-cols-12">
          <div className="md:col-span-5">
            <img
              src={giftProduct.imageUrl}
              alt={giftProduct.title}
              className="aspect-[4/3] w-full rounded-xl border border-line object-cover"
            />
            <p className="mt-3 text-sm font-semibold text-ink">{giftProduct.title}</p>
            <p className="mt-1 text-xs text-ink-muted">
              Pack Weight: {formatWeightFromGrams(chosenVariant.weightGrams)} (All delivery fees
              prepaid by sender)
            </p>
          </div>

          <div className="md:col-span-7">
            {claimed ? (
              <div className="rounded-xl border border-emerald/30 bg-emerald-soft p-5 text-xs text-emerald">
                <div className="flex items-center gap-2 text-sm font-bold">
                  <CheckCircle2 className="h-5 w-5" /> Gift Claim Confirmed
                </div>
                <p className="mt-2 leading-relaxed">
                  Thank you, <strong>{recipientName}</strong>. Your{' '}
                  <strong>{chosenVariant.label}</strong> is scheduled for dispatch to{' '}
                  <strong>
                    {deliveryAddress}, {deliveryCity}, {deliveryState}
                  </strong>
                  . You will receive your 4-digit delivery PIN via SMS before arrival.
                </p>
              </div>
            ) : (
              <form onSubmit={handleClaim} className="space-y-3 text-xs">
                <div>
                  <p className="mb-1.5 font-semibold text-ink">Confirm Gift Option</p>
                  <div className="flex flex-wrap gap-2">
                    {giftProduct.variants.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`rounded-lg border px-3 py-1.5 font-medium ${
                          selectedVariantId === v.id
                            ? 'border-brand bg-brand/10 text-brand'
                            : 'border-line bg-surface-soft text-ink-muted'
                        }`}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Recipient full name"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                />
                <input
                  type="tel"
                  required
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="Recipient active phone number"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                />
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={deliveryState}
                    onChange={(e) => setDeliveryState(e.target.value)}
                    className="rounded-lg border border-line bg-bg px-3 py-2 text-ink"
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
                    value={deliveryCity}
                    onChange={(e) => setDeliveryCity(e.target.value)}
                    placeholder="City / Area"
                    className="rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="Full street address and nearest landmark"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                />
                <button
                  type="submit"
                  className="w-full rounded-brand bg-brand px-4 py-3 text-sm font-semibold text-brand-ink transition hover:bg-brand-hover"
                >
                  Confirm &amp; Claim Gift Delivery
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
