import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, Copy, Share2 } from 'lucide-react';
import { ProductCard } from '../../components/store/ProductCard.tsx';
import { buildVendorStoreUrl, buildVendorStoreWhatsAppMessage } from '../../lib/shareLinks.ts';
import { useCatalogRealtimeSync, useVendorStore } from '../../hooks/useCatalog.ts';
import { usePageSeo } from '../../lib/seo.ts';

export const VendorStorePage: React.FC = () => {
  const { vendorSlug } = useParams<{ vendorSlug: string }>();
  useCatalogRealtimeSync();

  const { data, isLoading } = useVendorStore(vendorSlug);
  const [copied, setCopied] = useState(false);

  usePageSeo({
    title: data?.vendor ? `${data.vendor.businessName} — Verified Supplier` : 'Supplier Storefront',
    description: data?.vendor
      ? `Shop verified foodstuff from ${data.vendor.businessName} in ${data.vendor.pickupCity}, ${data.vendor.pickupState} on BesideMall.`
      : undefined,
    canonicalPath: vendorSlug ? `/store/${vendorSlug}` : '/catalog',
    jsonLd: data?.vendor
      ? {
          '@type': 'LocalBusiness',
          name: data.vendor.businessName,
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

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="animate-pulse space-y-6">
          <div className="h-40 rounded-2xl border border-line bg-surface" />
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
        <div className="rounded-2xl border border-line bg-surface p-8">
          <h1 className="text-xl font-bold text-ink">Storefront Unavailable</h1>
          <p className="mt-2 text-sm text-ink-muted">
            This supplier storefront does not exist or is currently paused pending compliance
            review.
          </p>
          <Link
            to="/catalog"
            className="mt-5 inline-flex items-center gap-1.5 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Browse Live Foodstuff Aisle
          </Link>
        </div>
      </div>
    );
  }

  const { vendor, products, isSampleStore } = data;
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
    <div className="mx-auto max-w-6xl px-4 py-8">
      <Link
        to="/catalog"
        className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Foodstuff Aisle
      </Link>

      {/* Storefront Header */}
      <div className="rounded-2xl border border-line bg-surface p-6">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand">
                {isSampleStore
                  ? 'Sample Storefront Preview'
                  : 'Verified BesideMall Supplier Storefront'}
              </p>
              {isSampleStore && (
                <span className="rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                  Sample
                </span>
              )}
            </div>
            <h1 className="mt-1 text-2xl font-bold text-ink">{vendor.businessName}</h1>
            <p className="mt-1 text-xs text-ink-muted">
              Dispatch Hub: {vendor.pickupCity}, {vendor.pickupState} |{' '}
              {vendor.isGiftCertified ? 'Gift-Ready Certified' : 'Standard Verified'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-brand border border-line bg-bg px-3.5 py-2.5 font-semibold text-ink hover:border-brand"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? 'Store Link Copied' : 'Copy Store Link'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-brand bg-emerald px-4 py-2.5 font-semibold text-white hover:opacity-90"
            >
              <Share2 className="h-3.5 w-3.5" /> Share on WhatsApp
            </a>
          </div>
        </div>

        {/* 4-Factor Scorecard Strip */}
        <div className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-xs sm:grid-cols-5">
          <div>
            <span className="text-ink-muted">Overall Score</span>
            <p className="tabular-naira text-base font-bold text-brand">
              {vendor.overallScore.toFixed(2)} / 5.0
            </p>
          </div>
          <div>
            <span className="text-ink-muted">Neatness</span>
            <p className="tabular-naira font-semibold text-ink">
              {vendor.neatnessAvg.toFixed(1)} / 5.0
            </p>
          </div>
          <div>
            <span className="text-ink-muted">Timely Delivery</span>
            <p className="tabular-naira font-semibold text-ink">
              {vendor.timelinessAvg.toFixed(1)} / 5.0
            </p>
          </div>
          <div>
            <span className="text-ink-muted">Packaged Conditions</span>
            <p className="tabular-naira font-semibold text-ink">
              {vendor.packagingAvg.toFixed(1)} / 5.0
            </p>
          </div>
          <div>
            <span className="text-ink-muted">Item Quality</span>
            <p className="tabular-naira font-semibold text-ink">
              {vendor.qualityAvg.toFixed(1)} / 5.0
            </p>
          </div>
        </div>
      </div>

      {/* Store Products */}
      <h2 className="mt-8 mb-4 text-lg font-bold text-ink">
        Products from {vendor.businessName} ({products.length})
      </h2>

      {products.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-ink-muted">
          This supplier is verified and preparing their first published foodstuff listings.
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </div>
      )}
    </div>
  );
};
