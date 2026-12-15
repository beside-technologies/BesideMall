import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ImagePlus, Minus, Plus, Star, Users } from 'lucide-react';
import {
  INITIAL_PRODUCT_REVIEWS,
  type ProductReviewItem,
  type ReviewMediaItem,
} from '../../lib/catalogData.ts';
import {
  calculateGroupPoolShare,
  calculateLockAndPay,
  formatNairaFromKobo,
  formatWeightFromGrams,
  type PoolBillingMode,
  type PoolDeliveryMode,
  type PoolSelectionMode,
} from '../../lib/money.ts';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useCart } from '../../context/CartContext.tsx';
import { useActiveBuyingRoom } from '../../context/ActiveBuyingRoomContext.tsx';
import { useAddBuyingGroupItem } from '../../hooks/useBuyingGroups.ts';
import { useCatalogRealtimeSync, useProductBySlug } from '../../hooks/useCatalog.ts';
import { useProductReviews, useSubmitProductReview } from '../../hooks/useGrowth.ts';
import { useCreateGroupPool } from '../../hooks/useCommerceFlows.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { usePageSeo } from '../../lib/seo.ts';

type PurchaseTab = 'solo' | 'group' | 'lock' | 'gift';

export const ProductDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const createGroupPool = useCreateGroupPool();
  useCatalogRealtimeSync();
  const { data: product, isLoading } = useProductBySlug(slug);

  const {
    installmentSettings,
    platformSettings,
    activeZone,
    selectedState,
    approvedPriceOverrides,
  } = useSettings();
  const { addItem } = useCart();
  const { activeRoom } = useActiveBuyingRoom();
  const addGroupItem = useAddBuyingGroupItem();
  const { user } = useAuth();
  const { data: liveReviews } = useProductReviews(product?.id);
  const submitReviewMutation = useSubmitProductReview();

  usePageSeo({
    title: product ? product.title : 'Foodstuff Listing',
    description: product?.description,
    canonicalPath: slug ? `/catalog/${slug}` : '/catalog',
    jsonLd: product
      ? {
          '@type': 'Product',
          name: product.title,
          description: product.description,
          image: product.imageUrl,
          offers: {
            '@type': 'Offer',
            priceCurrency: 'NGN',
            price: (product.soloPriceKobo / 100).toFixed(2),
            availability: product.isSoldOut
              ? 'https://schema.org/OutOfStock'
              : 'https://schema.org/InStock',
          },
        }
      : null,
  });

  const [variantId, setVariantId] = useState<string>('');
  const [useCustomKg, setUseCustomKg] = useState<boolean>(false);
  const [customGrams, setCustomGrams] = useState<number>(1000);
  const [tab, setTab] = useState<PurchaseTab>('solo');

  // 3-Axis Buy Together Configuration
  const [billingMode, setBillingMode] = useState<PoolBillingMode>('split_pay');
  const [selectionMode, setSelectionMode] = useState<PoolSelectionMode>('member_choice');
  const [deliveryMode, setDeliveryMode] = useState<PoolDeliveryMode>('single_drop');

  // Gift Drop options
  const [giftMode, setGiftMode] = useState<'direct' | 'surprise_claim' | 'chip_in'>('surprise_claim');
  const [giftMessage, setGiftMessage] = useState<string>('');
  const [includeGiftWrap, setIncludeGiftWrap] = useState<boolean>(true);
  const [addedBanner, setAddedBanner] = useState<string | null>(null);

  // Verified Buyer Reviews with Photo/Video uploads
  const [reviews, setReviews] = useState<ProductReviewItem[]>([]);
  const [reviewerName, setReviewerName] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [pendingMedia, setPendingMedia] = useState<ReviewMediaItem[]>([]);
  const [mediaError, setMediaError] = useState<string | null>(null);

  useEffect(() => {
    if (!product) return;
    setVariantId(product.variants[0]?.id ?? '');
    setCustomGrams(product.minOrderGrams);
    setUseCustomKg(false);
    setTab(product.groupPriceKobo !== null ? 'group' : 'solo');
    setAddedBanner(null);
    setReviews(
      product.isDemoSample ? INITIAL_PRODUCT_REVIEWS.filter((r) => r.productId === product.id) : []
    );
  }, [product?.id]);

  const displayedReviews = useMemo(() => {
    if (product?.isDemoSample) return reviews;
    if (liveReviews && liveReviews.length > 0) return liveReviews;
    return reviews;
  }, [product?.isDemoSample, liveReviews, reviews]);

  const override = product ? approvedPriceOverrides[product.id] : undefined;
  const baseSoloPriceKobo = product
    ? override
      ? override.soloPriceKobo
      : product.soloPriceKobo
    : 0;
  const baseGroupPriceKobo = product
    ? override
      ? override.groupPriceKobo
      : product.groupPriceKobo
    : null;

  const selectedVariant = product
    ? product.variants.find((v) => v.id === variantId) ?? product.variants[0]
    : null;

  const effectiveWeightGrams = selectedVariant
    ? useCustomKg
      ? customGrams
      : selectedVariant.weightGrams
    : 1000;

  const soloUnitKobo = useMemo(() => {
    if (!product || !selectedVariant) return 0;
    const variantTotal = baseSoloPriceKobo + selectedVariant.priceDeltaKobo;
    if (!useCustomKg) return variantTotal;
    return Math.round((baseSoloPriceKobo * customGrams) / Math.max(1, product.weightGrams));
  }, [product, baseSoloPriceKobo, selectedVariant, useCustomKg, customGrams]);

  const groupUnitKobo = useMemo(() => {
    if (!product || !selectedVariant) return 0;
    const baseGrp = baseGroupPriceKobo ?? baseSoloPriceKobo;
    const variantTotal = baseGrp + selectedVariant.priceDeltaKobo;
    if (!useCustomKg) return variantTotal;
    return Math.round((baseGrp * customGrams) / Math.max(1, product.weightGrams));
  }, [product, baseGroupPriceKobo, baseSoloPriceKobo, selectedVariant, useCustomKg, customGrams]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="grid animate-pulse gap-8 lg:grid-cols-12">
          <div className="h-96 rounded-2xl border border-line bg-surface lg:col-span-5" />
          <div className="h-96 rounded-2xl border border-line bg-surface lg:col-span-7" />
        </div>
      </div>
    );
  }

  if (!product || !selectedVariant) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 text-center">
        <div className="rounded-2xl border border-line bg-surface p-8">
          <h1 className="text-xl font-bold text-ink">Listing Unavailable</h1>
          <p className="mt-2 text-sm text-ink-muted">
            This product is no longer published or its supplier is currently paused.
          </p>
          <Link
            to="/catalog"
            className="mt-5 inline-flex items-center gap-1.5 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Foodstuff Aisle
          </Link>
        </div>
      </div>
    );
  }

  const isSample = Boolean(product.isDemoSample);
  const isSoldOut = !isSample && (Boolean(product.isSoldOut) || selectedVariant.stockQty <= 0);

  const lockPlan = calculateLockAndPay(soloUnitKobo + activeZone.baseFeeKobo, {
    depositPct: installmentSettings.defaultDepositPct,
    windowMinDays: installmentSettings.defaultWindowMinDays,
    windowMaxDays: installmentSettings.defaultWindowMaxDays,
    graceHours: installmentSettings.defaultGraceHours,
  });

  const poolShare = calculateGroupPoolShare({
    unitPriceKobo: groupUnitKobo,
    targetSlots: product.groupTargetSlots,
    memberSlots: 1,
    billingMode,
    deliveryMode,
    sharedZoneFeeKobo: activeZone.baseFeeKobo,
    individualZoneFeeKobo: activeZone.baseFeeKobo,
  });

  const isZoneBlocked =
    product.isPerishable &&
    product.allowedZoneCodes !== null &&
    !product.allowedZoneCodes.includes(activeZone.code);

  const isCheckoutDisabled = isSample || isSoldOut || isZoneBlocked;

  const handleReviewFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setMediaError(null);
    const files = Array.from(e.target.files ?? []);
    const next: ReviewMediaItem[] = [];
    for (const file of files) {
      if (file.size > 5 * 1024 * 1024) {
        setMediaError(`"${file.name}" exceeds the 5 MB limit per media upload.`);
        continue;
      }
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) continue;

      const uploaded = await uploadBesideMallFile('product-media', 'reviews', file);
      if (uploaded.ok && (uploaded.previewUrl || uploaded.path)) {
        next.push({
          id: `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: isVideo ? 'video' : 'image',
          url: uploaded.previewUrl || uploaded.path,
          caption: file.name,
        });
      } else if (uploaded.error) {
        setMediaError(uploaded.error);
      }
    }
    setPendingMedia((prev) => [...prev, ...next].slice(0, 4));
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBody.trim()) return;
    setMediaError(null);

    if (!product.isDemoSample && user) {
      try {
        await submitReviewMutation.mutateAsync({
          productId: product.id,
          rating: reviewRating,
          title: reviewTitle.trim() || 'Product review',
          body: reviewBody.trim(),
          media: pendingMedia,
        });
        setReviewerName('');
        setReviewTitle('');
        setReviewBody('');
        setPendingMedia([]);
        setAddedBanner('Your review has been published.');
        return;
      } catch (err) {
        setMediaError(err instanceof Error ? err.message : 'Unable to submit review.');
        return;
      }
    }

    if (!product.isDemoSample && !user) {
      setMediaError('Please sign in first to submit a product review.');
      return;
    }

    const item: ProductReviewItem = {
      id: `rev-${Date.now()}`,
      productId: product.id,
      reviewerName: reviewerName.trim() || 'Sample Shopper',
      rating: reviewRating,
      title: reviewTitle.trim() || 'Sample review',
      body: reviewBody.trim(),
      createdAt: new Date().toISOString().slice(0, 10),
      isVerifiedPurchase: false,
      media: pendingMedia,
    };
    setReviews((prev) => [item, ...prev]);
    setReviewerName('');
    setReviewTitle('');
    setReviewBody('');
    setPendingMedia([]);
  };

  const handleAddToCart = () => {
    if (isCheckoutDisabled) return;
    const weightLabel = useCustomKg
      ? `Custom ${formatWeightFromGrams(effectiveWeightGrams)}`
      : selectedVariant.label;

    if (tab === 'group') {
      addItem({
        key: `${product.id}-${selectedVariant.id}-${effectiveWeightGrams}-group-${billingMode}-${deliveryMode}`,
        productId: product.id,
        variantId: selectedVariant.id,
        title: product.title,
        variantLabel: weightLabel,
        mode: 'group_buy',
        qty: billingMode === 'creator_pays_all' ? product.groupTargetSlots : 1,
        unitPriceKobo: groupUnitKobo,
        weightGrams: effectiveWeightGrams,
        poolBillingMode: billingMode,
        poolSelectionMode: selectionMode,
        poolDeliveryMode: deliveryMode,
      });
      setAddedBanner(
        `Added Buy Together (${formatWeightFromGrams(effectiveWeightGrams)}, ${
          billingMode === 'creator_pays_all' ? 'Creator Pays All' : 'Split Pay'
        }) to your basket.`
      );
      return;
    }

    if (tab === 'lock') {
      addItem({
        key: `${product.id}-${selectedVariant.id}-${effectiveWeightGrams}-lock`,
        productId: product.id,
        variantId: selectedVariant.id,
        title: product.title,
        variantLabel: weightLabel,
        mode: 'lock_pay',
        qty: 1,
        unitPriceKobo: soloUnitKobo,
        weightGrams: effectiveWeightGrams,
      });
      setAddedBanner(
        `Added Lock & Pay (${lockPlan.depositPct}% deposit = ${formatNairaFromKobo(
          lockPlan.depositKobo
        )}) to your basket.`
      );
      return;
    }

    if (tab === 'gift') {
      addItem({
        key: `${product.id}-${selectedVariant.id}-${effectiveWeightGrams}-gift-${giftMode}`,
        productId: product.id,
        variantId: selectedVariant.id,
        title: product.title,
        variantLabel: weightLabel,
        mode:
          giftMode === 'chip_in'
            ? 'chip_in_gift'
            : giftMode === 'surprise_claim'
              ? 'gift_claim'
              : 'gift_direct',
        qty: 1,
        unitPriceKobo:
          soloUnitKobo + (includeGiftWrap ? platformSettings.giftWrapFeeKobo : 0),
        weightGrams: effectiveWeightGrams,
        giftNote: giftMessage,
      });
      setAddedBanner('Added price-hidden Gift Drop to your basket.');
      return;
    }

    addItem({
      key: `${product.id}-${selectedVariant.id}-${effectiveWeightGrams}-solo`,
      productId: product.id,
      variantId: selectedVariant.id,
      title: product.title,
      variantLabel: weightLabel,
      mode: 'solo',
      qty: 1,
      unitPriceKobo: soloUnitKobo,
      weightGrams: effectiveWeightGrams,
    });
    setAddedBanner(`Added ${formatWeightFromGrams(effectiveWeightGrams)} to your basket.`);
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link
        to="/catalog"
        className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Foodstuff Aisle
      </Link>

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Product Visual + 4-Factor Scorecard */}
        <div className="space-y-5 lg:col-span-5">
          <div className="overflow-hidden rounded-2xl border border-line bg-surface">
            <img
              src={product.imageUrl}
              alt={product.title}
              className="aspect-[4/3] w-full object-cover"
            />
          </div>

          <div>
            <p className="text-xs font-medium text-ink-muted">
              {product.categoryName} &mdash; {formatWeightFromGrams(effectiveWeightGrams)} selected
            </p>
            <h1 className="mt-1 text-2xl font-bold text-ink">{product.title}</h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-muted">{product.description}</p>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <p className="text-xs text-ink-muted">Verified Supplier</p>
                <Link
                  to={`/store/${product.vendor.slug}`}
                  className="text-sm font-semibold text-brand hover:underline"
                >
                  {product.vendor.businessName} (Visit Store)
                </Link>
              </div>
              <span className="tabular-naira rounded-md bg-surface-soft px-2.5 py-1 text-sm font-bold text-brand">
                {product.vendor.overallScore.toFixed(2)} / 5.0
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-lg bg-surface-soft px-3 py-2">
                <span className="text-ink-muted">Neatness of items</span>
                <p className="tabular-naira font-semibold text-ink">
                  {product.vendor.neatnessAvg.toFixed(1)} / 5.0
                </p>
              </div>
              <div className="rounded-lg bg-surface-soft px-3 py-2">
                <span className="text-ink-muted">Timely delivery span</span>
                <p className="tabular-naira font-semibold text-ink">
                  {product.vendor.timelinessAvg.toFixed(1)} / 5.0
                </p>
              </div>
              <div className="rounded-lg bg-surface-soft px-3 py-2">
                <span className="text-ink-muted">Packaged conditions</span>
                <p className="tabular-naira font-semibold text-ink">
                  {product.vendor.packagingAvg.toFixed(1)} / 5.0
                </p>
              </div>
              <div className="rounded-lg bg-surface-soft px-3 py-2">
                <span className="text-ink-muted">Quality of items</span>
                <p className="tabular-naira font-semibold text-ink">
                  {product.vendor.qualityAvg.toFixed(1)} / 5.0
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Pack & Custom KG Measurement + Multi-Mode Selector */}
        <div className="space-y-5 lg:col-span-7">
          <div className="rounded-xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-ink-muted">
                Pack Size &amp; KG Measurement
              </p>
              {product.isVariableWeight && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-brand">
                  <input
                    type="checkbox"
                    checked={useCustomKg}
                    onChange={(e) => setUseCustomKg(e.target.checked)}
                    className="accent-brand"
                  />
                  Order by custom kg
                </label>
              )}
            </div>

            {!useCustomKg ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {product.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVariantId(v.id)}
                    className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
                      variantId === v.id
                        ? 'border-brand bg-brand/10 text-brand'
                        : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                    }`}
                  >
                    {v.label}{' '}
                    {v.priceDeltaKobo > 0 && `(+${formatNairaFromKobo(v.priceDeltaKobo)})`}
                  </button>
                ))}
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-soft p-3">
                <div className="text-xs">
                  <p className="font-semibold text-ink">Custom Weight (Digital Scale Verified)</p>
                  <p className="text-ink-muted">
                    Step: {formatWeightFromGrams(product.stepGrams)} (min{' '}
                    {formatWeightFromGrams(product.minOrderGrams)})
                  </p>
                </div>
                <div className="inline-flex items-center rounded-lg border border-line bg-surface">
                  <button
                    type="button"
                    onClick={() =>
                      setCustomGrams((g) => Math.max(product.minOrderGrams, g - product.stepGrams))
                    }
                    className="px-3 py-2 text-ink hover:bg-surface-soft"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <span className="tabular-naira min-w-[68px] text-center text-sm font-bold text-ink">
                    {formatWeightFromGrams(customGrams)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCustomGrams((g) => g + product.stepGrams)}
                    className="px-3 py-2 text-ink hover:bg-surface-soft"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            <p className="mt-2.5 text-xs text-ink-muted">
              Measured weight: <strong className="text-ink">{formatWeightFromGrams(effectiveWeightGrams)}</strong>.
              Vendor scale tolerance capped at {platformSettings.weightTolerancePct}% before
              dispatch.
            </p>
          </div>

          {/* 4-Mode Selector */}
          <div className="rounded-xl border border-line bg-surface p-5">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setTab('solo')}
                className={`rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition ${
                  tab === 'solo'
                    ? 'border-brand bg-brand text-brand-ink'
                    : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                }`}
              >
                <div>Buy Solo</div>
                <div className="tabular-naira mt-0.5 text-[11px] opacity-90">
                  {formatNairaFromKobo(soloUnitKobo)}
                </div>
              </button>

              {baseGroupPriceKobo !== null && (
                <button
                  type="button"
                  onClick={() => setTab('group')}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition ${
                    tab === 'group'
                      ? 'border-brand bg-brand text-brand-ink'
                      : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                  }`}
                >
                  <div>Buy Together</div>
                  <div className="tabular-naira mt-0.5 text-[11px] opacity-90">
                    {formatNairaFromKobo(groupUnitKobo)}
                  </div>
                </button>
              )}

              {product.allowLockPay && installmentSettings.isEnabled && (
                <button
                  type="button"
                  onClick={() => setTab('lock')}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition ${
                    tab === 'lock'
                      ? 'border-brand bg-brand text-brand-ink'
                      : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                  }`}
                >
                  <div>Lock &amp; Pay</div>
                  <div className="tabular-naira mt-0.5 text-[11px] opacity-90">
                    {installmentSettings.defaultDepositPct}% today
                  </div>
                </button>
              )}

              {product.allowGiftDrop && (
                <button
                  type="button"
                  onClick={() => setTab('gift')}
                  className={`rounded-lg border px-3 py-2.5 text-left text-xs font-semibold transition ${
                    tab === 'gift'
                      ? 'border-brand bg-brand text-brand-ink'
                      : 'border-line bg-surface-soft text-ink-muted hover:text-ink'
                  }`}
                >
                  <div>Gift Drop</div>
                  <div className="mt-0.5 text-[11px] opacity-90">Price hidden</div>
                </button>
              )}
            </div>

            <div className="mt-5 space-y-4">
              {tab === 'group' && (
                <div className="space-y-4 rounded-xl border border-line bg-surface-soft p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">Buy Together Pool Options</p>
                      <p className="text-xs text-ink-muted">
                        Open pool {product.openPoolCode} has {product.openPoolFilledSlots} of{' '}
                        {product.groupTargetSlots} slots filled.
                      </p>
                    </div>
                    <span className="text-xs font-medium text-emerald">
                      Captain reward:{' '}
                      {platformSettings.poolCaptainRewardType === 'percent'
                        ? `${platformSettings.poolCaptainRewardValue}% Wallet credit`
                        : 'Wallet credit'}
                    </span>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <p className="mb-1 text-xs font-medium text-ink-muted">1. Who pays?</p>
                      <select
                        value={billingMode}
                        onChange={(e) => setBillingMode(e.target.value as PoolBillingMode)}
                        className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-medium text-ink"
                      >
                        <option value="split_pay">Everyone pays their share</option>
                        <option value="creator_pays_all">
                          Creator pays all ({product.groupTargetSlots} slots)
                        </option>
                      </select>
                    </div>

                    <div>
                      <p className="mb-1 text-xs font-medium text-ink-muted">2. Item selection</p>
                      <select
                        value={selectionMode}
                        onChange={(e) => setSelectionMode(e.target.value as PoolSelectionMode)}
                        className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-medium text-ink"
                      >
                        <option value="member_choice">Members pick their option</option>
                        <option value="creator_locked">Locked same item for all</option>
                      </select>
                    </div>

                    <div>
                      <p className="mb-1 text-xs font-medium text-ink-muted">3. Delivery address</p>
                      <select
                        value={deliveryMode}
                        onChange={(e) => setDeliveryMode(e.target.value as PoolDeliveryMode)}
                        className="w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-medium text-ink"
                      >
                        <option value="single_drop">One shared address (split fee)</option>
                        <option value="individual_addresses">Separate addresses</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-xs">
                    <span className="text-ink-muted">
                      {poolShare.isPayingFullPool
                        ? `Paying all ${product.groupTargetSlots} slots + delivery`
                        : `Your 1-slot share + delivery (${
                            deliveryMode === 'single_drop' ? 'split fee' : selectedState
                          })`}
                    </span>
                    <span className="tabular-naira text-base font-bold text-ink">
                      {formatNairaFromKobo(poolShare.amountDueNowKobo)}
                    </span>
                  </div>
                </div>
              )}

              {tab === 'lock' && (
                <div className="space-y-3 rounded-xl border border-line bg-surface-soft p-4">
                  <p className="text-sm font-semibold text-ink">
                    Lock &amp; Pay (Price &amp; Stock Shield)
                  </p>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    Lock today&rsquo;s price and reserve stock by paying{' '}
                    <strong className="text-ink">{lockPlan.depositPct}%</strong> now. Complete the
                    balance within{' '}
                    <strong className="text-ink">
                      {lockPlan.windowMinDays} to {lockPlan.windowMaxDays} days
                    </strong>{' '}
                    ({lockPlan.graceHours}h grace). Missed balances convert 100% of your deposit
                    to BesideMall Wallet credit.
                  </p>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-line bg-surface p-3">
                      <span className="text-ink-muted">Due Today ({lockPlan.depositPct}%)</span>
                      <p className="tabular-naira mt-0.5 text-base font-bold text-ink">
                        {formatNairaFromKobo(lockPlan.depositKobo)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-line bg-surface p-3">
                      <span className="text-ink-muted">
                        Balance ({lockPlan.windowMinDays}&ndash;{lockPlan.windowMaxDays} days)
                      </span>
                      <p className="tabular-naira mt-0.5 text-base font-bold text-ink">
                        {formatNairaFromKobo(lockPlan.balanceKobo)}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {tab === 'gift' && (
                <div className="space-y-3 rounded-xl border border-line bg-surface-soft p-4">
                  <p className="text-sm font-semibold text-ink">
                    Gift Drop (Prices Hidden from Recipient)
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      { id: 'surprise_claim', label: 'Surprise Claim Link' },
                      { id: 'direct', label: 'Direct Address Drop' },
                      { id: 'chip_in', label: 'Chip-In Gift Pool' },
                    ].map((gm) => (
                      <button
                        key={gm.id}
                        type="button"
                        onClick={() =>
                          setGiftMode(gm.id as 'direct' | 'surprise_claim' | 'chip_in')
                        }
                        className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                          giftMode === gm.id
                            ? 'border-brand bg-brand text-brand-ink'
                            : 'border-line bg-surface text-ink-muted hover:text-ink'
                        }`}
                      >
                        {gm.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={giftMessage}
                    onChange={(e) => setGiftMessage(e.target.value)}
                    placeholder="Write a personal note to print on their card (max 300 characters)..."
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={includeGiftWrap}
                      onChange={(e) => setIncludeGiftWrap(e.target.checked)}
                      className="accent-brand"
                    />
                    Include gift hamper wrap (+
                    <span className="tabular-naira">
                      {formatNairaFromKobo(platformSettings.giftWrapFeeKobo)}
                    </span>
                    )
                  </label>
                </div>
              )}

              {tab === 'solo' && (
                <div className="rounded-xl border border-line bg-surface-soft p-4 text-xs leading-relaxed text-ink-muted">
                  Direct dispatch to <strong className="text-ink">{selectedState}</strong> (
                  {activeZone.name}, {activeZone.etaMinDays}&ndash;{activeZone.etaMaxDays} business
                  days). Includes mandatory Pre-Dispatch Packing Photo and{' '}
                  {platformSettings.escrowInspectionHours}-hour Escrow protection.
                </div>
              )}

              {isSample && (
                <div className="rounded-lg border border-amber-400/60 bg-amber-50 p-3 text-xs text-amber-950">
                  <strong>Sample Catalog Preview:</strong> Checkout is disabled on sample listings.
                  Only live approved vendor products can be added to your basket.
                </div>
              )}

              {isSoldOut && (
                <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-900">
                  <strong>Sold Out:</strong> This pack size currently has 0 units in stock. Check
                  another variant or check back when the vendor restocks.
                </div>
              )}

              {isZoneBlocked && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                  Fresh produce cannot ship to <strong>{selectedState}</strong>. Switch to Lagos,
                  Abuja (FCT), Ibadan (Oyo), or Port Harcourt (Rivers) at checkout.
                </div>
              )}

              <button
                type="button"
                disabled={isCheckoutDisabled}
                onClick={handleAddToCart}
                className="flex w-full items-center justify-center rounded-brand bg-brand px-5 py-3 text-sm font-semibold text-brand-ink transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSample
                  ? 'Sample Preview — Checkout Disabled'
                  : isSoldOut
                    ? 'Sold Out'
                    : tab === 'gift'
                      ? 'Add Gift Drop to Basket'
                      : 'Add to Basket'}
              </button>

              {activeRoom && !isSample && !isSoldOut && (
                <button
                  type="button"
                  disabled={
                    addGroupItem.isPending ||
                    (activeRoom.productScope === 'single_vendor' &&
                      Boolean(activeRoom.vendorId) &&
                      product.vendor.id !== activeRoom.vendorId)
                  }
                  onClick={async () => {
                    try {
                      const qty =
                        activeRoom.quantityRule === 'equal_fixed'
                          ? activeRoom.fixedQtyPerMember
                          : 1;
                      await addGroupItem.mutateAsync({
                        groupId: activeRoom.id,
                        productId: product.id,
                        variantId: selectedVariant.id,
                        qty,
                      });
                      setAddedBanner(`Added ${qty}× to Buying Room "${activeRoom.name}".`);
                    } catch (err) {
                      setAddedBanner(
                        err instanceof Error ? err.message : 'Could not add to Buying Room.'
                      );
                    }
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-brand px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: activeRoom.accentHex || '#0F3D3E' }}
                >
                  <Users className="h-4 w-4" />
                  <span>
                    {activeRoom.productScope === 'single_vendor' &&
                    activeRoom.vendorId &&
                    product.vendor.id !== activeRoom.vendorId
                      ? `Room locked to ${activeRoom.vendorName}`
                      : `Add to Buying Room: ${activeRoom.name}`}
                  </span>
                </button>
              )}

              {tab === 'group' && !isSample && !isSoldOut && (
                <button
                  type="button"
                  disabled={createGroupPool.isPending}
                  onClick={async () => {
                    if (!user) {
                      navigate(`/auth?next=${encodeURIComponent(`/catalog/${product.slug}`)}`);
                      return;
                    }
                    try {
                      const res = await createGroupPool.mutateAsync({
                        productId: product.id,
                        variantId: selectedVariant.id,
                        billingMode,
                        selectionMode,
                        deliveryMode,
                      });
                      navigate(`/group/${res.pool_code}`);
                    } catch (err) {
                      setAddedBanner(
                        err instanceof Error ? err.message : 'Unable to launch live pool.'
                      );
                    }
                  }}
                  className="flex w-full items-center justify-center rounded-brand border border-brand bg-emerald-soft/60 px-5 py-3 text-sm font-semibold text-brand transition hover:bg-emerald-soft disabled:opacity-50"
                >
                  {createGroupPool.isPending
                    ? 'Launching Live Pool...'
                    : 'Launch Live Pool & Get Invite Link'}
                </button>
              )}

              {addedBanner && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald/30 bg-emerald-soft px-3 py-2 text-xs font-medium text-emerald">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{addedBanner}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Verified Buyer Reviews with Photo & Video Upload */}
      <section className="mt-12 border-t border-line pt-10">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h2 className="text-xl font-bold text-ink">Verified Buyer Reviews</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Real photos and short unboxing clips uploaded by verified BesideMall customers.
            </p>

            <div className="mt-5 space-y-4">
              {displayedReviews.length === 0 ? (
                <div className="rounded-xl border border-line bg-surface p-6 text-xs text-ink-muted">
                  No reviews yet for this foodstuff item. Be the first verified buyer to share
                  photos or a short video!
                </div>
              ) : (
                displayedReviews.map((rev) => (
                  <article
                    key={rev.id}
                    className="rounded-xl border border-line bg-surface p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-ink">{rev.title}</p>
                        <p className="text-xs text-ink-muted">
                          {rev.reviewerName} &mdash; Verified Purchase ({rev.createdAt})
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-md bg-surface-soft px-2 py-1 text-xs font-bold text-ink">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        {rev.rating.toFixed(1)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-ink-muted">{rev.body}</p>

                    {rev.media.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-2.5">
                        {rev.media.map((m) =>
                          m.type === 'video' ? (
                            <video
                              key={m.id}
                              src={m.url}
                              controls
                              className="h-28 w-44 rounded-lg border border-line object-cover"
                            />
                          ) : (
                            <img
                              key={m.id}
                              src={m.url}
                              alt={m.caption ?? 'Buyer review photo'}
                              className="h-24 w-28 rounded-lg border border-line bg-surface-soft object-cover"
                            />
                          )
                        )}
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          </div>

          {/* Write a Review with Photo/Video */}
          <div className="lg:col-span-5">
            <form
              onSubmit={handleSubmitReview}
              className="rounded-xl border border-line bg-surface p-5"
            >
              <h3 className="text-base font-bold text-ink">Leave a Review (Photo / Video)</h3>
              <p className="mt-1 text-xs text-ink-muted">
                Attach up to 4 images or short videos (max 20 MB each) showing packaging and weight.
              </p>

              <div className="mt-4 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={reviewerName}
                    onChange={(e) => setReviewerName(e.target.value)}
                    placeholder="Your name & city"
                    className="rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                  />
                  <select
                    value={reviewRating}
                    onChange={(e) => setReviewRating(Number(e.target.value))}
                    className="rounded-lg border border-line bg-bg px-3 py-2 font-medium text-ink"
                  >
                    <option value={5}>5.0 — Excellent</option>
                    <option value={4}>4.0 — Good</option>
                    <option value={3}>3.0 — Average</option>
                    <option value={2}>2.0 — Poor</option>
                    <option value={1}>1.0 — Unacceptable</option>
                  </select>
                </div>

                <input
                  type="text"
                  value={reviewTitle}
                  onChange={(e) => setReviewTitle(e.target.value)}
                  placeholder="Headline (e.g. Clean packaging & exact 25 kg)"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                />

                <textarea
                  rows={3}
                  required
                  value={reviewBody}
                  onChange={(e) => setReviewBody(e.target.value)}
                  placeholder="Share how the item arrived, neatness, packaging seal, and scale weight..."
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                />

                <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface-soft px-3 py-3 text-xs font-medium text-ink hover:border-brand">
                  <ImagePlus className="h-4 w-4 text-brand" />
                  <span>Attach Photos or Short Video</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,video/mp4,video/webm"
                    onChange={handleReviewFiles}
                    className="hidden"
                  />
                </label>

                {mediaError && <p className="text-red-600">{mediaError}</p>}

                {pendingMedia.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {pendingMedia.map((m) =>
                      m.type === 'video' ? (
                        <video
                          key={m.id}
                          src={m.url}
                          className="h-16 w-24 rounded-md border border-line object-cover"
                        />
                      ) : (
                        <img
                          key={m.id}
                          src={m.url}
                          alt={m.caption ?? 'Upload preview'}
                          className="h-16 w-20 rounded-md border border-line object-cover"
                        />
                      )
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink transition hover:bg-brand-hover"
                >
                  Publish Review
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
};
