import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  CreditCard,
  Download,
  PackageCheck,
  ShieldAlert,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { buildCsvDownload } from '../../lib/financialGuards.ts';
import {
  resolveDateRange,
  useAdminAnalytics,
  type DateRangePreset,
} from '../../hooks/useAnalytics.ts';

export const AdminDashboardPage: React.FC = () => {
  const [preset, setPreset] = useState<DateRangePreset>('30d');
  const [customFrom, setCustomFrom] = useState<string>(
    new Date(Date.now() - 14 * 86400 * 1000).toISOString().slice(0, 10)
  );
  const [customTo, setCustomTo] = useState<string>(new Date().toISOString().slice(0, 10));

  const { fromIso, toIso } = useMemo(
    () => resolveDateRange(preset, customFrom, customTo),
    [preset, customFrom, customTo]
  );

  const { data, isLoading, error } = useAdminAnalytics(fromIso, toIso);

  const dailyChartData = useMemo(
    () =>
      (data?.daily ?? []).map((d) => ({
        day: d.day.slice(5),
        orders: d.orders,
        gmvNaira: Math.round(d.gmv_kobo / 100),
      })),
    [data?.daily]
  );

  const kpis = data?.kpis;
  const queues = data?.queues;

  const takeRatePct =
    kpis && kpis.gmv_kobo > 0
      ? ((kpis.commission_revenue_kobo / kpis.gmv_kobo) * 100).toFixed(1)
      : '0.0';

  const handleExportCsv = () => {
    if (!data) return;
    buildCsvDownload(
      `besidemall-admin-analytics-${preset}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Date', 'Orders', 'GMV (Naira)'],
      data.daily.map((d) => [d.day, String(d.orders), (d.gmv_kobo / 100).toFixed(2)])
    );
  };

  return (
    <div className="space-y-6">
      {/* Date Range Filter & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'today', label: 'Today' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'custom', label: 'Custom' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPreset(opt.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                preset === opt.id
                  ? 'bg-brand text-brand-ink'
                  : 'bg-surface-soft text-ink-muted hover:text-ink'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {preset === 'custom' && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-ink"
              />
              <span className="text-ink-muted">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-ink"
              />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={!data || data.daily.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" /> Export Daily CSV
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          {error.message}
        </div>
      )}

      {isLoading || !data || !kpis || !queues ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl border border-line bg-surface" />
          ))}
        </div>
      ) : (
        <>
          {/* Live KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>GMV (Verified Orders)</span>
                <TrendingUp className="h-4 w-4 text-brand" />
              </div>
              <p className="tabular-naira mt-2 text-2xl font-bold text-ink">
                {formatNairaFromKobo(kpis.gmv_kobo)}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {kpis.total_orders} placed &middot; {kpis.delivered_orders} delivered &middot;{' '}
                {kpis.cancelled_orders} cancelled
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Commission &amp; Take Rate</span>
                <CreditCard className="h-4 w-4 text-brand" />
              </div>
              <p className="tabular-naira mt-2 text-2xl font-bold text-ink">
                {formatNairaFromKobo(kpis.commission_revenue_kobo)}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Take rate: <strong>{takeRatePct}%</strong> &middot; Delivery rev:{' '}
                {formatNairaFromKobo(kpis.delivery_revenue_kobo)}
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Payout Backlog &amp; Wallet</span>
                <Wallet className="h-4 w-4 text-brand" />
              </div>
              <p className="tabular-naira mt-2 text-2xl font-bold text-ink">
                {formatNairaFromKobo(
                  kpis.pending_vendor_payouts_kobo + kpis.pending_rider_payouts_kobo
                )}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Wallet liability: {formatNairaFromKobo(kpis.wallet_liability_kobo)} &middot;{' '}
                {kpis.rejected_proofs} rejected proofs
              </p>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
              <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                <span>Customers &amp; Supply</span>
                <Users className="h-4 w-4 text-brand" />
              </div>
              <p className="tabular-naira mt-2 text-2xl font-bold text-ink">
                {kpis.unique_buyers} buyers
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {kpis.repeat_buyers} repeat &middot; {queues.active_vendors} vendors &middot;{' '}
                {queues.active_riders} riders
              </p>
            </div>
          </div>

          {/* Interactive Recharts Analytics Row */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft lg:col-span-7">
              <h2 className="text-base font-semibold text-ink">Daily GMV Trend (₦)</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Aggregated directly in Postgres from verified orders in the selected window.
              </p>
              <div className="mt-4 h-64 w-full">
                {dailyChartData.length === 0 ? (
                  <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-line text-xs text-ink-muted">
                    No order activity recorded in this date range yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dailyChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                      <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(value) => [
                          `₦${Number(value ?? 0).toLocaleString()}`,
                          'GMV',
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="gmvNaira"
                        stroke="#0f766e"
                        fill="#0f766e"
                        fillOpacity={0.15}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft lg:col-span-5">
              <h2 className="text-base font-semibold text-ink">Order Conversion Funnel</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Drop-off across Placed &rarr; Paid &rarr; Accepted &rarr; Dispatched &rarr; Delivered.
              </p>
              <div className="mt-4 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.funnel} layout="vertical" margin={{ left: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="stage" width={110} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#0f766e" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Live Action Queues + Vendor Leaderboard & Catalog Health */}
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft lg:col-span-5">
              <h2 className="text-base font-semibold text-ink">Live Operations Action Queues</h2>
              <div className="mt-4 space-y-2.5 text-sm">
                <Link
                  to="/admin/payments"
                  className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 hover:border-brand"
                >
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <CreditCard className="h-4 w-4 text-brand" />
                    Pending Bank Transfer Proofs
                  </span>
                  <span className="flex items-center gap-1.5 font-semibold text-brand">
                    {queues.pending_payment_proofs} <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </Link>

                <Link
                  to="/admin/moderation"
                  className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 hover:border-brand"
                >
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <PackageCheck className="h-4 w-4 text-brand" />
                    Products &amp; Vendor Onboarding
                  </span>
                  <span className="flex items-center gap-1.5 font-semibold text-brand">
                    {queues.pending_products} prod · {queues.pending_onboarding} apps{' '}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </Link>

                <Link
                  to="/admin/logistics"
                  className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 hover:border-brand"
                >
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <ShieldAlert className="h-4 w-4 text-brand" />
                    Rider Queries &amp; Disputes
                  </span>
                  <span className="flex items-center gap-1.5 font-semibold text-brand">
                    {queues.open_rider_queries} queries · {queues.open_disputes} disputes{' '}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </Link>

                <Link
                  to="/admin/logistics"
                  className="flex items-center justify-between rounded-xl border border-line bg-bg px-4 py-3 hover:border-brand"
                >
                  <span className="flex items-center gap-2 font-medium text-ink">
                    <Truck className="h-4 w-4 text-brand" />
                    Active Fleet &amp; Escrow Ledger
                  </span>
                  <span className="flex items-center gap-1.5 font-semibold text-brand">
                    {queues.active_riders} riders <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </Link>
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft lg:col-span-7">
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <h2 className="text-base font-semibold text-ink">Vendor Leaderboard</h2>
                  <div className="mt-3 space-y-2 text-xs">
                    {data.top_vendors.length === 0 ? (
                      <p className="text-ink-muted">No active vendors yet.</p>
                    ) : (
                      data.top_vendors.slice(0, 6).map((v) => (
                        <div
                          key={v.vendor_id}
                          className="flex items-center justify-between rounded-lg border border-line bg-bg px-3 py-2"
                        >
                          <div className="min-w-0">
                            <Link
                              to={`/store/${v.slug}`}
                              className="block truncate font-semibold text-ink hover:text-brand"
                            >
                              {v.business_name}
                            </Link>
                            <span className="text-[11px] text-ink-muted">
                              {v.order_count} orders &middot; {Number(v.overall_score).toFixed(1)}★
                            </span>
                          </div>
                          <span className="tabular-naira shrink-0 font-bold text-brand">
                            {formatNairaFromKobo(v.gmv_kobo)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <h2 className="text-base font-semibold text-ink">Catalog Health by Aisle</h2>
                  <div className="mt-3 space-y-2 text-xs">
                    {data.catalog_health.map((c) => (
                      <div
                        key={c.category_name}
                        className="flex items-center justify-between rounded-lg border border-line bg-bg px-3 py-2"
                      >
                        <span className="truncate font-medium text-ink">{c.category_name}</span>
                        <span className="tabular-naira font-bold text-brand">
                          {c.live_listings} live
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
