import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { CATEGORIES, SHOWCASE_PRODUCTS } from '../../lib/catalogData.ts';
import { ProductCard } from '../../components/store/ProductCard.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';

export const HomePage: React.FC = () => {
  const { installmentSettings, platformSettings, adCampaigns, selectedState } = useSettings();

  const activeHomeAd = adCampaigns.find(
    (ad) =>
      ad.status === 'active' &&
      ad.placement === 'home_banner' &&
      (ad.targetStates === null || ad.targetStates.includes(selectedState))
  );

  return (
    <div>
      {/* Calm Editorial Grocery Hero */}
      <section className="border-b border-line bg-bg py-10 md:py-16">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand">
              Nigerian Foodstuff &amp; Pantry Market
            </p>
            <h1 className="mt-3 text-3xl font-bold leading-[1.15] tracking-tight text-ink sm:text-4xl lg:text-5xl">
              Cleanly packed foodstuff, measured to exact weight.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-ink-muted">
              Shop hygienically sealed rice, garri, honey beans, cooking oils, and fresh produce.
              Split bulk sacks with neighbours, lock today&rsquo;s price with{' '}
              <span className="font-semibold text-ink">
                {installmentSettings.defaultDepositPct}% down
              </span>{' '}
              for {installmentSettings.defaultWindowMinDays} to{' '}
              {installmentSettings.defaultWindowMaxDays} days, or send price-hidden food hampers
              anywhere in Nigeria.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                to="/catalog"
                className="inline-flex items-center gap-2 rounded-brand bg-brand px-5 py-3 text-sm font-semibold text-brand-ink transition hover:bg-brand-hover"
              >
                Shop Foodstuff <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                to="/catalog?mode=group"
                className="inline-flex items-center rounded-brand border border-line-strong bg-surface px-5 py-3 text-sm font-semibold text-ink transition hover:border-brand"
              >
                Join Buy Together
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:col-span-6">
            <div className="overflow-hidden rounded-2xl border border-line bg-surface">
              <img
                src="/images/products/garri-beans.jpg"
                alt="Sealed clear nylon pouches of garri and honey beans"
                className="aspect-[4/3] h-full w-full object-cover"
              />
            </div>
            <div className="overflow-hidden rounded-2xl border border-line bg-surface">
              <img
                src="/images/products/tomato-basket.jpg"
                alt="Fresh Nigerian tomatoes and peppers crate"
                className="aspect-[4/3] h-full w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Calm 3-Pillar Strip */}
      <section className="border-b border-line bg-surface py-8">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 md:grid-cols-3">
          <div>
            <h2 className="text-sm font-semibold text-ink">Buy Together Pools</h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Split bulk sacks and cartons with neighbours. Choose whether everyone pays their own
              share or one host covers the pool.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Lock &amp; Pay ({installmentSettings.defaultDepositPct}% Deposit)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Freeze market prices today and settle your balance within{' '}
              {installmentSettings.defaultWindowMinDays} to{' '}
              {installmentSettings.defaultWindowMaxDays} days. Missed deposits convert 100% to
              Wallet credit.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Scale-Verified Weight &amp; Escrow
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              Every order records scale weight ({platformSettings.weightTolerancePct}% max
              tolerance), includes a pre-dispatch photo, and holds funds for{' '}
              {platformSettings.escrowInspectionHours}h after delivery.
            </p>
          </div>
        </div>
      </section>

      {/* Editorial Sponsored Spotlight (Driven by Platform Ads Manager) */}
      {activeHomeAd && (
        <section className="mx-auto max-w-7xl px-4 pt-8">
          <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-line bg-surface p-5 sm:flex-row sm:items-center">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Sponsored Promotion
              </span>
              <h2 className="mt-0.5 text-lg font-bold text-ink">{activeHomeAd.title}</h2>
              <p className="mt-1 max-w-2xl text-xs text-ink-muted">{activeHomeAd.subtitle}</p>
            </div>
            <Link
              to={activeHomeAd.targetUrl}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover"
            >
              {activeHomeAd.ctaLabel} <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </section>
      )}

      {/* Quick Category Strip + Foodstuff Grid */}
      <section className="mx-auto max-w-7xl px-4 py-10">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold text-ink">Pantry Staples &amp; Fresh Produce</h2>
            <p className="mt-1 text-sm text-ink-muted">
              Exact kilogram pricing from vetted foodstuff suppliers.
            </p>
          </div>
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1 text-sm font-semibold text-brand hover:text-brand-hover"
          >
            Browse all aisles <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mb-6 flex flex-wrap gap-2">
          {CATEGORIES.filter((c) => c.slug !== 'all').map((cat) => (
            <Link
              key={cat.slug}
              to={`/catalog?category=${cat.slug}`}
              className="rounded-lg border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink transition hover:border-brand"
            >
              {cat.name}
            </Link>
          ))}
        </div>

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {SHOWCASE_PRODUCTS.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>
    </div>
  );
};
