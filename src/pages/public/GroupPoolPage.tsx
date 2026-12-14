import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Check, Copy, Share2 } from 'lucide-react';
import { SHOWCASE_PRODUCTS } from '../../lib/catalogData.ts';
import {
  calculateGroupPoolShare,
  formatNairaFromKobo,
  formatWeightFromGrams,
  type PoolBillingMode,
  type PoolDeliveryMode,
  type PoolSelectionMode,
} from '../../lib/money.ts';
import { buildPoolShareUrl, buildPoolWhatsAppInvite } from '../../lib/shareLinks.ts';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useCart } from '../../context/CartContext.tsx';

export const GroupPoolPage: React.FC = () => {
  const { poolCode } = useParams<{ poolCode?: string }>();
  const normalizedCode = (poolCode ?? 'BM-POOL-9012').toUpperCase();

  const product =
    SHOWCASE_PRODUCTS.find((p) => p.openPoolCode === normalizedCode) ?? SHOWCASE_PRODUCTS[0];

  const { activeZone, selectedState, platformSettings, approvedPriceOverrides } = useSettings();
  const { addItem, setDrawerOpen } = useCart();

  const override = approvedPriceOverrides[product.id];
  const activeSoloPriceKobo = override ? override.soloPriceKobo : product.soloPriceKobo;
  const activeGroupPriceKobo =
    (override ? override.groupPriceKobo : product.groupPriceKobo) ?? activeSoloPriceKobo;

  const isChipInGift = normalizedCode.includes('GIFT');
  const [billingMode, setBillingMode] = useState<PoolBillingMode>('split_pay');
  const [selectionMode, setSelectionMode] = useState<PoolSelectionMode>('member_choice');
  const [deliveryMode, setDeliveryMode] = useState<PoolDeliveryMode>('single_drop');
  const [chosenVariantId, setChosenVariantId] = useState(product.variants[0].id);
  const [cardSignature, setCardSignature] = useState('');
  const [copied, setCopied] = useState(false);

  const chosenVariant =
    product.variants.find((v) => v.id === chosenVariantId) ?? product.variants[0];
  const remainingSlots = Math.max(1, product.groupTargetSlots - product.openPoolFilledSlots);

  const shareCalc = calculateGroupPoolShare({
    unitPriceKobo: activeGroupPriceKobo + chosenVariant.priceDeltaKobo,
    targetSlots: product.groupTargetSlots,
    memberSlots: 1,
    billingMode,
    deliveryMode,
    sharedZoneFeeKobo: activeZone.baseFeeKobo,
    individualZoneFeeKobo: activeZone.baseFeeKobo,
  });

  const shareUrl = buildPoolShareUrl(normalizedCode);
  const whatsappInvite = buildPoolWhatsAppInvite({
    poolCode: normalizedCode,
    productTitle: product.title,
    groupPriceKobo: activeGroupPriceKobo + chosenVariant.priceDeltaKobo,
    soloPriceKobo: activeSoloPriceKobo + chosenVariant.priceDeltaKobo,
    remainingSlots,
    billingMode,
    deliveryMode,
  });

  const handleCopy = async () => {
    await navigator.clipboard.writeText(shareUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleJoinPool = () => {
    addItem({
      key: `${product.id}-${chosenVariant.id}-pool-${normalizedCode}`,
      productId: product.id,
      variantId: chosenVariant.id,
      title: `${product.title} (Pool ${normalizedCode})`,
      variantLabel: chosenVariant.label,
      mode: isChipInGift ? 'chip_in_gift' : 'group_buy',
      qty: billingMode === 'creator_pays_all' ? product.groupTargetSlots : 1,
      unitPriceKobo: activeGroupPriceKobo + chosenVariant.priceDeltaKobo,
      weightGrams: chosenVariant.weightGrams,
      poolBillingMode: billingMode,
      poolSelectionMode: selectionMode,
      poolDeliveryMode: deliveryMode,
      giftNote: cardSignature.trim() || undefined,
    });
    setDrawerOpen(true);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      {/* Pool Selector Pills */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            {isChipInGift ? 'Chip-In Gift Pool' : 'Buy Together Pool'} &mdash; {normalizedCode}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink">{product.title}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {SHOWCASE_PRODUCTS.filter((p) => p.openPoolCode).map((p) => (
            <Link
              key={p.id}
              to={`/group/${p.openPoolCode}`}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                p.openPoolCode === normalizedCode
                  ? 'border-brand bg-brand text-brand-ink'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              {p.openPoolCode}
            </Link>
          ))}
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Visual & Progress */}
        <div className="space-y-5 lg:col-span-5">
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            <img
              src={product.imageUrl}
              alt={product.title}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>

          <div className="rounded-xl border border-line bg-surface p-4 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-ink">
                Pool Progress ({product.openPoolFilledSlots} of {product.groupTargetSlots} slots)
              </span>
              <span className="text-ink-muted">{product.poolHoursLeft}h remaining</span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-surface-soft">
              <div
                className="h-full rounded-full bg-brand"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((product.openPoolFilledSlots / product.groupTargetSlots) * 100)
                  )}%`,
                }}
              />
            </div>
            <p className="mt-2.5 leading-relaxed text-ink-muted">
              No waiting to pay: your slot locks stock immediately. If the pool expires unfilled,
              you choose between 100% Wallet credit, solo top-up, or Admin early fulfillment.
            </p>
          </div>
        </div>

        {/* Right: 3-Axis Pool Controls & Share */}
        <div className="space-y-5 lg:col-span-7">
          <div className="rounded-xl border border-line bg-surface p-5">
            <h2 className="text-base font-bold text-ink">Configure Pool Participation</h2>

            <div className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
              <div>
                <p className="mb-1 font-medium text-ink-muted">Billing Mode</p>
                <select
                  value={billingMode}
                  onChange={(e) => setBillingMode(e.target.value as PoolBillingMode)}
                  className="w-full rounded-lg border border-line bg-bg px-2.5 py-2 font-medium text-ink"
                >
                  <option value="split_pay">Split Pay (Each pays share)</option>
                  <option value="creator_pays_all">Creator Pays All</option>
                </select>
              </div>
              <div>
                <p className="mb-1 font-medium text-ink-muted">Item Selection</p>
                <select
                  value={selectionMode}
                  onChange={(e) => setSelectionMode(e.target.value as PoolSelectionMode)}
                  className="w-full rounded-lg border border-line bg-bg px-2.5 py-2 font-medium text-ink"
                >
                  <option value="member_choice">Member Picks Option</option>
                  <option value="creator_locked">Creator Locked</option>
                </select>
              </div>
              <div>
                <p className="mb-1 font-medium text-ink-muted">Delivery Mode</p>
                <select
                  value={deliveryMode}
                  onChange={(e) => setDeliveryMode(e.target.value as PoolDeliveryMode)}
                  className="w-full rounded-lg border border-line bg-bg px-2.5 py-2 font-medium text-ink"
                >
                  <option value="single_drop">One Shared Address</option>
                  <option value="individual_addresses">Separate Addresses</option>
                </select>
              </div>
            </div>

            {selectionMode === 'member_choice' && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-medium text-ink-muted">Your Pack Selection</p>
                <div className="flex flex-wrap gap-2">
                  {product.variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setChosenVariantId(v.id)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                        chosenVariantId === v.id
                          ? 'border-brand bg-brand/10 text-brand'
                          : 'border-line bg-surface-soft text-ink-muted'
                      }`}
                    >
                      {v.label} ({formatWeightFromGrams(v.weightGrams)})
                    </button>
                  ))}
                </div>
              </div>
            )}

            {isChipInGift && (
              <div className="mt-4">
                <p className="mb-1 text-xs font-medium text-ink-muted">
                  Sign the Shared Group Gift Card
                </p>
                <input
                  type="text"
                  maxLength={140}
                  value={cardSignature}
                  onChange={(e) => setCardSignature(e.target.value)}
                  placeholder="Add your personal birthday / appreciation note..."
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                />
              </div>
            )}

            <div className="mt-5 rounded-xl border border-line bg-surface-soft p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-ink-muted">
                  {shareCalc.isPayingFullPool
                    ? `Full pool (${product.groupTargetSlots} slots)`
                    : `Your share (1 slot) + ${
                        deliveryMode === 'single_drop' ? 'split drop fee' : selectedState
                      }`}
                </span>
                <span className="tabular-naira text-lg font-bold text-ink">
                  {formatNairaFromKobo(shareCalc.amountDueNowKobo)}
                </span>
              </div>
              <p className="mt-1 text-ink-muted">
                Pool Captain Reward:{' '}
                {platformSettings.poolCaptainRewardType === 'percent'
                  ? `${platformSettings.poolCaptainRewardValue}% Wallet cashback`
                  : 'Wallet credit'}{' '}
                once all {product.groupTargetSlots} slots complete.
              </p>
            </div>

            <button
              type="button"
              onClick={handleJoinPool}
              className="mt-4 w-full rounded-brand bg-brand px-5 py-3 text-sm font-semibold text-brand-ink transition hover:bg-brand-hover"
            >
              {billingMode === 'creator_pays_all' ? 'Pay Full Pool Now' : 'Claim & Pay My Slot'}
            </button>
          </div>

          {/* WhatsApp Invite Box */}
          <div className="rounded-xl border border-line bg-surface p-5 text-xs">
            <p className="font-semibold text-ink">Invite Friends or Neighbours via WhatsApp</p>
            <pre className="mt-2 whitespace-pre-wrap rounded-lg border border-line bg-bg p-3 font-sans text-xs leading-relaxed text-ink-muted">
              {whatsappInvite}
            </pre>
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 font-semibold text-ink hover:bg-surface-soft"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Link Copied' : 'Copy Invite Link'}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(whatsappInvite)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald px-3.5 py-2 font-semibold text-white hover:opacity-90"
              >
                <Share2 className="h-3.5 w-3.5" /> Share on WhatsApp
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
