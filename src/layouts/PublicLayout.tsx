import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { openCookiePreferences } from '../components/ui/CookieConsentBanner.tsx';
import { NotificationBellPopover } from '../components/ui/NotificationBellPopover.tsx';
import { Button } from '../components/ui/Button.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { OfflineBanner } from '../components/ui/OfflineBanner.tsx';
import { KycReminderBanner } from '../components/ui/KycReminderBanner.tsx';
import { CartDrawer } from '../components/store/CartDrawer.tsx';
import { useCart } from '../context/CartContext.tsx';
import { useActiveBuyingRoom } from '../context/ActiveBuyingRoomContext.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { formatNairaFromKobo } from '../lib/money.ts';

const STORE_CATEGORIES = [
  { to: '/catalog', label: 'All Foodstuff' },
  { to: '/catalog?category=grains-swallows', label: 'Grains & Swallows' },
  { to: '/catalog?category=fresh-produce', label: 'Fresh Produce' },
  { to: '/catalog?category=oils-condiments', label: 'Oils & Condiments' },
  { to: '/catalog?category=proteins-seafood', label: 'Proteins & Seafood' },
  { to: '/catalog?category=food-gift-boxes', label: 'Food Gift Boxes' },
];

export const PublicLayout: React.FC = () => {
  const { totalUnits, subtotalKobo, setDrawerOpen } = useCart();
  const { activeRoom, exitGroupShoppingMode } = useActiveBuyingRoom();
  const { user, profile, portalAccess, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [headerQuery, setHeaderQuery] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = headerQuery.trim();
    setMobileMenuOpen(false);
    navigate(q ? `/catalog?q=${encodeURIComponent(q)}` : '/catalog');
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    await signOut();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <OfflineBanner />
      <KycReminderBanner />

      {/* Top Utility Bar */}
      <div className="border-b border-inverse-border bg-inverse-bg text-inverse-ink">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2 text-xs sm:px-6">
          <span className="text-inverse-muted">
            Fresh Nigerian foodstuff across all 36 states + FCT. Scale-verified weight &amp; escrow
            protected.
          </span>
          <div className="hidden items-center gap-5 sm:flex">
            <Link
              to="/rooms"
              className="font-medium text-inverse-ink transition-opacity hover:opacity-85"
            >
              Buying Rooms
            </Link>
            <Link
              to="/group"
              className="text-inverse-muted transition-colors hover:text-inverse-ink"
            >
              Buy Together Pools
            </Link>
            <Link
              to="/finance"
              className="text-inverse-muted transition-colors hover:text-inverse-ink"
            >
              BesideMall Finance
            </Link>
            <Link
              to={user ? '/onboarding?role=trader' : '/auth?role=trader'}
              className="font-medium text-inverse-ink transition-opacity hover:opacity-85"
            >
              Sell on BesideMall
            </Link>
          </div>
        </div>
      </div>

      {/* Main E-Commerce Header */}
      <header className="sticky top-0 z-40 border-b border-line bg-bg/95 backdrop-blur">
        {activeRoom && !location.pathname.startsWith('/rooms') && (
          <div
            className="border-b border-white/15 px-4 py-2 text-xs text-white"
            style={{ backgroundColor: activeRoom.accentHex || '#0F3D3E' }}
          >
            <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 sm:px-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300 animate-pulse" />
                <span className="truncate font-semibold">
                  Shopping for Buying Room: {activeRoom.name} (Round {activeRoom.roundNumber})
                </span>
                {activeRoom.productScope === 'single_vendor' && activeRoom.vendorName && (
                  <span className="hidden rounded-full bg-white/15 px-2 py-0.5 text-[11px] sm:inline">
                    Store: {activeRoom.vendorName}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link
                  to={`/rooms/${activeRoom.inviteCode}`}
                  className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-ink hover:opacity-90"
                >
                  Back to Room
                </Link>
                <button
                  type="button"
                  onClick={exitGroupShoppingMode}
                  className="rounded-lg border border-white/30 px-2 py-1 text-[11px] font-medium text-white/90 hover:bg-white/15"
                >
                  Exit
                </button>
              </div>
            </div>
          </div>
        )}
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <Link to="/" className="flex shrink-0 items-center" aria-label="BesideMall Home">
            <BrandLogo size="md" />
          </Link>

          {/* Center Pill Search Bar */}
          <form onSubmit={handleHeaderSearch} className="hidden max-w-xl flex-1 md:block">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={headerQuery}
                onChange={(e) => setHeaderQuery(e.target.value)}
                placeholder="Search local rice, palm oil, garri, honey beans, smoked fish..."
                className="h-10 w-full rounded-full border border-line-strong bg-surface-soft pl-10 pr-24 text-sm text-ink placeholder:text-ink-muted/75 transition-colors hover:border-ink-muted/50 focus:bg-surface"
              />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-brand px-3.5 py-1.5 text-xs font-medium text-brand-ink transition-colors hover:bg-brand-hover"
              >
                Search
              </button>
            </div>
          </form>

          {/* Desktop Right Store Actions */}
          <div className="hidden items-center gap-2 lg:flex">
            <ThemeSwitcher />

            {portalAccess.canAccessAdmin && (
              <Link to="/admin">
                <Button variant="secondary" size="sm" className="whitespace-nowrap">
                  <ShieldCheck className="h-3.5 w-3.5 text-brand" />
                  <span>Admin Console</span>
                </Button>
              </Link>
            )}

            {portalAccess.isVendor && !portalAccess.canAccessAdmin && (
              <Link to="/vendor">
                <Button variant="secondary" size="sm" className="whitespace-nowrap">
                  <Store className="h-3.5 w-3.5 text-brand" />
                  <span>Vendor Hub</span>
                </Button>
              </Link>
            )}

            {portalAccess.isRider && !portalAccess.canAccessAdmin && (
              <Link to="/rider">
                <Button variant="secondary" size="sm" className="whitespace-nowrap">
                  <Truck className="h-3.5 w-3.5 text-brand" />
                  <span>Rider Hub</span>
                </Button>
              </Link>
            )}

            {user && <NotificationBellPopover enabled={Boolean(user)} />}

            {user ? (
              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-expanded={accountMenuOpen}
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink shadow-sm transition-colors hover:bg-surface-soft"
                >
                  <User className="h-3.5 w-3.5 text-brand" />
                  <span>{profile?.full_name?.split(' ')[0] || 'Account'}</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
                    <div className="border-b border-line px-3 py-2">
                      <p className="text-[11px] text-ink-muted">Signed in as</p>
                      <p className="truncate text-xs font-semibold text-ink">{user.email}</p>
                    </div>

                    <div className="py-1">
                      <Link
                        to="/account"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                      >
                        <Package className="h-3.5 w-3.5 text-brand" />
                        My Account &amp; Orders
                      </Link>
                      <Link
                        to="/account#support"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                      >
                        <MessageSquare className="h-3.5 w-3.5 text-brand" />
                        Notifications &amp; Support
                      </Link>

                      {portalAccess.isVendor ? (
                        <Link
                          to="/vendor"
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                        >
                          <Store className="h-3.5 w-3.5 text-brand" />
                          Vendor Portal &amp; Storefront
                        </Link>
                      ) : (
                        <Link
                          to="/onboarding?role=trader"
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                        >
                          <UserPlus className="h-3.5 w-3.5 text-brand" />
                          Open a Business / Farm Store
                        </Link>
                      )}

                      {portalAccess.isRider && (
                        <Link
                          to="/rider"
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                        >
                          <Truck className="h-3.5 w-3.5 text-brand" />
                          Delivery Agent Portal
                        </Link>
                      )}

                      {portalAccess.canAccessAdmin && (
                        <Link
                          to="/admin"
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-brand hover:bg-emerald-soft/60"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Admin Command Center
                        </Link>
                      )}
                    </div>

                    <div className="border-t border-line pt-1">
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-danger hover:bg-danger/10"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Link to="/auth">
                <Button variant="secondary" size="sm" className="whitespace-nowrap">
                  <User className="h-3.5 w-3.5" />
                  <span>Sign In</span>
                </Button>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-brand px-3.5 text-xs font-medium text-brand-ink shadow-sm transition-colors hover:bg-brand-hover"
            >
              <ShoppingBag className="h-4 w-4" />
              <span className="tabular-naira">
                {totalUnits > 0
                  ? `${totalUnits} (${formatNairaFromKobo(subtotalKobo)})`
                  : 'Basket'}
              </span>
            </button>
          </div>

          {/* Mobile Header Controls */}
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open foodstuff basket"
              className="relative inline-flex items-center justify-center rounded-lg border border-line bg-surface p-2 text-ink"
            >
              <ShoppingBag className="h-4 w-4" />
              {totalUnits > 0 && (
                <span className="font-mono-tabular absolute -right-1.5 -top-1.5 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
                  {totalUnits}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((o) => !o)}
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle menu"
              className="inline-flex items-center justify-center rounded-lg border border-line bg-surface p-2 text-ink"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Clean Category Strip */}
        <div className="hidden border-t border-line bg-surface-soft/80 md:block">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 sm:px-6">
            <nav className="flex items-center gap-1" aria-label="Foodstuff categories">
              {STORE_CATEGORIES.map((item) => (
                <Link
                  key={item.label}
                  to={item.to}
                  className="px-3 py-2.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="flex items-center gap-5">
              <NavLink
                to="/rooms"
                className={({ isActive }) =>
                  `py-2.5 text-xs font-semibold transition-colors ${
                    isActive ? 'text-accent' : 'text-brand hover:text-accent'
                  }`
                }
              >
                Buying Rooms
              </NavLink>
              <NavLink
                to="/group"
                className={({ isActive }) =>
                  `py-2.5 text-xs font-medium transition-colors ${
                    isActive ? 'text-accent font-semibold' : 'text-ink-muted hover:text-ink'
                  }`
                }
              >
                Buy Together
              </NavLink>
              <NavLink
                to="/finance"
                className={({ isActive }) =>
                  `py-2.5 text-xs font-medium transition-colors ${
                    isActive ? 'text-accent font-semibold' : 'text-ink-muted hover:text-ink'
                  }`
                }
              >
                Trade Finance
              </NavLink>
            </div>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="space-y-4 border-t border-line bg-surface px-4 py-4 lg:hidden">
            <form onSubmit={handleHeaderSearch} className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={headerQuery}
                onChange={(e) => setHeaderQuery(e.target.value)}
                placeholder="Search rice, palm oil, garri, tomatoes..."
                className="h-10 w-full rounded-lg border border-line-strong bg-surface-soft pl-9 pr-3 text-sm text-ink"
              />
            </form>
            <nav className="grid grid-cols-2 gap-1.5">
              {STORE_CATEGORIES.map((item) => (
                <Link
                  key={item.label}
                  to={item.to}
                  className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-xs font-medium text-ink"
                >
                  {item.label}
                </Link>
              ))}
              <Link
                to="/rooms"
                className="rounded-lg border border-brand/30 bg-brand/10 px-3 py-2 text-xs font-semibold text-brand"
              >
                Buying Rooms (Groups)
              </Link>
              <Link
                to="/group"
                className="rounded-lg border border-accent/30 bg-tint px-3 py-2 text-xs font-semibold text-accent"
              >
                Buy Together Pools
              </Link>
              <Link
                to="/finance"
                className="rounded-lg border border-line bg-surface-soft px-3 py-2 text-xs font-medium text-ink"
              >
                BesideMall Finance
              </Link>
            </nav>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <ThemeSwitcher />
              <div className="flex flex-wrap items-center gap-2">
                {portalAccess.canAccessAdmin && (
                  <Link to="/admin">
                    <Button variant="secondary" size="sm">
                      Admin
                    </Button>
                  </Link>
                )}
                {portalAccess.isVendor && (
                  <Link to="/vendor">
                    <Button variant="secondary" size="sm">
                      Vendor
                    </Button>
                  </Link>
                )}
                {portalAccess.isRider && (
                  <Link to="/rider">
                    <Button variant="secondary" size="sm">
                      Rider
                    </Button>
                  </Link>
                )}
                <Link to={user ? '/account' : '/auth'}>
                  <Button size="sm">{user ? 'My Account' : 'Sign In'}</Button>
                </Link>
              </div>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <CartDrawer />

      <footer className="border-t border-line bg-surface py-12 text-xs text-ink-muted">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 sm:px-6 md:grid-cols-4">
          <div className="md:col-span-2">
            <BrandLogo size="sm" />
            <p className="mt-3 max-w-md leading-relaxed">
              Fresh Nigerian foodstuff, pantry staples, and curated food hampers delivered across all
              36 states and the FCT. Digital-scale weight verified, price-protected, and backed by
              Escrow.
            </p>
            <p className="mt-4 text-[11px] text-ink-muted/80">
              &copy; {new Date().getFullYear()} BesideMall. All rights reserved.
            </p>
          </div>

          <div>
            <p className="font-semibold text-ink">Shop BesideMall</p>
            <ul className="mt-3 space-y-2.5">
              <li>
                <Link to="/catalog" className="hover:text-ink">
                  Browse Foodstuff Catalog
                </Link>
              </li>
              <li>
                <Link to="/group" className="hover:text-ink">
                  Buy Together &amp; Chip-In Pools
                </Link>
              </li>
              <li>
                <Link to="/account" className="hover:text-ink">
                  My Orders &amp; Delivery Profile
                </Link>
              </li>
              <li>
                <Link to="/finance" className="hover:text-ink">
                  BesideMall Finance
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="font-semibold text-ink">Partners &amp; Policies</p>
            <ul className="mt-3 space-y-2.5">
              <li>
                <Link
                  to={user ? '/onboarding?role=trader' : '/auth?role=trader'}
                  className="hover:text-ink"
                >
                  Open a Vendor or Farm Storefront
                </Link>
              </li>
              <li>
                <Link to="/vendor" className="hover:text-ink">
                  Vendor Portal
                </Link>
              </li>
              <li>
                <Link to="/rider" className="hover:text-ink">
                  Delivery Agent Portal
                </Link>
              </li>
              <li className="border-t border-line pt-2.5">
                <Link to="/legal/privacy" className="hover:text-ink">
                  Privacy Policy &amp; NDPA 2023
                </Link>
              </li>
              <li>
                <Link to="/legal/terms" className="hover:text-ink">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link to="/legal/escrow-returns" className="hover:text-ink">
                  Escrow, Weighing &amp; Returns
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={openCookiePreferences}
                  className="hover:text-ink"
                >
                  Cookie Preferences
                </button>
              </li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
};
