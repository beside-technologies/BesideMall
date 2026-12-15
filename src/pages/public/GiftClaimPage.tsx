import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CheckCircle2, Clock, Gift, ShieldCheck } from 'lucide-react';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { Button } from '../../components/ui/Button.tsx';
import { StateBlock } from '../../components/ui/StateBlock.tsx';
import { useClaimGiftDrop, useGiftDropByCode } from '../../hooks/useCommerceFlows.ts';

export const GiftClaimPage: React.FC = () => {
  const { giftCode } = useParams<{ giftCode: string }>();
  const { data: gift, isLoading, error } = useGiftDropByCode(giftCode);
  const claimGift = useClaimGiftDrop();

  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [stateName, setStateName] = useState('Lagos');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [claimErr, setClaimErr] = useState<string | null>(null);
  const [claimedNow, setClaimedNow] = useState(false);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gift) return;
    setClaimErr(null);
    try {
      await claimGift.mutateAsync({
        giftCode: gift.gift_code,
        recipientName: recipientName.trim(),
        recipientPhone: recipientPhone.trim(),
        state: stateName,
        city: city.trim(),
        address: address.trim(),
      });
      setClaimedNow(true);
    } catch (err) {
      setClaimErr(
        err instanceof Error ? err.message : 'Unable to claim this gift drop. Please try again.'
      );
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <StateBlock mode="loading" title="Loading your BesideMall gift drop" />
      </div>
    );
  }

  if (error || !gift) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <StateBlock
          mode="error"
          title="Gift claim link not found"
          description="Check that you copied the full BesideMall gift code, or contact the sender."
          action={
            <Link to="/catalog">
              <Button size="sm">Browse BesideMall</Button>
            </Link>
          }
        />
      </div>
    );
  }

  if (gift.claim_status === 'expired' || gift.claim_status === 'refunded_wallet') {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <StateBlock
          mode="empty"
          title="This gift link has expired"
          description="Unclaimed food gifts automatically return to the sender after the claim window closes."
          action={
            <Link to="/catalog">
              <Button size="sm">Visit Storefront</Button>
            </Link>
          }
        />
      </div>
    );
  }

  const isClaimed = claimedNow || gift.claim_status === 'claimed';

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-tint px-3 py-1 text-xs font-semibold text-accent">
            <Gift className="h-3.5 w-3.5" />
            {gift.hide_prices ? 'Price-Hidden Food Gift Drop' : 'BesideMall Food Gift Drop'}
          </span>
          {gift.expires_at && !isClaimed && (
            <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
              <Clock className="h-3.5 w-3.5" />
              Claim by {new Date(gift.expires_at).toLocaleDateString()}
            </span>
          )}
        </div>

        <h1 className="mt-4 text-2xl font-bold text-ink">
          {gift.sender_display_name} sent you a foodstuff gift!
        </h1>

        {gift.gift_message && (
          <blockquote className="mt-4 rounded-xl border-l-4 border-accent bg-tint/50 px-4 py-3 text-sm italic text-ink">
            &ldquo;{gift.gift_message}&rdquo;
          </blockquote>
        )}

        {/* Gift Items (Prices Strictly Hidden) */}
        <div className="mt-5 divide-y divide-line rounded-xl border border-line bg-bg px-4">
          {gift.items.map((item, idx) => {
            const img =
              (Array.isArray(item.image_urls) && item.image_urls[0]) ||
              '/images/products/garri-beans.jpg';
            return (
              <div key={idx} className="flex items-center gap-3.5 py-3">
                <img
                  src={img}
                  alt={item.title}
                  className="h-14 w-14 rounded-lg border border-line object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink">{item.title}</p>
                  <p className="text-xs text-ink-muted">
                    {item.variant_label} &times; {item.qty}
                  </p>
                </div>
                {gift.hide_prices || !item.line_total_kobo ? (
                  <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink-muted">
                    Gift
                  </span>
                ) : (
                  <span className="font-mono-tabular text-sm font-bold text-ink">
                    {formatNairaFromKobo(item.line_total_kobo)}
                  </span>
                )}
              </div>
            );
          })}
          {!gift.hide_prices && gift.total_kobo && (
            <div className="flex items-center justify-between py-3 text-sm font-bold">
              <span className="text-ink-muted">Gift Value</span>
              <span className="font-mono-tabular text-brand">
                {formatNairaFromKobo(gift.total_kobo)}
              </span>
            </div>
          )}
        </div>

        {isClaimed ? (
          <div className="mt-6 rounded-xl border border-emerald/30 bg-emerald-soft p-5 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald" />
            <h2 className="mt-2 text-lg font-bold text-ink">Gift Delivery Confirmed</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Your delivery address has been saved and sent to the verified BesideMall supplier for
              preparation and dispatch.
            </p>
          </div>
        ) : (
          <form onSubmit={handleClaim} className="mt-6 space-y-4">
            <p className="text-sm font-semibold text-ink">Where should we deliver your gift?</p>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="gift-name" className="block text-xs font-semibold text-ink">
                  Your Full Name
                </label>
                <input
                  id="gift-name"
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Recipient full name"
                  className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
                />
              </div>

              <div>
                <label htmlFor="gift-phone" className="block text-xs font-semibold text-ink">
                  Delivery Phone / WhatsApp
                </label>
                <input
                  id="gift-phone"
                  type="tel"
                  required
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="08031234567"
                  className="font-mono-tabular mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="gift-state" className="block text-xs font-semibold text-ink">
                  State
                </label>
                <select
                  id="gift-state"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3 text-sm text-ink"
                >
                  {ALL_NIGERIA_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="gift-city" className="block text-xs font-semibold text-ink">
                  City / LGA
                </label>
                <input
                  id="gift-city"
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="e.g. Ikeja, Wuse II"
                  className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
                />
              </div>
            </div>

            <div>
              <label htmlFor="gift-addr" className="block text-xs font-semibold text-ink">
                Street Address &amp; Landmark
              </label>
              <input
                id="gift-addr"
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House number, street, nearest bus stop"
                className="mt-1.5 h-11 w-full rounded-lg border border-line-strong bg-surface-soft px-3.5 text-sm text-ink"
              />
            </div>

            {claimErr && (
              <div className="rounded-lg border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-xs font-medium text-danger">
                {claimErr}
              </div>
            )}

            <div className="flex items-start gap-2 rounded-lg bg-surface-soft p-3 text-xs text-ink-muted">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
              <span>Your address is shared privately with our dispatch rider only - never publicly.</span>
            </div>

            <Button type="submit" size="lg" className="w-full" loading={claimGift.isPending}>
              Confirm Delivery Address &amp; Claim Gift
            </Button>
          </form>
        )}
      </div>
    </div>
  );
};
