import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, Gift, HandCoins, Lock, ShieldCheck, Star, Store, Users } from 'lucide-react';
import { ProductCard } from '../../components/store/ProductCard.tsx';
import { SponsoredAdBanner } from '../../components/store/SponsoredAdBanner.tsx';
import { Button } from '../../components/ui/Button.tsx';
import { Reveal, SpotlightCard } from '../../components/ui/MotionPrimitives.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  useCatalogCategories,
  useCatalogProducts,
  useCatalogRealtimeSync,
  useTopVendors,
} from '../../hooks/useCatalog.ts';
import { useHeroFeaturedProducts } from '../../hooks/useCommerceFlows.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { usePageSeo } from '../../lib/seo.ts';

interface HeroSlide {
  id: string;
  tabLabel: string;
  title: string;
  subtitle: string;
  to: string;
  image: string;
  categorySlug?: string;
}

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 'staples',
    tabLabel: 'Staples',
    title: 'Sealed Garri, Rice & Honey Beans',
    subtitle: 'Stone-free grains and crisp swallows packed in clean nylon with exact kg weight.',
    to: '/catalog?category=grains-swallows',
    image: '/images/products/garri-beans.jpg',
    categorySlug: 'grains-swallows',
  },
  {
    id: 'produce',
    tabLabel: 'Fresh',
    title: 'Farm-Gate Tomatoes & Peppers',
    subtitle: 'Hand-sorted fresh produce crates dispatched directly from metro supply hubs.',
    to: '/catalog?category=fresh-produce',
    image: '/images/products/tomato-basket.jpg',
    categorySlug: 'fresh-produce',
  },
  {
    id: 'oils',
    tabLabel: 'Oils',
    title: 'Pure Palm & Groundnut Oils',
    subtitle: 'Tamper-sealed cooking oils sourced directly from verified mills and depots.',
    to: '/catalog?category=oils-condiments',
    image: '/images/products/cooking-oils.jpg',
    categorySlug: 'oils-condiments',
  },
  {
    id: 'pools',
    tabLabel: 'Rooms',
    title: 'Private Buying Rooms & Bulk Pools',
    subtitle: 'Create an invite-only group with live chat, split bulk sacks, and deliver to one hub or separate addresses.',
    to: '/rooms',
    image: '/images/products/garri-beans.jpg',
  },
  {
    id: 'gifts',
    tabLabel: 'Gifts',
    title: 'Send Food Hampers & Gift Drops',
    subtitle: 'Surprise family, parents, or friends anywhere in Nigeria with sealed foodstuff hampers - hide or show prices.',
    to: '/catalog?mode=gift',
    image: '/images/products/food-gift-box.svg',
    categorySlug: 'food-gift-boxes',
  },
];

const MARQUEE_ITEMS = [
  'Stone-Free Local Rice',
  'Crispy Ijebu Garri',
  'Oloyin Honey Beans',
  'Pure Red Palm Oil',
  'Farm-Gate Tomatoes & Peppers',
  'Oven-Dried Catfish',
  'Send Food Gifts & Hampers',
  '1-Tap Pay For Me Links',
  'Private Buying Rooms',
  'Digital-Scale Verified',
  'Lock & Pay Price Freeze',
  'Direct Bank Transfer',
];

const CATEGORY_SHOWCASE = [
  {
    slug: 'grains-swallows',
    title: 'Grains, Rice & Swallows',
    subtitle: 'Local stone-free rice, garri, honey beans, semovita & yam flour',
    image: '/images/products/garri-beans.jpg',
  },
  {
    slug: 'fresh-produce',
    title: 'Fresh Produce & Peppers',
    subtitle: 'Sorted tomatoes, tatashe, onions, plantain & seasonal harvests',
    image: '/images/products/tomato-basket.jpg',
  },
  {
    slug: 'oils-condiments',
    title: 'Cooking Oils & Condiments',
    subtitle: 'Unadulterated palm oil, groundnut oil, egusi, ogbono & crayfish',
    image: '/images/products/cooking-oils.jpg',
  },
];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Pick exact packs or split a pool',
    detail:
      'Shop individual sealed packs measured in kg, join an open Buy Together pool for wholesale savings, or lock today’s price with a deposit.',
  },
  {
    step: '02',
    title: 'Pay directly into verified escrow',
    detail:
      'Your stock is reserved while you transfer directly to BesideMall’s corporate account with zero card fees. Funds stay protected in escrow.',
  },
  {
    step: '03',
    title: 'Weighed, photographed & tracked live',
    detail:
      'Vendors upload a pre-dispatch pack photo and digital scale weight before rider handoff. Track your rider live and confirm delivery with your private 6-digit PIN.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'How does BesideMall guarantee exact weight and hygiene?',
    a: 'Every vendor records digital scale weight and uploads a sealed pack photo before pickup. Orders outside the weight tolerance qualify for instant dispute resolution while funds remain in escrow.',
  },
  {
    q: 'How does Buy Together work if I only need a quarter of a 50kg bag?',
    a: 'Start or join an open pool for any bulk item. Everyone pays only their share (or one host covers the full pool), and once the slots fill, each member receives their sealed portion.',
  },
  {
    q: 'Can my foodstuff business or farm have its own shareable storefront?',
    a: 'Yes. Verified traders and farmers get a custom BesideMall store link (besidemall.com/store/your-name), upload their own logo and cover banner, customize their announcement bar, and download a printable QR poster for customers.',
  },
  {
    q: 'How does payment protection work for bank transfers?',
    a: 'Payments go into BesideMall’s corporate escrow account - not directly to an unknown seller. Vendors are only settled after delivery is confirmed with your 6-digit handoff code and the inspection window clears.',
  },
];

const ProductSkeletonCard: React.FC = () => (
  <div className="animate-pulse overflow-hidden rounded-xl border border-line bg-surface shadow-card">
    <div className="aspect-[4/3] bg-surface-soft" />
    <div className="space-y-3 p-4">
      <div className="h-3 w-1/2 rounded bg-surface-soft" />
      <div className="h-4 w-4/5 rounded bg-surface-soft" />
      <div className="h-6 w-1/3 rounded bg-surface-soft" />
    </div>
  </div>
);

export const HomePage: React.FC = () => {
  const { installmentSettings, platformSettings } = useSettings();
  const { user } = useAuth();
  const [heroSlideIdx, setHeroSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  useCatalogRealtimeSync();
  usePageSeo({
    title: 'BesideMall - Fresh Nigerian Foodstuff & Pantry Market',
    canonicalPath: '/',
    jsonLd: {
      '@type': 'WebSite',
      name: 'BesideMall',
      url: 'https://besidemall.com',
      potentialAction: {
        '@type': 'SearchAction',
        target: 'https://besidemall.com/catalog?q={search_term_string}',
        'query-input': 'required name=search_term_string',
      },
    },
  });

  const { products, liveCount, isLoading: productsLoading } = useCatalogProducts({
    sort: 'newest',
    limit: Math.max(9, platformSettings.demoFillThreshold),
  });

  const { data: categories = [] } = useCatalogCategories();
  const { data: topVendors = [] } = useTopVendors(6);
  const { data: heroPinned = [] } = useHeroFeaturedProducts(4);

  const displaySlides = useMemo<HeroSlide[]>(() => {
    if (heroPinned.length === 0) return HERO_SLIDES;
    return heroPinned.map((p) => {
      const img =
        (Array.isArray(p.image_urls) && p.image_urls[0]) || '/images/products/garri-beans.jpg';
      return {
        id: p.id,
        tabLabel: p.category_name.split(' ')[0] || 'Featured',
        title: `${p.title} - ${formatNairaFromKobo(p.solo_price_kobo)}`,
        subtitle: `${p.unit_label || 'Verified pack'} • Supplied by ${p.vendor_name}`,
        to: `/catalog/${p.slug}`,
        image: img,
      };
    });
  }, [heroPinned]);

  useEffect(() => {
    if (heroPaused) return;
    const id = window.setInterval(() => {
      setHeroSlideIdx((prev) => (prev + 1) % displaySlides.length);
    }, 5200);
    return () => window.clearInterval(id);
  }, [displaySlides.length, heroPaused]);

  const liveCategoryCovers = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of products) {
      if (p.isDemoSample || !p.imageUrl || map[p.categorySlug]) continue;
      map[p.categorySlug] = p.imageUrl;
    }
    return map;
  }, [products]);

  const activeSlide = displaySlides[heroSlideIdx % displaySlides.length];
  const activeSlideImage =
    (activeSlide.categorySlug && liveCategoryCovers[activeSlide.categorySlug]) || activeSlide.image;

  return (
    <div>
      {/* 1. FLAGSHIP INTERACTIVE HERO STAGE */}
      <section className="relative overflow-hidden bg-[#0A2627] text-white">
        <div className="bm-hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
        <div
          className="bm-glow-breathe pointer-events-none absolute -right-24 top-1/2 h-[440px] w-[440px] -translate-y-1/2 rounded-full bg-[#EA580C]/20 blur-[120px]"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -left-32 -top-24 h-72 w-72 rounded-full bg-[#14B8A6]/15 blur-[110px]"
          aria-hidden="true"
        />

        <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left Copy */}
            <div className="lg:col-span-5">
              <p className="bm-hero-rise text-xs font-semibold uppercase tracking-[0.18em] text-[#FB923C]">
                BesideMall Foodstuff Market
              </p>

              <h1 className="bm-hero-rise-delay-1 mt-4 text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-[3.2rem] lg:leading-[1.08]">
                Nigerian foodstuff.{' '}
                <span className="bg-gradient-to-r from-[#FB923C] to-[#FDE68A] bg-clip-text text-transparent">
                  Weighed right, delivered fresh.
                </span>
              </h1>

              <p className="bm-hero-rise-delay-2 mt-5 text-base leading-relaxed text-[#D1DFDE]">
                Hygienically sealed rice, garri, honey beans, cooking oils, and fresh produce from
                vetted traders and farms. Shop solo, send surprise{' '}
                <strong className="text-white">Food Gift Drops</strong>, buy in private{' '}
                <strong className="text-white">Buying Rooms</strong>, or lock prices with{' '}
                <strong className="text-white">{installmentSettings.defaultDepositPct}% down</strong>.
              </p>

              <div className="bm-hero-rise-delay-3 mt-8 flex flex-wrap items-center gap-3">
                <Link to="/catalog">
                  <Button variant="accent" size="lg">
                    <span>Shop Foodstuff</span>
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/catalog?mode=gift">
                  <button
                    type="button"
                    className="inline-flex h-11 items-center gap-2 rounded-lg border border-[#FB923C]/45 bg-[#EA580C]/15 px-4 text-sm font-medium text-[#FED7AA] backdrop-blur-sm transition-all duration-200 hover:border-[#FB923C] hover:bg-[#EA580C]/25 hover:text-white"
                  >
                    <Gift className="h-4 w-4" />
                    <span>Send a Gift</span>
                  </button>
                </Link>
                <Link to="/rooms">
                  <button
                    type="button"
                    className="inline-flex h-11 items-center gap-2 rounded-lg border border-white/20 bg-white/[0.06] px-4 text-sm font-medium text-white backdrop-blur-sm transition-all duration-200 hover:border-white/35 hover:bg-white/[0.12]"
                  >
                    <Users className="h-4 w-4" />
                    <span>Buying Rooms</span>
                  </button>
                </Link>
              </div>

              <div className="bm-hero-rise-delay-3 mt-9 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/15 pt-6 text-xs text-[#A7C2C0]">
                <span>Digital-scale verified</span>
                <span className="hidden h-3 w-px bg-white/20 sm:inline-block" aria-hidden="true" />
                <span>Escrow protected</span>
                <span className="hidden h-3 w-px bg-white/20 sm:inline-block" aria-hidden="true" />
                <span>36 states + FCT delivery</span>
              </div>
            </div>

            {/* Right Interactive Showcase Stage */}
            <div
              className="lg:col-span-7"
              onMouseEnter={() => setHeroPaused(true)}
              onMouseLeave={() => setHeroPaused(false)}
            >
              <SpotlightCard
                tilt
                maxTiltDeg={3.5}
                className="overflow-hidden rounded-2xl border border-white/15 bg-[#0F3334] shadow-2xl shadow-black/40"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#0E2D2E]">
                  <div key={activeSlide.id} className="bm-stage-enter h-full w-full">
                    <img
                      src={activeSlideImage}
                      alt={activeSlide.title}
                      className="h-full w-full object-cover object-center"
                    />
                  </div>

                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[#0A2627]/95 via-[#0A2627]/45 to-transparent" />
                  <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-4 sm:inset-x-5 sm:bottom-5">
                    <div key={`${activeSlide.id}-copy`} className="bm-stage-enter max-w-md">
                      <div className="text-sm font-semibold text-white sm:text-base">
                        {activeSlide.title}
                      </div>
                      <p className="mt-0.5 hidden text-xs text-[#D1DFDE] sm:block">
                        {activeSlide.subtitle}
                      </p>
                    </div>
                    <Link
                      to={activeSlide.to}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/20 bg-[#0A2627]/80 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-md transition-all hover:border-[#FB923C] hover:bg-[#EA580C]"
                    >
                      <span>Explore</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>

                {/* Slide Tabs + Animated Progress Bar */}
                <div
                  style={{ gridTemplateColumns: `repeat(${displaySlides.length}, minmax(0, 1fr))` }}
                  className="grid border-t border-white/15 bg-[#0B292A]"
                >
                  {displaySlides.map((slide, idx) => {
                    const isActive = idx === heroSlideIdx % displaySlides.length;
                    return (
                      <button
                        key={slide.id}
                        type="button"
                        onClick={() => setHeroSlideIdx(idx)}
                        className={`relative px-2 py-3 text-center text-xs font-medium transition-colors sm:px-3 ${
                          isActive ? 'text-white' : 'text-[#9BB8B6] hover:text-white'
                        }`}
                      >
                        <span>{slide.tabLabel}</span>
                        {isActive && (
                          <span
                            key={`bar-${heroSlideIdx}-${heroPaused ? 'p' : 'r'}`}
                            className={`absolute inset-x-0 bottom-0 h-[2px] bg-[#FB923C] ${
                              heroPaused ? '' : 'bm-progress-bar'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </SpotlightCard>
            </div>
          </div>
        </div>
      </section>

      {/* 2. INFINITE PANTRY MARQUEE */}
      <div className="overflow-hidden border-b border-inverse-border bg-[#0D2E2F] py-3.5 text-xs font-medium uppercase tracking-[0.14em] text-[#A7C2C0]">
        <div className="bm-marquee-track">
          {[0, 1].map((dup) => (
            <div key={dup} className="flex shrink-0 items-center">
              {MARQUEE_ITEMS.map((item) => (
                <span key={`${dup}-${item}`} className="flex items-center">
                  <span className="px-6 transition-colors hover:text-white">{item}</span>
                  <span className="text-[#FB923C]/60" aria-hidden="true">
                    /
                  </span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      {/* 2B. SIGNATURE WAYS TO SHOP (PAY FOR ME, GIFT DROPS, BUYING ROOMS, LOCK & PAY) */}
      <section className="border-b border-line bg-surface-soft/70 py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              to="/rooms"
              className="group flex flex-col justify-between rounded-2xl border border-line bg-surface p-5 shadow-card transition-all hover:border-brand/50 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand/10 text-brand">
                    <Users className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[10px] font-bold uppercase text-brand">
                    Group Chat
                  </span>
                </div>
                <h3 className="mt-3.5 text-sm font-bold text-ink group-hover:text-brand">
                  Private Buying Rooms
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Shop together in reusable invite-code groups with live chat, custom item/qty
                  rules &amp; multi-address delivery.
                </p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Open a Room <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>

            <Link
              to="/catalog?mode=gift"
              className="group flex flex-col justify-between rounded-2xl border border-line bg-surface p-5 shadow-card transition-all hover:border-accent/50 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent">
                    <Gift className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] font-bold uppercase text-accent">
                    Surprise
                  </span>
                </div>
                <h3 className="mt-3.5 text-sm font-bold text-ink group-hover:text-accent">
                  Food Gift Drops
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Send sealed hampers &amp; staples to parents or friends anywhere in Nigeria - hide
                  or show prices at checkout.
                </p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent">
                Send a Gift <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>

            <Link
              to="/catalog"
              className="group flex flex-col justify-between rounded-2xl border border-line bg-surface p-5 shadow-card transition-all hover:border-brand/50 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    <HandCoins className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                    1-Tap Link
                  </span>
                </div>
                <h3 className="mt-3.5 text-sm font-bold text-ink group-hover:text-brand">
                  Pay For Me
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Fill your foodstuff basket and tap <strong>Pay For Me</strong> at checkout to send
                  a verified payment link to family, a partner, or abroad.
                </p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Build a Basket <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>

            <Link
              to="/catalog?mode=lock"
              className="group flex flex-col justify-between rounded-2xl border border-line bg-surface p-5 shadow-card transition-all hover:border-brand/50 hover:shadow-md"
            >
              <div>
                <div className="flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    <Lock className="h-5 w-5" />
                  </span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                    {installmentSettings.defaultDepositPct}% Down
                  </span>
                </div>
                <h3 className="mt-3.5 text-sm font-bold text-ink group-hover:text-brand">
                  Lock &amp; Pay
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                  Freeze today’s price and reserve stock with a deposit, then clear the balance
                  within {installmentSettings.defaultWindowMinDays}–{installmentSettings.defaultWindowMaxDays} days.
                </p>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand">
                Lock Prices <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* 3. SHOP BY CATEGORY BENTO */}
      <section className="border-b border-line bg-bg py-14 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <Reveal className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
                Aisles
              </p>
              <h2 className="mt-1.5 text-2xl font-bold text-ink sm:text-3xl">Shop by Category</h2>
              <p className="mt-1 text-sm text-ink-muted">
                Browse clean pantry staples, cooking oils, and farm-gate produce measured to exact
                weight.
              </p>
            </div>
            <Link
              to="/catalog"
              className="hidden items-center gap-1.5 text-sm font-semibold text-brand transition-transform hover:translate-x-0.5 sm:inline-flex"
            >
              <span>View all aisles</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </Reveal>

          <div className="mt-7 grid gap-5 md:grid-cols-3">
            {CATEGORY_SHOWCASE.map((cat, idx) => {
              const liveMatch = categories.find((c) => c.slug === cat.slug);
              const cover = liveCategoryCovers[cat.slug] || cat.image;
              return (
                <Reveal key={cat.slug} delayMs={idx * 60}>
                  <Link to={`/catalog?category=${cat.slug}`} className="group block">
                    <SpotlightCard className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card hover:border-line-strong">
                      <div className="relative aspect-[16/10] overflow-hidden bg-surface-soft">
                        <img
                          src={cover}
                          alt={cat.title}
                          loading="lazy"
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/65 to-transparent" />
                        {(liveMatch?.liveProductCount ?? 0) > 0 && (
                          <span className="absolute right-3 top-3 rounded-full bg-surface/95 px-2.5 py-0.5 text-[11px] font-semibold text-brand shadow-sm">
                            {liveMatch?.liveProductCount} live
                          </span>
                        )}
                      </div>
                      <div className="p-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-base font-bold text-ink group-hover:text-brand">
                            {cat.title}
                          </h3>
                          <ArrowRight className="h-4 w-4 text-ink-muted transition-transform group-hover:translate-x-1 group-hover:text-brand" />
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                          {cat.subtitle}
                        </p>
                      </div>
                    </SpotlightCard>
                  </Link>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      {/* Real Database-Backed Sponsored Home Ad Placement */}
      <section className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
        <SponsoredAdBanner placement="home_banner" />
      </section>

      {/* 4. LIVE FOODSTUFF GRID */}
      <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand">
              {liveCount > 0 ? 'Live Market' : 'Featured Pantry'}
            </p>
            <h2 className="mt-1 text-2xl font-bold text-ink sm:text-3xl">
              {liveCount > 0 ? 'Fresh Arrivals & Staples' : 'Popular Pantry Staples'}
            </h2>
          </div>
          <Link
            to="/catalog"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:text-brand-hover"
          >
            <span>Browse full market</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mb-6 flex flex-wrap gap-2">
          {categories.map((cat) => (
            <Link
              key={cat.slug}
              to={cat.slug === 'all' ? '/catalog' : `/catalog?category=${cat.slug}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink shadow-sm transition hover:border-brand hover:text-brand"
            >
              <span>{cat.name}</span>
              {(cat.liveProductCount ?? 0) > 0 && (
                <span className="font-mono-tabular rounded-full bg-emerald-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                  {cat.liveProductCount}
                </span>
              )}
            </Link>
          ))}
        </div>

        {productsLoading ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <ProductSkeletonCard key={idx} />
            ))}
          </div>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {products.slice(0, 9).map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      {/* 5. VERIFIED SUPPLIER STOREFRONTS */}
      {topVendors.length > 0 && (
        <section className="border-y border-line bg-surface py-14">
          <div className="mx-auto max-w-7xl px-4 sm:px-6">
            <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand">
                  Direct Stores
                </p>
                <h2 className="mt-1 text-2xl font-bold text-ink">Verified Supplier Storefronts</h2>
                <p className="mt-1 text-sm text-ink-muted">
                  Every approved trader and farm gets a dedicated storefront with verified ratings.
                </p>
              </div>
              <Link
                to={user ? '/onboarding?role=trader' : '/auth?role=trader'}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand hover:underline"
              >
                <span>Open your own storefront</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {topVendors.map((v) => (
                <Link
                  key={v.id}
                  to={`/store/${v.slug}`}
                  className="group flex items-center gap-4 rounded-xl border border-line bg-bg p-4 transition hover:border-brand hover:bg-surface hover:shadow-card"
                >
                  {v.logoUrl ? (
                    <img
                      src={v.logoUrl}
                      alt={v.businessName}
                      className="h-12 w-12 shrink-0 rounded-xl border border-line object-cover"
                    />
                  ) : (
                    <div
                      style={{ backgroundColor: v.brandAccentHex || '#0F3D3E' }}
                      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                    >
                      {v.businessName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold text-ink group-hover:text-brand">
                        {v.businessName}
                      </p>
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-xs font-semibold text-ink">
                        <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                        {v.overallScore.toFixed(1)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-ink-muted">
                      {v.tagline || `${v.pickupCity}, ${v.pickupState}`}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 6. HOW BESIDEMALL WORKS */}
      <section className="border-b border-line bg-bg py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-xl">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">
              How It Works
            </p>
            <h2 className="mt-1.5 text-2xl font-bold text-ink sm:text-3xl">
              From verified store to your kitchen in 3 steps
            </h2>
          </div>

          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {HOW_IT_WORKS.map((item) => (
              <div
                key={item.step}
                className="rounded-xl border border-line bg-surface p-6 shadow-card"
              >
                <span className="font-mono-tabular text-xs font-bold text-accent">
                  STEP {item.step}
                </span>
                <h3 className="mt-2.5 text-base font-bold text-ink">{item.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-ink-muted">{item.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. SHOPIFY-STYLE SELLER STOREFRONT CTA */}
      <section className="border-b border-line bg-[#0A2627] py-14 text-white">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 sm:px-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold text-[#FDE68A]">
              <Store className="h-3.5 w-3.5" />
              For Foodstuff Traders, Farms &amp; Agro Cooperatives
            </div>
            <h2 className="mt-3 text-2xl font-bold text-white sm:text-3xl">
              Launch your branded foodstuff storefront on BesideMall
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#C2D6D4]">
              Upload your store logo and cover banner, customize your shareable link
              (<code>besidemall.com/store/your-brand</code>), print your store QR poster for walk-in
              buyers, and get escrow-guaranteed payouts.
            </p>
          </div>
          <Link to={user ? '/onboarding?role=trader' : '/auth?role=trader'}>
            <Button variant="accent" size="lg">
              <span>Open Your Storefront</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </div>
      </section>

      {/* 8. FAQ ACCORDION */}
      <section className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand">
            Common Questions
          </p>
          <h2 className="mt-1.5 text-2xl font-bold text-ink">Trust, Weighing &amp; Storefronts</h2>
        </div>

        <div className="mt-8 divide-y divide-line rounded-xl border border-line bg-surface shadow-card">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div key={item.q} className="px-5 py-4">
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 text-left text-sm font-semibold text-ink"
                >
                  <span>{item.q}</span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-ink-muted transition-transform duration-200 ${
                      isOpen ? 'rotate-180 text-brand' : ''
                    }`}
                  />
                </button>
                <div className="bm-accordion-panel" data-open={isOpen}>
                  <div className="bm-accordion-inner">
                    <p className="pt-2.5 text-xs leading-relaxed text-ink-muted">{item.a}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-ink-muted">
          <ShieldCheck className="h-4 w-4 text-brand" />
          <span>Every verified order is protected by BesideMall Escrow &amp; Scale Audit.</span>
        </div>
      </section>
    </div>
  );
};
