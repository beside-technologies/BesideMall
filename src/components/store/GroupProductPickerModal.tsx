import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Minus,
  Plus,
  Search,
  ShoppingBasket,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { useCatalogCategories, useCatalogProducts } from '../../hooks/useCatalog.ts';
import type { CatalogProduct } from '../../lib/catalogData.ts';
import { formatNairaFromKobo as formatNaira } from '../../lib/money.ts';
import { Button } from '../ui/Button.tsx';

interface GroupProductPickerModalProps {
  open: boolean;
  groupName: string;
  vendorSlug?: string | null;
  vendorName?: string | null;
  quantityRule?: 'member_choice' | 'equal_fixed';
  fixedQtyPerMember?: number;
  onClose: () => void;
  onAdd: (payload: {
    productId: string;
    variantId: string;
    qty: number;
    note?: string;
  }) => Promise<void>;
}

export const GroupProductPickerModal: React.FC<GroupProductPickerModalProps> = ({
  open,
  groupName,
  vendorSlug = null,
  vendorName = null,
  quantityRule = 'member_choice',
  fixedQtyPerMember = 1,
  onClose,
  onAdd,
}) => {
  const isFixedQty = quantityRule === 'equal_fixed';
  const [search, setSearch] = useState('');
  const [categorySlug, setCategorySlug] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState<CatalogProduct | null>(null);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [qty, setQty] = useState<number>(1);
  const [note, setNote] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [justAddedTitle, setJustAddedTitle] = useState<string | null>(null);

  const { data: categories = [] } = useCatalogCategories();
  const { products, isLoading } = useCatalogProducts({
    query: search,
    categorySlug,
    vendorSlug: vendorSlug || undefined,
    limit: 40,
    allowDemoFill: false,
  });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!selectedProduct) return;
    const firstVar = selectedProduct.variants[0];
    setSelectedVariantId(firstVar?.id ?? '');
    setQty(isFixedQty ? Math.max(1, fixedQtyPerMember) : 1);
    setNote('');
    setErrorMsg(null);
  }, [selectedProduct, isFixedQty, fixedQtyPerMember]);

  const activeVariant = useMemo(() => {
    if (!selectedProduct) return null;
    return (
      selectedProduct.variants.find((v) => v.id === selectedVariantId) ??
      selectedProduct.variants[0] ??
      null
    );
  }, [selectedProduct, selectedVariantId]);

  const computedUnitKobo = useMemo(() => {
    if (!selectedProduct) return 0;
    const base = selectedProduct.groupPriceKobo ?? selectedProduct.soloPriceKobo;
    return base + (activeVariant?.priceDeltaKobo ?? 0);
  }, [selectedProduct, activeVariant]);

  if (!open) return null;

  const handleConfirmAdd = async () => {
    if (!selectedProduct || !activeVariant) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onAdd({
        productId: selectedProduct.id,
        variantId: activeVariant.id,
        qty,
        note: note.trim() || undefined,
      });
      setJustAddedTitle(`${qty}× ${selectedProduct.title}`);
      setSelectedProduct(null);
      setTimeout(() => setJustAddedTitle(null), 2600);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not add item to group basket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add foodstuff to buying group"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-surface border border-line shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4 bg-surface">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand">
              <ShoppingBasket className="h-3.5 w-3.5" />
              {vendorName ? `Store: ${vendorName}` : 'Add Any Foodstuff'}
            </div>
            <h2 className="truncate font-display text-lg font-bold text-ink">
              Pick items for {groupName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line text-ink-muted hover:bg-surface-subtle hover:text-ink transition-colors"
            aria-label="Close product picker"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Toast confirmation when item is added */}
        {justAddedTitle && (
          <div className="flex items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-900 px-5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4 shrink-0" />
              Added <strong>{justAddedTitle}</strong> to the shared basket! Add more or close when done.
            </span>
            <button
              type="button"
              onClick={onClose}
              className="font-semibold underline underline-offset-2"
            >
              Done
            </button>
          </div>
        )}

        {/* Search + Category Pills */}
        <div className="space-y-3 border-b border-line bg-surface-soft/60 px-5 py-3.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search rice, palm oil, honey beans, garri, tomatoes, frozen chicken..."
              className="w-full rounded-xl border border-line bg-surface py-2.5 pl-10 pr-4 text-sm text-ink placeholder:text-ink-subtle focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
              autoFocus
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
            <button
              type="button"
              onClick={() => setCategorySlug('all')}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                categorySlug === 'all'
                  ? 'bg-brand text-brand-ink'
                  : 'bg-surface border border-line text-ink-muted hover:text-ink'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat.slug}
                type="button"
                onClick={() => setCategorySlug(cat.slug)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  categorySlug === cat.slug
                    ? 'bg-brand text-brand-ink'
                    : 'bg-surface border border-line text-ink-muted hover:text-ink'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {selectedProduct ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setSelectedProduct(null)}
                className="text-xs font-semibold text-brand hover:underline"
              >
                ← Back to all products
              </button>

              <div className="flex flex-col sm:flex-row gap-4 rounded-2xl border border-line bg-surface-soft/50 p-4">
                <img
                  src={selectedProduct.imageUrl}
                  alt={selectedProduct.title}
                  className="h-28 w-28 shrink-0 rounded-xl object-cover border border-line bg-surface"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                      <Store className="h-3.5 w-3.5" />
                      {selectedProduct.vendor.businessName}
                    </span>
                    {selectedProduct.groupPriceKobo &&
                      selectedProduct.groupPriceKobo < selectedProduct.soloPriceKobo && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                          <Sparkles className="h-3 w-3" />
                          Group Price Unlocked
                        </span>
                      )}
                  </div>
                  <h3 className="font-display text-base font-bold text-ink">
                    {selectedProduct.title}
                  </h3>
                  <p className="text-xs text-ink-muted line-clamp-2">
                    {selectedProduct.description}
                  </p>
                  <div className="flex items-baseline gap-2 pt-1">
                    <span className="font-mono-tabular text-lg font-bold text-brand">
                      {formatNaira(computedUnitKobo)}
                    </span>
                    {selectedProduct.groupPriceKobo &&
                      selectedProduct.groupPriceKobo < selectedProduct.soloPriceKobo && (
                        <span className="font-mono-tabular text-xs text-ink-subtle line-through">
                          {formatNaira(
                            selectedProduct.soloPriceKobo + (activeVariant?.priceDeltaKobo ?? 0)
                          )}
                        </span>
                      )}
                    <span className="text-xs text-ink-subtle">/ {activeVariant?.label}</span>
                  </div>
                </div>
              </div>

              {/* Variants */}
              {selectedProduct.variants.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-ink-muted mb-2">
                    Choose Pack / Size
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {selectedProduct.variants.map((v) => {
                      const active = v.id === activeVariant?.id;
                      const out = v.stockQty <= 0;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          disabled={out}
                          onClick={() => setSelectedVariantId(v.id)}
                          className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-all ${
                            active
                              ? 'border-brand bg-brand/10 text-brand ring-1 ring-brand'
                              : 'border-line bg-surface text-ink hover:border-line-strong'
                          } ${out ? 'opacity-45 line-through cursor-not-allowed' : ''}`}
                        >
                          {v.label}
                          {v.priceDeltaKobo !== 0 && (
                            <span className="ml-1.5 font-mono-tabular opacity-75">
                              ({v.priceDeltaKobo > 0 ? '+' : ''}
                              {formatNaira(v.priceDeltaKobo)})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quantity & Note */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-ink-muted mb-2">
                    Quantity {isFixedQty ? '(Equal for Everyone)' : ''}
                  </label>
                  {isFixedQty ? (
                    <div className="inline-flex h-10 items-center gap-2 rounded-xl border border-brand/30 bg-brand/8 px-3.5 text-xs font-semibold text-brand">
                      Fixed {fixedQtyPerMember}× per member
                    </div>
                  ) : (
                    <div className="inline-flex items-center rounded-xl border border-line bg-surface">
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        className="flex h-10 w-10 items-center justify-center text-ink-muted hover:text-ink"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <span className="w-12 text-center font-mono-tabular text-sm font-bold text-ink">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setQty((q) =>
                            Math.min(activeVariant?.stockQty ? Math.min(activeVariant.stockQty, 100) : 100, q + 1)
                          )
                        }
                        className="flex h-10 w-10 items-center justify-center text-ink-muted hover:text-ink"
                        aria-label="Increase quantity"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-ink-muted mb-2">
                    Note for vendor / group (optional)
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="e.g. Pack separately, ripe plantain please"
                    className="w-full h-10 rounded-xl border border-line bg-surface px-3.5 text-sm text-ink placeholder:text-ink-subtle focus:border-brand focus:outline-none"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
                <div>
                  <div className="text-xs text-ink-muted">Line total</div>
                  <div className="font-mono-tabular text-lg font-bold text-ink">
                    {formatNaira(computedUnitKobo * qty)}
                  </div>
                </div>
                <Button
                  variant="primary"
                  size="lg"
                  loading={submitting}
                  disabled={!activeVariant || activeVariant.stockQty <= 0}
                  onClick={handleConfirmAdd}
                >
                  <Plus className="h-4 w-4" />
                  Add to Group Basket
                </Button>
              </div>
            </div>
          ) : isLoading ? (
            <div className="flex flex-col items-center justify-center py-14 text-ink-muted">
              <Loader2 className="h-6 w-6 animate-spin text-brand mb-2" />
              <p className="text-sm">Loading live marketplace catalog…</p>
            </div>
          ) : products.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line p-10 text-center">
              <ShoppingBasket className="mx-auto h-8 w-8 text-ink-subtle mb-2" />
              <p className="text-sm font-semibold text-ink">No live products matched</p>
              <p className="text-xs text-ink-muted mt-1">
                Try clearing your search or switching category. Only verified, in-stock vendor listings can be added to a Buying Group.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {products.map((prod) => {
                const effectiveKobo = prod.groupPriceKobo ?? prod.soloPriceKobo;
                const hasGroupDiscount =
                  prod.groupPriceKobo !== null && prod.groupPriceKobo < prod.soloPriceKobo;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    disabled={prod.isSoldOut}
                    onClick={() => setSelectedProduct(prod)}
                    className={`group flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 text-left transition-all hover:border-brand/60 hover:shadow-md ${
                      prod.isSoldOut ? 'opacity-50 cursor-not-allowed' : ''
                    }`}
                  >
                    <img
                      src={prod.imageUrl}
                      alt={prod.title}
                      className="h-16 w-16 shrink-0 rounded-xl object-cover border border-line bg-surface-soft"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-ink group-hover:text-brand transition-colors">
                        {prod.title}
                      </div>
                      <div className="truncate text-[11px] text-ink-muted">
                        {prod.vendor.businessName} · {prod.unitLabel}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <span className="font-mono-tabular text-sm font-bold text-brand">
                          {formatNaira(effectiveKobo)}
                        </span>
                        {hasGroupDiscount && (
                          <span className="rounded-md bg-amber-100 dark:bg-amber-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                            Group Deal
                          </span>
                        )}
                        {prod.isSoldOut && (
                          <span className="rounded-md bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                            Sold Out
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-subtle text-brand group-hover:bg-brand group-hover:text-brand-ink transition-colors">
                      <Plus className="h-4 w-4" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
