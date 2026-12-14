import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  CreditCard,
  Landmark,
  Mail,
  MessageSquare,
  ShieldAlert,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import { useAdminCrm } from '../../context/AdminCrmContext.tsx';
import { useCredit } from '../../context/CreditContext.tsx';
import { useOperations } from '../../context/OperationsContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { formatNairaFromKobo } from '../../lib/money.ts';

export const AdminDashboardPage: React.FC = () => {
  const {
    clients,
    vendors,
    applications,
    notifications,
    supportThreads,
    campaigns,
    auditLogs,
    dailyEmailLimit,
    emailsSentToday,
  } = useAdminCrm();
  const { opsOrders, riders, riderQueries, disputes } = useOperations();
  const { applications: creditApps } = useCredit();
  const { installmentSettings, platformSettings, priceChangeRequests, adCampaigns } =
    useSettings();

  const totalClientSpendKobo = clients.reduce((sum, c) => sum + c.lifetimeSpendKobo, 0);
  const totalLockedBalancesKobo = clients.reduce(
    (sum, c) => sum + c.activeLockBalanceKobo,
    0
  );
  const customOverrideCount = clients.filter((c) => c.lockOverride?.enabled).length;
  const openThreads = supportThreads.filter((t) => t.status !== 'resolved');
  const pendingPrices = priceChangeRequests.filter((r) => r.status === 'pending_review');
  const pendingAds = adCampaigns.filter((a) => a.status === 'pending_approval');
  const openQueries = riderQueries.filter((q) => q.status !== 'resolved');
  const openDisputes = disputes.filter((d) => d.status === 'open');
  const pendingApplications = applications.filter(
    (a) => a.status === 'pending_review' || a.status === 'needs_info'
  );
  const pendingCreditApps = creditApps.filter((a) =>
    ['submitted', 'under_review', 'partner_submitted', 'approved'].includes(a.status)
  );

  const avgRiderScore =
    riders.length > 0
      ? (riders.reduce((sum, r) => sum + r.overallScore, 0) / riders.length).toFixed(2)
      : '4.80';

  const activeVendors = vendors.filter((v) => v.status === 'approved').length;

  return (
    <div className="space-y-6">
      {/* Executive KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Tracked Client Volume</span>
            <TrendingUp className="h-4 w-4 text-brand" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink tabular-naira">
            {formatNairaFromKobo(totalClientSpendKobo)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {clients.length} CRM accounts · {customOverrideCount} custom Lock &amp; Pay overrides
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Active Lock &amp; Pay Balance</span>
            <CreditCard className="h-4 w-4 text-brand" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink tabular-naira">
            {formatNairaFromKobo(totalLockedBalancesKobo)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Default policy: {installmentSettings.defaultDepositPct}% upfront ·{' '}
            {installmentSettings.defaultWindowMinDays}–{installmentSettings.defaultWindowMaxDays}{' '}
            days
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Fleet &amp; Vendor Health</span>
            <Truck className="h-4 w-4 text-brand" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink">
            {avgRiderScore} / 5.0
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {activeVendors}/{vendors.length} approved vendors · {opsOrders.length} active loads
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Resend Email Quota</span>
            <Mail className="h-4 w-4 text-brand" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink">
            {emailsSentToday} / {dailyEmailLimit}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {campaigns.length} campaigns logged · Free tier daily allowance
          </p>
        </div>
      </div>

      {/* Action Queues & Quick Links */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">Priority Action Queue</h2>
            <span className="text-xs font-medium text-ink-muted">
              Return payer default: {platformSettings.defaultReturnShippingPayer}
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
            <Link
              to="/admin/messages"
              className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 text-sm hover:border-brand"
            >
              <span className="flex items-center gap-2.5 font-medium text-ink">
                <MessageSquare className="h-4 w-4 text-brand" />
                Open Support &amp; Vendor Threads
              </span>
              <span className="flex items-center gap-2 font-semibold text-brand">
                {openThreads.length} pending <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/admin/settings"
              className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 text-sm hover:border-brand"
            >
              <span className="flex items-center gap-2.5 font-medium text-ink">
                <CheckCircle2 className="h-4 w-4 text-brand" />
                Vendor Price Review &amp; Ad Approvals
              </span>
              <span className="flex items-center gap-2 font-semibold text-brand">
                {pendingPrices.length} prices · {pendingAds.length} ads{' '}
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/admin/logistics"
              className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 text-sm hover:border-brand"
            >
              <span className="flex items-center gap-2.5 font-medium text-ink">
                <ShieldAlert className="h-4 w-4 text-brand" />
                Rider Queries &amp; Return Shipping Disputes
              </span>
              <span className="flex items-center gap-2 font-semibold text-brand">
                {openQueries.length} queries · {openDisputes.length} disputes{' '}
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/admin/credit"
              className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 text-sm hover:border-brand"
            >
              <span className="flex items-center gap-2.5 font-medium text-ink">
                <Landmark className="h-4 w-4 text-brand" />
                BesideMall Business Credit Queue
              </span>
              <span className="flex items-center gap-2 font-semibold text-brand">
                {pendingCreditApps.length} in pipeline{' '}
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/admin/crm?tab=applications"
              className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 text-sm hover:border-brand"
            >
              <span className="flex items-center gap-2.5 font-medium text-ink">
                <Users className="h-4 w-4 text-brand" />
                Farmer, Trader &amp; Restaurant Applications
              </span>
              <span className="flex items-center gap-2 font-semibold text-brand">
                {pendingApplications.length} awaiting review{' '}
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>

            <Link
              to="/admin/crm"
              className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 text-sm hover:border-brand"
            >
              <span className="flex items-center gap-2.5 font-medium text-ink">
                <Users className="h-4 w-4 text-brand" />
                Client &amp; Vendor CRM Overrides
              </span>
              <span className="flex items-center gap-2 font-semibold text-brand">
                {customOverrideCount} custom windows <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </Link>
          </div>
        </div>

        {/* Recent Broadcasts & System Audit */}
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">Recent Alerts &amp; Audit Activity</h2>
            <Link to="/admin/security" className="text-xs font-semibold text-brand hover:underline">
              Full Audit Trail
            </Link>
          </div>

          <div className="mt-4 space-y-3">
            {notifications.slice(0, 2).map((n) => (
              <div
                key={n.id}
                className="rounded-xl border border-line bg-bg p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-brand">
                    <Bell className="h-3.5 w-3.5" />
                    {n.recipientName}
                  </span>
                  <span className="text-ink-muted">{n.createdAt}</span>
                </div>
                <p className="mt-1 font-medium text-ink">{n.title}</p>
              </div>
            ))}

            {auditLogs.slice(0, 2).map((log) => (
              <div
                key={log.id}
                className="rounded-xl border border-line bg-surface-alt/50 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{log.target}</span>
                  <span className="text-ink-muted">{log.createdAt}</span>
                </div>
                <p className="mt-0.5 text-ink-muted">{log.summary}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
