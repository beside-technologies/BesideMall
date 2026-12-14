import React from 'react';
import { Link } from 'react-router-dom';
import { Minus, Plus } from 'lucide-react';
import type { CatalogProduct } from '../../lib/catalogData.ts';
import {
  calculateLockAndPay,
  formatNairaFromKobo,
  formatWeightFromGrams,
} from '../../lib/money.ts';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useCart } from '../../context/CartContext.tsx';

interface ProductCardProps {
  product: CatalogProduct;
}

export const ProductCard: React.FC<ProductCardProps> = ({ product }) => {
  const { installmentSettings, activeZone, approvedPriceOverrides } = useSettings();
  const { items, addItem, updateQty } = useCart();

  const override = approvedPriceOverrides[product.id];
  const activeSoloPriceKobo = override ? override.soloPriceKobo : product.soloPriceKobo;
  const activeGroupPriceKobo = override ? override.groupPriceKobo : product.groupPriceKobo;

  const defaultVariant = product.variants[0];
  const cartKey = `${product.id}-${defaultVariant.id}-solo`;
  const cartItem = items.find((i) => i.key === cartKey);

  const isZoneBlocked =
    product.isPerishable &&
    product.allowedZoneCodes !== null &&
    !product.allowedZoneCodes.includes(activeZone.code);

  const lockPlan = calculateLockAndPay(activeSoloPriceKobo, {
    depositPct: installmentSettings.defaultDepositPct,
    windowMinDays: installmentSettings.defaultWindowMinDays,
    windowMaxDays: installmentSettings.defaultWindowMaxDays,
    graceHours: installmentSettings.defaultGraceHours,
  });

  const perKgKobo = Math.round((activeSoloPriceKobo * 1000) / defaultVariant.weightGrams);
  const slotsLeft = Math.max(0, product.groupTargetSlots - product.openPoolFilledSlots);

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isZoneBlocked) return;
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
    updateQty(cartKey, delta);
  };

  const topTag = isZoneBlocked
    ? 'Metro Hubs only'
    : activeGroupPriceKobo !== null
      ? `Pool ${slotsLeft} left`
      : null;

  return (
    <article className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface transition hover:border-line-strong">
      <Link
        to={`/catalog/${product.slug}`}
        className="relative block aspect-[4/3] overflow-hidden bg-surface-soft"
      >
        <img
          src={product.imageUrl}
          alt={product.title}
          loading="lazy"
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
        />
        {topTag && (
          <span className="absolute left-3 top-3 rounded-md bg-surface/95 px-2.5 py-1 text-[11px] font-medium text-ink shadow-sm">
            {topTag}
          </span>
        )}
      </Link>

      <div className="flex flex-1 flex-col p-4">
        <p className="text-xs text-ink-muted">
          {formatWeightFromGrams(defaultVariant.weightGrams)} pack ({formatNairaFromKobo(perKgKobo)}
          /kg)
        </p>
        <Link
          to={`/catalog/${product.slug}`}
          className="mt-0.5 line-clamp-2 text-[15px] font-semibold leading-snug text-ink hover:text-brand"
        >
          {product.title}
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

          {!isZoneBlocked && (
            <div className="shrink-0">
              {cartItem ? (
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
          )}
        </div>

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
