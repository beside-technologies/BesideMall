import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Minus, Plus, Star, Users } from 'lucide-react';
import type { CatalogProduct } from '../../lib/catalogData.ts';
import {
  calculateLockAndPay,
  formatNairaFromKobo,
  formatWeightFromGrams,
} from '../../lib/money.ts';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useCart } from '../../context/CartContext.tsx';
import { useActiveBuyingRoom } from '../../context/ActiveBuyingRoomContext.tsx';
import { useAddBuyingGroupItem } from '../../hooks/useBuyingGroups.ts';

interface ProductCardProps {
  product: CatalogProduct;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product }) => {
  const { installmentSettings, activeZone, approvedPriceOverrides } = useSettings();
  const { items, addItem, updateQty } = useCart();
  const { activeRoom } = useActiveBuyingRoom();
  const addGroupItem = useAddBuyingGroupItem();
  const [roomAdded, setRoomAdded] = useState(false);
  const [roomErr, setRoomErr] = useState<string | null>(null);

  const override = approvedPriceOverrides[product.id];
  const activeSoloPriceKobo = override ? override.soloPriceKobo : product.soloPriceKobo;
  const activeGroupPriceKobo = override ? override.groupPriceKobo : product.groupPriceKobo;

  const defaultVariant = product.variants[0];
  const cartKey = `${product.id}-${defaultVariant.id}-solo`;
  const cartItem = items.find((i) => i.key === cartKey);

  const isSample = Boolean(product.isDemoSample);
  const isSoldOut = !isSample && (Boolean(product.isSoldOut) || defaultVariant.stockQty <= 0);
  const totalStock = product.totalAvailableStock ?? defaultVariant.stockQty;
  const isLowStock = !isSample && !isSoldOut && totalStock > 0 && totalStock <= 5;

  const isZoneBlocked =
    product.isPerishable &&
    product.allowedZoneCodes !== null &&
    !product.allowedZoneCodes.includes(activeZone.code);

  const canCheckout = !isSample && !isSoldOut && !isZoneBlocked;

  const lockPlan = calculateLockAndPay(activeSoloPriceKobo, {
    depositPct: installmentSettings.defaultDepositPct,
    windowMinDays: installmentSettings.defaultWindowMinDays,
    windowMaxDays: installmentSettings.defaultWindowMaxDays,
    graceHours: installmentSettings.defaultGraceHours,
  });

  const perKgKobo = Math.round((activeSoloPriceKobo * 1000) / Math.max(1, defaultVariant.weightGrams));
  const slotsLeft = Math.max(0, product.groupTargetSlots - product.openPoolFilledSlots);

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!canCheckout) return;
    addItem({
      key: cartKey,
      productId: product.id,
      variantId: defaultVariant.id,
      title: product.title,
      variantLabel: defaultVariant.label,
      mode: 'solo',
      qty: 1,
      unitPriceKobo: activeSoloPriceKobo,
      weightGrams: defaultVariant.weightGrams,
    });
  };

  const handleStep = (e: React.MouseEvent, delta: number) => {
    e.preventDefault();
    if (!canCheckout && delta > 0) return;
    updateQty(cartKey, delta);
  };

  const topTag = isSample
    ? { label: 'Preview', tone: 'bg-surface/95 text-ink-muted border border-line' }
    : isSoldOut
      ? { label: 'Sold Out', tone: 'bg-red-100 text-red-900 border border-red-200' }
      : isZoneBlocked
        ? { label: 'Metro Hubs only', tone: 'bg-surface/95 text-ink border border-line' }
        : activeGroupPriceKobo !== null
          ? { label: `Pool ${slotsLeft} left`, tone: 'bg-surface/95 text-ink border border-line' }
          : null;

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-card transition hover:border-line-strong hover:shadow-soft">
      <Link
        to={`/catalog/${product.slug}`}
        className="relative block aspect-[4/3] overflow-hidden bg-surface-soft"
      >
        <img
          src={product.imageUrl}
          alt={product.title}
          loading="lazy"
          className={`h-full w-full object-cover transition duration-300 group-hover:scale-[1.02] ${
            isSoldOut ? 'opacity-65 grayscale-[30%]' : ''
          }`}
        />
        {topTag && (
          <span
            className={`absolute left-3 top-3 rounded-md px-2.5 py-1 text-[11px] font-semibold shadow-sm ${topTag.tone}`}
          >
            {topTag.label}
          </span>
        )}
        {isLowStock && (
          <span className="absolute right-3 top-3 rounded-md bg-amber-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-sm">
            Only {totalStock} left
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="truncate">
            {formatWeightFromGrams(defaultVariant.weightGrams)} pack ({formatNairaFromKobo(perKgKobo)}
            /kg)
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-medium text-ink">
            <Star className="h-3 w-3 fill-amber-400 text-amber-500" />
            {product.vendor.overallScore.toFixed(1)}
          </span>
        </div>

        <Link
          to={`/catalog/${product.slug}`}
          className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug text-ink hover:text-brand"
        >
          {product.title}
        </Link>

        <Link
          to={`/store/${product.vendor.slug}`}
          className="mt-0.5 truncate text-[11px] text-ink-muted hover:text-brand"
        >
          {product.vendor.businessName} &middot; {product.vendor.pickupState}
        </Link>

        <div className="mt-3 flex items-baseline justify-between gap-2">
          <div>
            <p className="tabular-naira text-lg font-bold text-ink">
              {formatNairaFromKobo(activeSoloPriceKobo)}
            </p>
            {activeGroupPriceKobo !== null && (
              <p className="mt-0.5 text-xs text-emerald">
                Buy Together:{' '}
                <span className="tabular-naira font-semibold">
                  {formatNairaFromKobo(activeGroupPriceKobo)}
                </span>
              </p>
            )}
          </div>

          <div className="shrink-0">
            {isSample ? (
              <span
                title="Catalog preview listing — live vendor stock opening soon"
                className="inline-flex h-9 items-center rounded-brand border border-line bg-surface-soft px-3 text-[11px] font-medium text-ink-muted"
              >
                Preview
              </span>
            ) : isSoldOut ? (
              <button
                type="button"
                disabled
                className="inline-flex h-9 cursor-not-allowed items-center rounded-brand border border-line bg-surface-soft px-3 text-[11px] font-semibold text-ink-muted"
              >
                Sold Out
              </button>
            ) : isZoneBlocked ? null : cartItem ? (
              <div className="inline-flex h-9 items-center rounded-brand border border-brand bg-brand text-brand-ink">
                <button
                  type="button"
                  aria-label="Decrease quantity"
                  onClick={(e) => handleStep(e, -1)}
                  className="flex h-full w-8 items-center justify-center rounded-l-brand transition hover:bg-brand-hover"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="tabular-naira min-w-[24px] text-center text-xs font-semibold">
                  {cartItem.qty}
                </span>
                <button
                  type="button"
                  aria-label="Increase quantity"
                  onClick={(e) => handleStep(e, 1)}
                  className="flex h-full w-8 items-center justify-center rounded-r-brand transition hover:bg-brand-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleQuickAdd}
                className="inline-flex h-9 items-center gap-1 rounded-brand border border-line-strong bg-surface px-3.5 text-xs font-semibold text-ink transition hover:border-brand hover:bg-brand hover:text-brand-ink"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            )}
          </div>
        </div>

        {activeRoom && canCheckout && (
          <div className="mt-2.5">
            {activeRoom.productScope === 'single_vendor' &&
            activeRoom.vendorId &&
            product.vendor.id !== activeRoom.vendorId ? (
              <div className="rounded-lg border border-line bg-surface-soft px-2.5 py-1.5 text-[11px] text-ink-muted">
                Room locked to <strong>{activeRoom.vendorName}</strong>
              </div>
            ) : (
              <button
                type="button"
                disabled={addGroupItem.isPending}
                onClick={async (e) => {
                  e.preventDefault();
                  setRoomErr(null);
                  try {
                    await addGroupItem.mutateAsync({
                      groupId: activeRoom.id,
                      productId: product.id,
                      variantId: defaultVariant.id,
                      qty: activeRoom.quantityRule === 'equal_fixed' ? activeRoom.fixedQtyPerMember : 1,
                    });
                    setRoomAdded(true);
                    setTimeout(() => setRoomAdded(false), 2400);
                  } catch (err) {
                    setRoomErr(err instanceof Error ? err.message : 'Could not add to room');
                  }
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
                style={{ backgroundColor: activeRoom.accentHex || '#0F3D3E' }}
              >
                {roomAdded ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Added to {activeRoom.name}
                  </>
                ) : (
                  <>
                    <Users className="h-3.5 w-3.5" /> Add to {activeRoom.name}
                  </>
                )}
              </button>
            )}
            {roomErr && <p className="mt-1 text-[11px] font-medium text-red-600">{roomErr}</p>}
          </div>
        )}

        <div className="mt-3 border-t border-line pt-2.5 text-xs text-ink-muted">
          {product.allowLockPay && installmentSettings.isEnabled ? (
            <div className="flex items-center justify-between">
              <span>Lock &amp; Pay ({lockPlan.depositPct}% deposit)</span>
              <span className="tabular-naira font-medium text-ink">
                {formatNairaFromKobo(lockPlan.depositKobo)}
              </span>
            </div>
          ) : (
            <span>Fresh dispatch to Metro Hubs</span>
          )}
        </div>
      </div>
    </article>
  );
};
