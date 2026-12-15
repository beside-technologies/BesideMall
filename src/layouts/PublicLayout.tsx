import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { Search, ShoppingBag } from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { OfflineBanner } from '../components/ui/OfflineBanner.tsx';
import { CartDrawer } from '../components/store/CartDrawer.tsx';
import { useCart } from '../context/CartContext.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { formatWeightFromGrams } from '../lib/money.ts';

export const PublicLayout: React.FC = () => {
  const { totalUnits, totalWeightGrams, setDrawerOpen } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [headerQuery, setHeaderQuery] = useState('');

  const handleHeaderSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = headerQuery.trim();
    navigate(q ? `/catalog?q=${encodeURIComponent(q)}` : '/catalog');
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium transition ${
      isActive ? 'text-brand font-semibold' : 'text-ink-muted hover:text-ink'
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-bg text-ink">
      <OfflineBanner />
      {/* Main Clean Grocery Header */}
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3.5">
          <Link to="/" aria-label="BesideMall Home" className="shrink-0">
            <BrandLogo size="md" />
          </Link>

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

          <div className="flex items-center gap-2.5">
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

            <Link
              to="/auth"
              className="inline-flex h-9 items-center rounded-brand bg-brand px-3.5 text-xs font-semibold text-brand-ink transition hover:bg-brand-hover"
            >
              {user ? 'Account' : 'Sign In'}
            </Link>
          </div>
        </div>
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
            <p className="font-semibold text-ink">Ways to Shop</p>
            <ul className="mt-2.5 space-y-2">
              <li>
                <Link to="/group" className="hover:text-ink">
                  Buy Together &amp; Chip-In Pools
                </Link>
              </li>
              <li>
                <Link to="/gift/BM-GIFT-3310" className="hover:text-ink">
                  Surprise Gift Claim Demo
                </Link>
              </li>
              <li>
                <Link to="/pay-for-me/BM-PFM-4109" className="hover:text-ink">
                  Pay For Me Cart Link Demo
                </Link>
              </li>
              <li>
                <Link to="/account" className="hover:text-ink">
                  Orders &amp; BesideMall Wallet
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="font-semibold text-ink">Operations</p>
            <ul className="mt-2.5 space-y-2">
              <li>
                <Link to="/join" className="hover:text-ink">
                  Onboard: Shopper, Restaurant, Trader, Farmer
                </Link>
              </li>
              <li>
                <Link to="/finance" className="hover:text-ink">
                  BesideMall Finance (Stock &amp; Trade Finance)
                </Link>
              </li>
              <li>
                <Link to="/vendor" className="hover:text-ink">
                  Vendor Portal &amp; Price Requests
                </Link>
              </li>
              <li>
                <Link to="/rider" className="hover:text-ink">
                  Delivery Agent Portal
                </Link>
              </li>
              <li>
                <Link to="/admin" className="hover:text-ink">
                  Admin Command Center
                </Link>
              </li>
              <li>
                <Link to="/admin/crm" className="hover:text-ink">
                  CRM, Messages &amp; Email Studio
                </Link>
              </li>
              <li>
                <Link to="/admin/logistics" className="hover:text-ink">
                  Logistics, Queries &amp; Disputes
                </Link>
              </li>
              <li>
                <Link to="/admin/settings" className="hover:text-ink">
                  Owner Settings &amp; Ads
                </Link>
              </li>
              <li className="pt-2 border-t border-line">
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
