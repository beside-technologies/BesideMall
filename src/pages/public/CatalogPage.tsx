import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { ProductCard } from '../../components/store/ProductCard.tsx';
import { SponsoredAdBanner } from '../../components/store/SponsoredAdBanner.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import {
  useCatalogCategories,
  useCatalogProducts,
  useCatalogRealtimeSync,
  type CatalogModeFilter,
  type CatalogSortOption,
} from '../../hooks/useCatalog.ts';

export const CatalogPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialMode = (searchParams.get('mode') ?? 'all') as CatalogModeFilter;
  const initialCat = searchParams.get('category') ?? 'all';
  const initialQuery = searchParams.get('q') ?? '';
  const initialSort = (searchParams.get('sort') ?? 'newest') as CatalogSortOption;

  const [selectedCategory, setSelectedCategory] = useState<string>(initialCat);
  const [selectedMode, setSelectedMode] = useState<CatalogModeFilter>(initialMode);
  const [selectedSort, setSelectedSort] = useState<CatalogSortOption>(initialSort);
  const [queryInput, setQueryInput] = useState<string>(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initialQuery);

  const { selectedState, activeZone, platformSettings } = useSettings();
  useCatalogRealtimeSync();

  useEffect(() => {
    setSelectedMode((searchParams.get('mode') ?? 'all') as CatalogModeFilter);
    setSelectedCategory(searchParams.get('category') ?? 'all');
    const urlQ = searchParams.get('q') ?? '';
    setQueryInput(urlQ);
    setDebouncedQuery(urlQ);
    setSelectedSort((searchParams.get('sort') ?? 'newest') as CatalogSortOption);
  }, [searchParams]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(queryInput);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [queryInput]);

  const { data: categories = [] } = useCatalogCategories();
  const {
    products,
    liveCount,
    hasDemoFill,
    isLoading,
    error,
  } = useCatalogProducts({
    query: debouncedQuery,
    categorySlug: selectedCategory,
    mode: selectedMode,
    sort: selectedSort,
    limit: 60,
  });

  const handleModeChange = (mode: CatalogModeFilter) => {
    setSelectedMode(mode);
    const next = new URLSearchParams(searchParams);
    if (mode === 'all') next.delete('mode');
    else next.set('mode', mode);
    setSearchParams(next, { replace: true });
  };

  const handleCategoryChange = (slug: string) => {
    setSelectedCategory(slug);
    const next = new URLSearchParams(searchParams);
    if (slug === 'all') next.delete('category');
    else next.set('category', slug);
    setSearchParams(next, { replace: true });
  };

  const handleSortChange = (sort: CatalogSortOption) => {
    setSelectedSort(sort);
    const next = new URLSearchParams(searchParams);
    if (sort === 'newest') next.delete('sort');
    else next.set('sort', sort);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <SponsoredAdBanner placement="category_top" className="mb-6" />
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-bold text-ink md:text-3xl">Foodstuff Aisle</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Delivering to <strong className="font-semibold text-ink">{selectedState}</strong> (
            {activeZone.name}).
            {!activeZone.supportsPerishables && ' Fresh produce is limited to Metro Hub Zones.'}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2 sm:flex-row md:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
              placeholder="Search foodstuff or vendors..."
              className="w-full rounded-brand border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
          </div>

          <select
            aria-label="Sort catalog"
            value={selectedSort}
            onChange={(e) => handleSortChange(e.target.value as CatalogSortOption)}
            className="rounded-brand border border-line bg-surface px-3 py-2 text-xs font-medium text-ink focus:border-brand focus:outline-none"
          >
            <option value="newest">Sort: Newest</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="rating">Top Rated Vendors</option>
          </select>
        </div>
      </div>

      {/* Category + Mode Filter Strip */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => handleCategoryChange('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              selectedCategory === 'all'
                ? 'bg-brand text-brand-ink'
                : 'bg-surface-soft text-ink-muted hover:text-ink'
            }`}
          >
            All Foodstuff
          </button>
          {categories.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => handleCategoryChange(cat.slug)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                selectedCategory === cat.slug
                  ? 'bg-brand text-brand-ink'
                  : 'bg-surface-soft text-ink-muted hover:text-ink'
              }`}
            >
              <span>{cat.name}</span>
              {(cat.liveProductCount ?? 0) > 0 && (
                <span className="opacity-80">({cat.liveProductCount})</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'all', label: 'All Modes' },
            { id: 'group', label: 'Buy Together' },
            { id: 'lock', label: 'Lock & Pay' },
            { id: 'gift', label: 'Gift Drop' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleModeChange(m.id as CatalogModeFilter)}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                selectedMode === m.id
                  ? 'border-brand bg-brand/10 text-brand'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {hasDemoFill && !isLoading && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/70 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-950">
          <span>
            Showing <strong>{liveCount}</strong> live listing{liveCount === 1 ? '' : 's'} first,
            plus <strong>Sample</strong> previews (checkout disabled) while onboarding reaches{' '}
            {platformSettings.demoFillThreshold} live products.
          </span>
          <Link to="/join?role=trader" className="font-semibold text-brand hover:underline">
            Sell on BesideMall &rarr;
          </Link>
        </div>
      )}

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
          Unable to load the live catalog right now. Please refresh in a moment.
        </div>
      ) : isLoading ? (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="animate-pulse overflow-hidden rounded-xl border border-line bg-surface"
            >
              <div className="aspect-[4/3] bg-surface-soft" />
              <div className="space-y-3 p-4">
                <div className="h-3 w-1/2 rounded bg-surface-soft" />
                <div className="h-4 w-4/5 rounded bg-surface-soft" />
                <div className="h-6 w-1/3 rounded bg-surface-soft" />
              </div>
            </div>
          ))}
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-10 text-center">
          <p className="text-base font-semibold text-ink">No matching items found</p>
          <p className="mt-1 text-sm text-ink-muted">
            Try clearing your search or switching foodstuff aisle filters.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
};
