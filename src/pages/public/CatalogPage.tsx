import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { CATEGORIES, SHOWCASE_PRODUCTS } from '../../lib/catalogData.ts';
import { ProductCard } from '../../components/store/ProductCard.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';

export const CatalogPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') ?? 'all';
  const initialCat = searchParams.get('category') ?? 'all';
  const initialQuery = searchParams.get('q') ?? '';

  const [selectedCategory, setSelectedCategory] = useState<string>(initialCat);
  const [selectedMode, setSelectedMode] = useState<string>(initialMode);
  const [query, setQuery] = useState<string>(initialQuery);
  const { selectedState, activeZone } = useSettings();

  useEffect(() => {
    setSelectedMode(searchParams.get('mode') ?? 'all');
    setSelectedCategory(searchParams.get('category') ?? 'all');
    setQuery(searchParams.get('q') ?? '');
  }, [searchParams]);

  const filtered = useMemo(() => {
    return SHOWCASE_PRODUCTS.filter((p) => {
      if (selectedCategory !== 'all' && p.categorySlug !== selectedCategory) return false;
      if (selectedMode === 'group' && p.groupPriceKobo === null) return false;
      if (selectedMode === 'lock' && !p.allowLockPay) return false;
      if (selectedMode === 'gift' && !p.allowGiftDrop) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        return (
          p.title.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q) ||
          p.vendor.businessName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [selectedCategory, selectedMode, query]);

  const handleModeChange = (mode: string) => {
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

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className="mb-6 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="text-2xl font-bold text-ink md:text-3xl">Foodstuff Aisle</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Delivering to <strong className="font-semibold text-ink">{selectedState}</strong> (
            {activeZone.name}).
            {!activeZone.supportsPerishables &&
              ' Fresh produce is limited to Metro Hub Zones.'}
          </p>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter foodstuff or vendors..."
            className="w-full rounded-brand border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
          />
        </div>
      </div>

      {/* Clean Filter Strip */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.slug}
              type="button"
              onClick={() => handleCategoryChange(cat.slug)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                selectedCategory === cat.slug
                  ? 'bg-brand text-brand-ink'
                  : 'bg-surface-soft text-ink-muted hover:text-ink'
              }`}
            >
              {cat.name}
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
              onClick={() => handleModeChange(m.id)}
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

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-10 text-center">
          <p className="text-base font-semibold text-ink">No matching items found</p>
          <p className="mt-1 text-sm text-ink-muted">
            Try clearing your search or switching foodstuff aisle filters.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
};
