import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  MapPin,
  QrCode,
  Search,
  Share2,
  ShieldCheck,
  Star,
  X,
} from 'lucide-react';
import { ProductCard } from '../../components/store/ProductCard.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { StoreQrCode } from '../../components/ui/StoreQrCode.tsx';
import { buildVendorStoreUrl, buildVendorStoreWhatsAppMessage } from '../../lib/shareLinks.ts';
import { useCatalogRealtimeSync, useVendorStore } from '../../hooks/useCatalog.ts';
import { usePageSeo } from '../../lib/seo.ts';

export const VendorStorePage: React.FC = () => {
  const { vendorSlug } = useParams<{ vendorSlug: string }>();
  useCatalogRealtimeSync();

  const { data, isLoading } = useVendorStore(vendorSlug);
  const [copied, setCopied] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'shop' | 'about'>('shop');

  usePageSeo({
    title: data?.vendor
      ? `${data.vendor.businessName} — Verified BesideMall Storefront`
      : 'Supplier Storefront',
    description: data?.vendor
      ? data.vendor.tagline ||
        `Shop verified foodstuff from ${data.vendor.businessName} in ${data.vendor.pickupCity}, ${data.vendor.pickupState} on BesideMall.`
      : undefined,
    imageUrl: data?.vendor?.bannerUrl || data?.vendor?.logoUrl || undefined,
    canonicalPath: vendorSlug ? `/store/${vendorSlug}` : '/catalog',
    jsonLd: data?.vendor
      ? {
          '@type': 'LocalBusiness',
          name: data.vendor.businessName,
          image: data.vendor.logoUrl || data.vendor.bannerUrl || undefined,
          address: {
            '@type': 'PostalAddress',
            addressLocality: data.vendor.pickupCity,
            addressRegion: data.vendor.pickupState,
            addressCountry: 'NG',
          },
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(data.vendor.overallScore).toFixed(2),
            reviewCount: Math.max(1, data.vendor.ratingCount),
          },
        }
      : null,
  });

  const storeCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of data?.products ?? []) {
      if (!map.has(p.categorySlug)) map.set(p.categorySlug, p.categoryName);
    }
    return Array.from(map.entries()).map(([slug, name]) => ({ slug, name }));
  }, [data?.products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (data?.products ?? []).filter((p) => {
      if (selectedCategory !== 'all' && p.categorySlug !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.categoryName.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [data?.products, searchQuery, selectedCategory]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="animate-pulse space-y-6">
          <div className="h-56 rounded-2xl border border-line bg-surface" />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div key={idx} className="h-72 rounded-xl border border-line bg-surface" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!data?.vendor) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-14 text-center">
        <div className="rounded-2xl border border-line bg-surface p-8 shadow-card">
          <h1 className="text-xl font-bold text-ink">Storefront Unavailable</h1>
          <p className="mt-2 text-sm text-ink-muted">
            This supplier storefront does not exist or is currently paused pending compliance
            review.
          </p>
          <Link to="/catalog" className="mt-5 inline-block">
            <Button size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Browse Live Foodstuff Market</span>
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const { vendor, products, isSampleStore } = data;
  const accent =
    vendor.brandAccentHex && /^#[0-9A-Fa-f]{6}$/.test(vendor.brandAccentHex)
      ? vendor.brandAccentHex
      : '#0F3D3E';
  const storeUrl = buildVendorStoreUrl(vendor.slug);
  const whatsappText = buildVendorStoreWhatsAppMessage({
    vendorName: vendor.businessName,
    vendorSlug: vendor.slug,
    overallScore: vendor.overallScore,
  });

  const handleCopy = async () => {
    await navigator.clipboard.writeText(storeUrl).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="pb-14">
      {/* Optional Shopify-style Store Announcement Strip */}
      {vendor.announcementBar && (
        <div
          style={{ backgroundColor: accent }}
          className="px-4 py-2 text-center text-xs font-medium text-white"
        >
          {vendor.announcementBar}
        </div>
      )}

      {/* Branded Cover Banner */}
      <div className="relative h-44 w-full overflow-hidden sm:h-56 lg:h-64">
        {vendor.bannerUrl ? (
          <img
            src={vendor.bannerUrl}
            alt={`${vendor.businessName} cover banner`}
            className="h-full w-full object-cover"
          />
        ) : (
          <div
            style={{
              background: `linear-gradient(135deg, ${accent} 0%, #0A2627 100%)`,
            }}
            className="bm-hero-grid h-full w-full"
          />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />

        <div className="absolute left-4 top-4 sm:left-6">
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/45 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-black/65"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Foodstuff
          </Link>
        </div>
      </div>

      {/* Overlapping Store Identity Card */}
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="relative -mt-14 rounded-2xl border border-line bg-surface p-5 shadow-soft sm:p-6">
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              {/* Store Logo */}
              {vendor.logoUrl ? (
                <img
                  src={vendor.logoUrl}
                  alt={vendor.businessName}
                  className="h-20 w-20 shrink-0 rounded-2xl border-4 border-surface bg-surface object-cover shadow-md"
                />
              ) : (
                <div
                  style={{ backgroundColor: accent }}
                  className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-4 border-surface text-2xl font-bold text-white shadow-md"
                >
                  {vendor.businessName.slice(0, 2).toUpperCase()}
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    style={{ color: accent }}
                    className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {isSampleStore
                      ? 'Preview Storefront'
                      : vendor.supplierType === 'farmer'
                        ? 'Verified Farm-Gate Store'
                        : 'Verified BesideMall Store'}
                  </span>
                  {vendor.isGiftCertified && (
                    <span className="rounded-full bg-emerald-soft px-2.5 py-0.5 text-[10px] font-semibold text-emerald">
                      Gift-Ready Certified
                    </span>
                  )}
                </div>

                <h1 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">
                  {vendor.businessName}
                </h1>

                {vendor.tagline && (
                  <p className="mt-1 max-w-xl text-sm text-ink-muted">{vendor.tagline}</p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                  <span className="inline-flex items-center gap-1 font-medium text-ink">
                    <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                    {vendor.overallScore.toFixed(2)} / 5.0
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {vendor.pickupCity}, {vendor.pickupState}
                  </span>
                  {vendor.businessHours && (
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {vendor.businessHours}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Share Kit Buttons */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 font-semibold text-ink transition hover:bg-surface-soft"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? 'Link Copied' : 'Copy Link'}
              </button>

              <button
                type="button"
                onClick={() => setQrOpen((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3.5 font-semibold text-ink transition hover:bg-surface-soft"
              >
                <QrCode className="h-3.5 w-3.5" />
                Store QR
              </button>

              <a
                href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
                target="_blank"
                rel="noreferrer"
                style={{ backgroundColor: accent }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-4 font-semibold text-white transition hover:opacity-90"
              >
                <Share2 className="h-3.5 w-3.5" />
                Share on WhatsApp
              </a>
            </div>
          </div>

          {/* Expandable Store QR Share Panel */}
          {qrOpen && (
            <div className="mt-5 flex flex-col items-center justify-between gap-4 rounded-xl border border-line bg-bg p-5 sm:flex-row">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-ink">Scan or Download Store QR Poster</p>
                  <button
                    type="button"
                    onClick={() => setQrOpen(false)}
                    className="rounded p-1 text-ink-muted hover:text-ink sm:hidden"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-muted">
                  Customers can scan this QR code to open <strong>{vendor.businessName}</strong>{' '}
                  directly on BesideMall. Share it on WhatsApp Status, Instagram, or print on food
                  packaging.
                </p>
                <p className="font-mono-tabular mt-2 text-xs text-brand">{storeUrl}</p>
              </div>
              <StoreQrCode
                url={storeUrl}
                storeName={vendor.businessName}
                accentHex={accent}
                size={150}
              />
            </div>
          )}

          {/* Store Navigation Tabs + In-Store Search */}
          <div className="mt-5 flex flex-col justify-between gap-3 border-t border-line pt-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('shop')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  activeTab === 'shop'
                    ? 'bg-brand text-brand-ink'
                    : 'bg-surface-soft text-ink-muted hover:text-ink'
                }`}
              >
                Products ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('about')}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                  activeTab === 'about'
                    ? 'bg-brand text-brand-ink'
                    : 'bg-surface-soft text-ink-muted hover:text-ink'
                }`}
              >
                About &amp; Quality Scorecard
              </button>
            </div>

            {activeTab === 'shop' && products.length > 0 && (
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search inside ${vendor.businessName}...`}
                  className="h-9 w-full rounded-full border border-line-strong bg-surface-soft pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:bg-surface"
                />
              </div>
            )}
          </div>
        </div>

        {/* Tab 1: Store Products */}
        {activeTab === 'shop' && (
          <div className="mt-6">
            {storeCategories.length > 1 && (
              <div className="mb-5 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    selectedCategory === 'all'
                      ? 'border-brand bg-brand text-brand-ink'
                      : 'border-line bg-surface text-ink-muted hover:text-ink'
                  }`}
                >
                  All Items ({products.length})
                </button>
                {storeCategories.map((cat) => (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => setSelectedCategory(cat.slug)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      selectedCategory === cat.slug
                        ? 'border-brand bg-brand text-brand-ink'
                        : 'border-line bg-surface text-ink-muted hover:text-ink'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            )}

            {filteredProducts.length === 0 ? (
              <div className="rounded-xl border border-line bg-surface p-10 text-center text-sm text-ink-muted shadow-card">
                {products.length === 0
                  ? 'This store is preparing new foodstuff inventory. Check back shortly.'
                  : 'No products in this store match your search filter.'}
              </div>
            ) : (
              <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {filteredProducts.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: About & 4-Factor Trust Scorecard */}
        {activeTab === 'about' && (
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-line bg-surface p-6 shadow-card lg:col-span-7">
              <h2 className="text-base font-bold text-ink">About {vendor.businessName}</h2>
              <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                {vendor.bio ||
                  `${vendor.businessName} is a verified BesideMall foodstuff supplier operating from ${vendor.pickupCity}, ${vendor.pickupState}. All orders are weighed on a digital scale, photographed before dispatch, and protected by BesideMall Escrow.`}
              </p>

              <div className="mt-5 grid gap-3 border-t border-line pt-4 text-xs sm:grid-cols-2">
                <div>
                  <span className="text-ink-muted">Dispatch Hub</span>
                  <p className="mt-0.5 font-semibold text-ink">
                    {vendor.pickupCity}, {vendor.pickupState}
                  </p>
                </div>
                <div>
                  <span className="text-ink-muted">Operating Hours</span>
                  <p className="mt-0.5 font-semibold text-ink">
                    {vendor.businessHours || 'Mon – Sat, 8:00 AM – 6:00 PM'}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-6 shadow-card lg:col-span-5">
              <h2 className="text-base font-bold text-ink">Verified Quality Scorecard</h2>
              <p className="mt-1 text-xs text-ink-muted">
                Derived from completed BesideMall orders and buyer inspections.
              </p>

              <div className="mt-4 space-y-3 text-xs">
                {[
                  { label: 'Neatness & Hygiene', score: vendor.neatnessAvg },
                  { label: 'Timely Dispatch', score: vendor.timelinessAvg },
                  { label: 'Sealed Packaging Condition', score: vendor.packagingAvg },
                  { label: 'Foodstuff Freshness & Quality', score: vendor.qualityAvg },
                ].map((metric) => (
                  <div key={metric.label}>
                    <div className="flex items-center justify-between">
                      <span className="text-ink-muted">{metric.label}</span>
                      <span className="font-mono-tabular font-semibold text-ink">
                        {metric.score.toFixed(1)} / 5.0
                      </span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface-soft">
                      <div
                        style={{
                          width: `${Math.min(100, (metric.score / 5) * 100)}%`,
                          backgroundColor: accent,
                        }}
                        className="h-full rounded-full"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
