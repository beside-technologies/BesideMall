import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  BarChart3,
  CreditCard,
  Landmark,
  Mail,
  MessageSquare,
  PackageCheck,
  Settings,
  ShieldCheck,
  Truck,
  Users,
} from 'lucide-react';
import { useAdminCrm } from '../context/AdminCrmContext.tsx';
import { useCredit } from '../context/CreditContext.tsx';
import { useOperations } from '../context/OperationsContext.tsx';
import { useSettings } from '../context/SettingsContext.tsx';

const navItemClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center justify-between gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
    isActive
      ? 'bg-brand text-white shadow-soft'
      : 'text-ink-muted hover:bg-surface-alt hover:text-ink'
  }`;

export const AdminLayout: React.FC = () => {
  const { supportThreads, notifications } = useAdminCrm();
  const { applications: creditApps } = useCredit();
  const { riderQueries, disputes } = useOperations();
  const { priceChangeRequests } = useSettings();

  const openThreadsCount = supportThreads.filter((t) => t.status !== 'resolved').length;
  const pendingCreditCount = creditApps.filter((a) =>
    ['submitted', 'under_review', 'partner_submitted', 'approved'].includes(a.status)
  ).length;
  const openLogisticsCount =
    riderQueries.filter((q) => q.status !== 'resolved').length +
    disputes.filter((d) => d.status === 'open').length;
  const pendingPricesCount = priceChangeRequests.filter(
    (r) => r.status === 'pending_review'
  ).length;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand">
            BesideMall Command Center
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Operations, CRM, Finance &amp; Communications
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
          <span className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium text-ink">
            {notifications.length} broadcasts sent
          </span>
          <span className="rounded-full border border-line bg-surface px-3 py-1.5 font-medium text-ink">
            {openThreadsCount} open conversations
          </span>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[248px_1fr] lg:items-start">
        <aside className="rounded-2xl border border-line bg-surface p-3 shadow-soft lg:sticky lg:top-24">
          <nav className="grid gap-1 sm:grid-cols-2 lg:grid-cols-1" aria-label="Admin sections">
            <NavLink to="/admin" end className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <BarChart3 className="h-4 w-4" />
                Overview KPIs
              </span>
            </NavLink>

            <NavLink to="/admin/moderation" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <PackageCheck className="h-4 w-4" />
                Catalog &amp; Vendors
              </span>
            </NavLink>

            <NavLink to="/admin/crm" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <Users className="h-4 w-4" />
                CRM &amp; Lock Overrides
              </span>
            </NavLink>

            <NavLink to="/admin/messages" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <MessageSquare className="h-4 w-4" />
                Messages &amp; Alerts
              </span>
              {openThreadsCount > 0 && (
                <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {openThreadsCount}
                </span>
              )}
            </NavLink>

            <NavLink to="/admin/marketing" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <Mail className="h-4 w-4" />
                Email Marketing
              </span>
            </NavLink>

            <NavLink to="/admin/payments" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <CreditCard className="h-4 w-4" />
                Payments &amp; Escrow
              </span>
            </NavLink>

            <NavLink to="/admin/credit" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <Landmark className="h-4 w-4" />
                BesideMall Finance
              </span>
              {pendingCreditCount > 0 && (
                <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {pendingCreditCount}
                </span>
              )}
            </NavLink>

            <NavLink to="/admin/logistics" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <Truck className="h-4 w-4" />
                Fleet, Queries &amp; Disputes
              </span>
              {openLogisticsCount > 0 && (
                <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {openLogisticsCount}
                </span>
              )}
            </NavLink>

            <NavLink to="/admin/settings" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <Settings className="h-4 w-4" />
                Policies, Prices &amp; Ads
              </span>
              {pendingPricesCount > 0 && (
                <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
                  {pendingPricesCount}
                </span>
              )}
            </NavLink>

            <NavLink to="/admin/security" className={navItemClass}>
              <span className="flex items-center gap-2.5">
                <ShieldCheck className="h-4 w-4" />
                Staff Roles &amp; Audit
              </span>
            </NavLink>
          </nav>
        </aside>

        <section className="min-w-0">
          <Outlet />
        </section>
      </div>
    </div>
  );
};
