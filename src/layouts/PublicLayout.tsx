import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  LogOut,
  Menu,
  Package,
  Search,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  User,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { OfflineBanner } from '../components/ui/OfflineBanner.tsx';
import { CartDrawer } from '../components/store/CartDrawer.tsx';
import { useCart } from '../context/CartContext.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useMyPortalAccess } from '../hooks/usePortalAccess.ts';
import { formatWeightFromGrams } from '../lib/money.ts';

export const PublicLayout: React.FC = () => {
  const { totalUnits, totalWeightGrams, setDrawerOpen } = useCart();
  const { user, signOut } = useAuth();
  const { data: portalAccess } = useMyPortalAccess(user?.id);
  const navigate = useNavigate();
  const location = useLocation();

  const [headerQuery, setHeaderQuery] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAccountMenuOpen(false);
    setMobileMenuOpen(false);
  }, [location.pathname]);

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

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium transition ${
      isActive ? 'text-brand font-semibold' : 'text-ink-muted hover:text-ink'
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <OfflineBanner />

      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-brand border border-line bg-surface text-ink lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <Link to="/" aria-label="BesideMall Home" className="shrink-0">
              <BrandLogo size="md" />
            </Link>
          </div>

          <form onSubmit={handleHeaderSearch} className="relative hidden max-w-md flex-1 lg:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={headerQuery}
              onChange={(e) => setHeaderQuery(e.target.value)}
              placeholder="Search rice, palm oil, tomatoes, gift hampers..."
              className="w-full rounded-brand border border-line bg-bg py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:bg-surface focus:outline-none"
            />
          </form>

          <nav className="hidden items-center gap-4 lg:flex">
            <NavLink to="/catalog" className={navLinkClass}>
              Shop
            </NavLink>
            <NavLink to="/group" className={navLinkClass}>
              Pools
            </NavLink>
            <NavLink to="/account" className={navLinkClass}>
              Orders
            </NavLink>
            <NavLink to="/join" className={navLinkClass}>
              Join
            </NavLink>
            <NavLink to="/finance" className={navLinkClass}>
              Finance
            </NavLink>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeSwitcher />

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded-brand border border-line bg-surface px-3 text-xs font-semibold text-ink transition hover:border-line-strong"
            >
              <ShoppingBag className="h-4 w-4 text-brand" />
              <span className="hidden sm:inline">
                {totalWeightGrams > 0 ? formatWeightFromGrams(totalWeightGrams) : 'Basket'}
              </span>
              <span className="tabular-naira inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-brand-ink">
                {totalUnits}
              </span>
            </button>

            {user ? (
              <div className="relative" ref={accountMenuRef}>
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-expanded={accountMenuOpen}
                  className="inline-flex h-9 items-center gap-1.5 rounded-brand bg-brand px-3 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover"
                >
                  <User className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Account</span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-lg">
                    <div className="border-b border-line px-3 py-2">
                      <p className="text-[11px] font-medium text-ink-muted">Signed in as</p>
                      <p className="truncate text-xs font-semibold text-ink">{user.email}</p>
                    </div>

                    <div className="py-1">
                      <Link
                        to="/account"
                        className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                      >
                        <Package className="h-3.5 w-3.5 text-brand" />
                        My Orders &amp; Delivery Profile
                      </Link>

                      {portalAccess?.isVendor && (
                        <Link
                          to="/vendor"
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                        >
                          <Store className="h-3.5 w-3.5 text-brand" />
                          Vendor Portal
                        </Link>
                      )}

                      {portalAccess?.isRider && (
                        <Link
                          to="/rider"
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-ink hover:bg-surface-soft"
                        >
                          <Truck className="h-3.5 w-3.5 text-brand" />
                          Delivery Agent Portal
                        </Link>
                      )}

                      {portalAccess?.canAccessAdmin && (
                        <Link
                          to="/admin"
                          className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-brand hover:bg-surface-soft"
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
              <Link
                to="/auth"
                className="inline-flex h-9 items-center rounded-brand bg-brand px-3.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>

        {/* Mobile navigation & search drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-line bg-surface px-4 py-3 lg:hidden">
            <form onSubmit={handleHeaderSearch} className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={headerQuery}
                onChange={(e) => setHeaderQuery(e.target.value)}
                placeholder="Search rice, palm oil, tomatoes..."
                className="w-full rounded-brand border border-line bg-bg py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
              />
            </form>
            <nav className="grid gap-1">
              <NavLink
                to="/catalog"
                className="rounded-lg px-3 py-2 text-sm font-medium text-ink hover:bg-surface-soft"
              >
                Shop Foodstuffs
              </NavLink>
              <NavLink
                to="/group"
                className="rounded-lg px-3 py-2 text-sm font-medium text-ink hover:bg-surface-soft"
              >
                Buy Together Pools
              </NavLink>
              <NavLink
                to="/account"
                className="rounded-lg px-3 py-2 text-sm font-medium text-ink hover:bg-surface-soft"
              >
                My Orders &amp; Profile
              </NavLink>
              <NavLink
                to="/join"
                className="rounded-lg px-3 py-2 text-sm font-medium text-ink hover:bg-surface-soft"
              >
                Sell or Partner on BesideMall
              </NavLink>
              <NavLink
                to="/finance"
                className="rounded-lg px-3 py-2 text-sm font-medium text-ink hover:bg-surface-soft"
              >
                BesideMall Finance
              </NavLink>
            </nav>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <CartDrawer />

      <footer className="border-t border-line bg-surface py-10 text-xs text-ink-muted">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <BrandLogo size="sm" />
            <p className="mt-3 max-w-md leading-relaxed">
              Fresh Nigerian foodstuff, pantry staples, and curated food hampers delivered across all
              36 states and the FCT. Digital-scale weight verified, price-protected, and backed by
              Escrow.
            </p>
          </div>

          <div>
            <p className="font-semibold text-ink">Shop BesideMall</p>
            <ul className="mt-2.5 space-y-2">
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
                  BesideMall Finance (Stock &amp; Trade Finance)
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <p className="font-semibold text-ink">Partners &amp; Legal</p>
            <ul className="mt-2.5 space-y-2">
              <li>
                <Link to="/join" className="hover:text-ink">
                  Onboard: Shopper, Restaurant, Trader, Farmer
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
              <li className="border-t border-line pt-2">
                <Link to="/legal/privacy" className="hover:text-ink">
                  Privacy Policy &amp; NDPA 2023
                </Link>
              </li>
              <li>
                <Link to="/legal/terms" className="hover:text-ink">
                  Terms of Service &amp; Trade Finance
                </Link>
              </li>
              <li>
                <Link to="/legal/escrow-returns" className="hover:text-ink">
                  Escrow, Weighing &amp; Returns
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
};
