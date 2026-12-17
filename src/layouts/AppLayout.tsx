import React, { useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  Landmark,
  LogOut,
  Menu,
  MessageCircle,
  PackageCheck,
  ShieldCheck,
  ShoppingBag,
  Store,
  Truck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { BrandLogo } from '../components/ui/BrandLogo.tsx';
import { ThemeSwitcher } from '../components/ui/ThemeSwitcher.tsx';
import { OfflineBanner } from '../components/ui/OfflineBanner.tsx';
import { KycReminderBanner } from '../components/ui/KycReminderBanner.tsx';
import {
  NotificationBellPopover,
  useUnreadNotificationCount,
} from '../components/ui/NotificationBellPopover.tsx';
import { CartDrawer } from '../components/store/CartDrawer.tsx';
import { StateBlock } from '../components/ui/StateBlock.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useCart } from '../context/CartContext.tsx';
import { isSupabaseConfigured } from '../lib/supabase.ts';

function formatRoleLabel(accountType?: string | null, isStaff?: boolean, isVendor?: boolean): string {
  if (isStaff) return 'BesideMall Staff';
  if (isVendor) return 'Verified Supplier';
  switch (accountType) {
    case 'restaurant':
      return 'Restaurant / Food Business';
    case 'trader':
      return 'Foodstuff Trader';
    case 'farmer':
      return 'Farm-Gate Producer';
    default:
      return 'Individual Shopper';
  }
}

export const AppLayout: React.FC = () => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user, profile, portalAccess, loading, accountLoaded, needsOnboarding, signOut } =
    useAuth();
  const { totalUnits, setDrawerOpen: setCartDrawerOpen } = useCart();
  const unreadNotifs = useUnreadNotificationCount(Boolean(user));
  const navigate = useNavigate();

  if (loading || (user && !accountLoaded)) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20">
        <StateBlock mode="loading" title="Loading your BesideMall account" />
      </div>
    );
  }

  if (isSupabaseConfigured && !user) {
    return <Navigate to="/auth?next=%2Faccount" replace />;
  }

  if (needsOnboarding) {
    return <Navigate to="/onboarding" replace />;
  }

  const displayName =
    profile?.business_name || profile?.full_name || user?.email?.split('@')[0] || 'My Account';
  const roleLabel = formatRoleLabel(
    profile?.account_type,
    portalAccess.canAccessAdmin,
    portalAccess.isVendor
  );

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen bg-surface-soft text-ink dark:bg-bg">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-[100dvh] lg:overflow-hidden">
        <div className="shrink-0 border-b border-line px-5 py-5">
          <Link to="/" aria-label="BesideMall Home">
            <BrandLogo size="sm" />
          </Link>
          <div className="mt-4 truncate text-sm font-semibold text-ink">{displayName}</div>
          <div className="truncate text-xs text-ink-muted">{roleLabel}</div>
          {user?.email && (
            <div className="mt-0.5 truncate text-[11px] text-ink-muted/80">{user.email}</div>
          )}
        </div>

        <nav
          className="sidebar-scroll min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain p-3"
          aria-label="Account navigation"
        >
          <NavLink
            to="/account"
            end
            className={({ isActive }) =>
              `flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-emerald-soft text-brand'
                  : 'text-ink-muted hover:bg-surface-soft hover:text-ink'
              }`
            }
          >
            <span className="flex items-center gap-2.5">
              <PackageCheck className="h-4 w-4 shrink-0" />
              <span>Orders &amp; Profile</span>
            </span>
          </NavLink>

          <button
            type="button"
            onClick={() => setCartDrawerOpen(true)}
            className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <span className="flex items-center gap-2.5">
              <ShoppingBag className="h-4 w-4 shrink-0" />
              <span>Basket &amp; Checkout</span>
            </span>
            {totalUnits > 0 && (
              <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                {totalUnits}
              </span>
            )}
          </button>

          <Link
            to="/account#support"
            className="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <span className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 shrink-0 text-brand" />
              <span>Notifications &amp; Support</span>
            </span>
            {unreadNotifs > 0 && (
              <span className="font-mono-tabular rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                {unreadNotifs > 9 ? '9+' : unreadNotifs}
              </span>
            )}
          </Link>

          <Link
            to="/rooms"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-brand transition-colors hover:bg-surface-soft"
          >
            <MessageCircle className="h-4 w-4 shrink-0" />
            <span>Buying Rooms</span>
          </Link>

          <Link
            to="/group"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <Users className="h-4 w-4 shrink-0" />
            <span>Buy Together Pools</span>
          </Link>

          <Link
            to="/finance"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
          >
            <Landmark className="h-4 w-4 shrink-0" />
            <span>BesideMall Finance</span>
          </Link>

          {!portalAccess.isVendor && (
            <Link
              to="/onboarding?role=trader"
              className="flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-soft hover:text-ink"
            >
              <UserPlus className="h-4 w-4 shrink-0 text-accent" />
              <span>Open a Business Store</span>
            </Link>
          )}
        </nav>

        <div className="shrink-0 space-y-2 border-t border-line p-4">
          <Link
            to="/catalog"
            className="flex h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface-soft px-3 text-xs font-medium text-ink transition-colors hover:bg-surface-subtle"
          >
            <Store className="h-4 w-4 text-brand" />
            <span>Browse Live Market</span>
          </Link>

          {portalAccess.isVendor && (
            <Link
              to="/vendor"
              className="flex h-9 items-center justify-center gap-2 rounded-lg border border-brand/30 bg-emerald-soft px-3 text-xs font-semibold text-brand transition-colors hover:opacity-90"
            >
              <Store className="h-3.5 w-3.5" />
              <span>Open Vendor Portal</span>
            </Link>
          )}

          {portalAccess.isRider && (
            <Link
              to="/rider"
              className="flex h-9 items-center justify-center gap-2 rounded-lg border border-brand/30 bg-emerald-soft px-3 text-xs font-semibold text-brand transition-colors hover:opacity-90"
            >
              <Truck className="h-3.5 w-3.5" />
              <span>Open Rider Portal</span>
            </Link>
          )}

          {portalAccess.canAccessAdmin && (
            <Link
              to="/admin"
              className="flex h-9 items-center justify-center gap-2 rounded-lg bg-brand px-3 text-xs font-semibold text-brand-ink transition-colors hover:bg-brand-hover"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Open Admin Console</span>
            </Link>
          )}

          <div className="flex items-center justify-between pt-1">
            <ThemeSwitcher />
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-surface-soft hover:text-danger"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <OfflineBanner />
        <KycReminderBanner />

        {/* Desktop Top Utility Bar (Stripe / Shopify-style persistent Notification Bell & Basket) */}
        <div className="no-print sticky top-0 z-30 hidden items-center justify-between border-b border-line bg-surface/95 px-6 py-2.5 backdrop-blur lg:flex">
          <p className="text-xs font-medium text-ink-muted">
            Signed in as <strong className="text-ink">{displayName}</strong>
          </p>
          <div className="flex items-center gap-2.5">
            <NotificationBellPopover enabled={Boolean(user)} />
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:border-brand"
            >
              <ShoppingBag className="h-3.5 w-3.5 text-brand" />
              <span>Basket</span>
              {totalUnits > 0 && (
                <span className="rounded-full bg-accent px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {totalUnits}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Mobile Header */}
        <div className="no-print sticky top-0 z-30 lg:hidden">
          <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3">
            <Link to="/">
              <BrandLogo size="sm" />
            </Link>
            <div className="flex items-center gap-2">
              <NotificationBellPopover enabled={Boolean(user)} />
              <button
                type="button"
                onClick={() => setCartDrawerOpen(true)}
                aria-label="Open basket"
                className="relative rounded-lg border border-line p-2 text-ink"
              >
                <ShoppingBag className="h-4 w-4" />
                {totalUnits > 0 && (
                  <span className="font-mono-tabular absolute -right-1 -top-1 rounded-full bg-accent px-1.5 text-[10px] font-semibold text-white">
                    {totalUnits}
                  </span>
                )}
              </button>
              <ThemeSwitcher />
              <button
                type="button"
                onClick={() => setDrawerOpen((o) => !o)}
                aria-label="Toggle menu"
                className="rounded-lg border border-line p-2 text-ink"
              >
                {drawerOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </header>

          {drawerOpen && (
            <div className="border-b border-line bg-surface p-3 shadow-sm">
              <nav className="space-y-1">
                <Link
                  to="/account"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg bg-emerald-soft px-3 py-2 text-sm font-medium text-brand"
                >
                  <PackageCheck className="h-4 w-4" />
                  <span>Orders &amp; Profile</span>
                </Link>
                <Link
                  to="/catalog"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-muted hover:bg-surface-soft"
                >
                  <Store className="h-4 w-4" />
                  <span>Browse Live Market</span>
                </Link>
                <Link
                  to="/group"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-muted hover:bg-surface-soft"
                >
                  <Users className="h-4 w-4" />
                  <span>Buy Together Pools</span>
                </Link>
                {portalAccess.isVendor && (
                  <Link
                    to="/vendor"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold text-brand"
                  >
                    <Store className="h-4 w-4" />
                    <span>Open Vendor Portal</span>
                  </Link>
                )}
                {portalAccess.isRider && (
                  <Link
                    to="/rider"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold text-brand"
                  >
                    <Truck className="h-4 w-4" />
                    <span>Open Rider Portal</span>
                  </Link>
                )}
                {portalAccess.canAccessAdmin && (
                  <Link
                    to="/admin"
                    onClick={() => setDrawerOpen(false)}
                    className="flex items-center gap-2.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-brand-ink"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Open Admin Console</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-danger"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </nav>
            </div>
          )}
        </div>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>

      <CartDrawer />
    </div>
  );
};
