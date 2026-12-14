import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  useOperations,
  type ReturnShippingPayer,
  type RiderQueryCategory,
  type RiderQueryItem,
} from '../../context/OperationsContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { formatNairaFromKobo } from '../../lib/money.ts';

export const AdminLogisticsPage: React.FC = () => {
  const {
    opsOrders,
    riders,
    riderQueries,
    disputes,
    issueRiderQuery,
    adjudicateRiderQuery,
    resolveDispute,
  } = useOperations();
  const { platformSettings } = useSettings();

  const [queryAgentId, setQueryAgentId] = useState(riders[0].id);
  const [queryOrderNum, setQueryOrderNum] = useState('BM-884195');
  const [queryCat, setQueryCat] = useState<RiderQueryCategory>('late_delivery');
  const [querySummary, setQuerySummary] = useState('');

  const [disputePayers, setDisputePayers] = useState<Record<string, ReturnShippingPayer>>({});
  const [toast, setToast] = useState<string | null>(null);

  const avgVendorPrep = Math.round(
    opsOrders.reduce((s, o) => s + o.vendorPrepMins, 0) / Math.max(1, opsOrders.length)
  );
  const avgRiderTransit = Math.round(
    opsOrders.reduce((s, o) => s + o.riderTransitMins, 0) / Math.max(1, opsOrders.length)
  );

  const handleIssueQuery = (e: React.FormEvent) => {
    e.preventDefault();
    if (!querySummary.trim()) return;
    issueRiderQuery({
      agentId: queryAgentId,
      orderNumber: queryOrderNum.trim() || 'BM-884195',
      category: queryCat,
      summary: querySummary.trim(),
    });
    setQuerySummary('');
    setToast('Formal Query issued to Delivery Agent (24h response clock started).');
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <p className="text-xs font-semibold uppercase tracking-wider text-brand">
        Ops &amp; Logistics Analytics
      </p>
      <h1 className="mt-1 text-2xl font-bold text-ink">
        Dispatch Leaderboard, Delay Split, Rider Queries &amp; Disputes
      </h1>
      <p className="mt-1 text-sm text-ink-muted">
        Separate Vendor Prep Time from Rider Transit Time, adjudicate formal Rider Queries with
        automated strike limits, and set Return Shipping Payer per transaction.
      </p>

      {toast && (
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald/30 bg-emerald-soft px-4 py-3 text-xs font-medium text-emerald">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Delay Attribution & Smart Dispatch KPIs */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-4 text-xs">
          <p className="text-ink-muted">Avg Vendor Prep Time</p>
          <p className="tabular-naira mt-1 text-2xl font-bold text-ink">{avgVendorPrep} mins</p>
          <p className="mt-0.5 text-ink-muted">Payment verified &rarr; Rider pickup code</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 text-xs">
          <p className="text-ink-muted">Avg Rider Transit Time</p>
          <p className="tabular-naira mt-1 text-2xl font-bold text-ink">{avgRiderTransit} mins</p>
          <p className="mt-0.5 text-ink-muted">Pickup code &rarr; Recipient 4-digit PIN</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4 text-xs">
          <p className="text-ink-muted">Auto-Pause Strike Rule</p>
          <p className="tabular-naira mt-1 text-2xl font-bold text-brand">
            {platformSettings.riderStrikeLimit} strikes / {platformSettings.riderStrikeWindowDays}d
          </p>
          <p className="mt-0.5 text-ink-muted">Configured dynamically in Owner Settings</p>
        </div>
      </div>

      {/* Rider Smart Dispatch Leaderboard */}
      <div className="mt-6 rounded-xl border border-line bg-surface p-5 text-xs">
        <h2 className="text-base font-bold text-ink">Smart Dispatch Rider Leaderboard</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-line text-ink-muted">
              <tr>
                <th className="py-2 pr-4 font-semibold">Agent</th>
                <th className="py-2 pr-4 font-semibold">Fleet</th>
                <th className="py-2 pr-4 font-semibold">5-Factor Score</th>
                <th className="py-2 pr-4 font-semibold">Gift Eligible</th>
                <th className="py-2 pr-4 font-semibold">Strikes</th>
                <th className="py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {riders.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-4 font-semibold text-ink">{r.fullName}</td>
                  <td className="py-2.5 pr-4 uppercase text-ink-muted">
                    {r.vehicleType} ({r.plateNumber})
                  </td>
                  <td className="tabular-naira py-2.5 pr-4 font-bold text-brand">
                    {r.overallScore.toFixed(2)} / 5.0
                  </td>
                  <td className="py-2.5 pr-4">{r.isGiftEligible ? 'Yes' : 'No'}</td>
                  <td className="tabular-naira py-2.5 pr-4">
                    {r.activeStrikes} / {platformSettings.riderStrikeLimit}
                  </td>
                  <td className="py-2.5 uppercase font-semibold text-ink">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Formal Rider Queries + Adjudication */}
      <div className="mt-6 grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleIssueQuery}
          className="rounded-xl border border-line bg-surface p-5 text-xs lg:col-span-4"
        >
          <h2 className="text-base font-bold text-ink">Issue Formal Rider Query</h2>
          <div className="mt-4 space-y-3">
            <select
              value={queryAgentId}
              onChange={(e) => setQueryAgentId(e.target.value)}
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
            >
              {riders.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.fullName} ({r.plateNumber})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={queryOrderNum}
              onChange={(e) => setQueryOrderNum(e.target.value)}
              placeholder="Order number (e.g. BM-884195)"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
            />
            <select
              value={queryCat}
              onChange={(e) => setQueryCat(e.target.value as RiderQueryCategory)}
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
            >
              <option value="late_delivery">Late delivery</option>
              <option value="damaged_in_transit">Damaged in transit</option>
              <option value="gift_privacy_breach">Gift price privacy breach</option>
              <option value="missing_pod">Missing POD / PIN</option>
              <option value="unauthorized_fee_demand">Unauthorized fee demand</option>
              <option value="pickup_no_show">Pickup no-show</option>
            </select>
            <textarea
              rows={2}
              required
              value={querySummary}
              onChange={(e) => setQuerySummary(e.target.value)}
              placeholder="Describe the SLA or handling breach..."
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
            />
            <button
              type="submit"
              className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink hover:bg-brand-hover"
            >
              Issue Query (24h Window)
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-line bg-surface p-5 text-xs lg:col-span-8">
          <h2 className="text-base font-bold text-ink">Active &amp; Adjudicated Queries</h2>
          <div className="mt-4 space-y-3">
            {riderQueries.map((q) => (
              <div key={q.id} className="rounded-xl border border-line bg-bg p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-ink">
                    {q.agentName} &mdash; {q.orderNumber} ({q.category.replace(/_/g, ' ')})
                  </strong>
                  <span className="rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                    {q.status}
                  </span>
                </div>
                <p className="mt-1 text-ink-muted">{q.summary}</p>
                {q.agentResponse && (
                  <p className="mt-1.5 rounded bg-surface p-2 text-ink">
                    Rider explanation: {q.agentResponse}
                  </p>
                )}

                {q.status !== 'resolved' ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {(
                      [
                        { verdict: 'cleared', label: 'Clear (No Fault)', fine: 0 },
                        { verdict: 'warning_strike', label: 'Warning (+1 Strike)', fine: 0 },
                        { verdict: 'fine_deducted', label: 'Fine ₦1,500 (+1 Strike)', fine: 150_000 },
                        { verdict: 'suspended', label: 'Suspend Rider', fine: 0 },
                      ] as {
                        verdict: NonNullable<RiderQueryItem['verdict']>;
                        label: string;
                        fine: number;
                      }[]
                    ).map((opt) => (
                      <button
                        key={opt.verdict}
                        type="button"
                        onClick={() => {
                          adjudicateRiderQuery(q.id, opt.verdict, opt.fine);
                          setToast(`Query verdict recorded: ${opt.label}`);
                        }}
                        className="rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-brand"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 font-semibold text-brand">
                    Verdict: {q.verdict} {q.fineKobo > 0 && `(${formatNairaFromKobo(q.fineKobo)})`}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Per-Transaction Return Shipping Attribution & Disputes */}
      <div className="mt-6 rounded-xl border border-line bg-surface p-5 text-xs">
        <h2 className="text-base font-bold text-ink">
          Disputes &amp; Per-Transaction Return Shipping Attribution
        </h2>
        <p className="mt-1 text-ink-muted">
          Choose explicitly who pays return shipping for each individual dispute (Vendor, Client,
          Rider, Split, or Platform).
        </p>

        <div className="mt-4 space-y-3">
          {disputes.map((d) => {
            const chosenPayer = disputePayers[d.id] ?? d.returnShippingPayer;
            return (
              <div
                key={d.id}
                className="flex flex-col justify-between gap-4 rounded-xl border border-line bg-bg p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <p className="text-sm font-bold text-ink">
                    {d.orderNumber} &mdash; {d.buyerName}
                  </p>
                  <p className="mt-0.5 text-ink-muted">{d.reason}</p>
                  <p className="mt-1 text-ink">
                    Return Shipping: <strong>{formatNairaFromKobo(d.returnShippingKobo)}</strong> |
                    Dispute Value: <strong>{formatNairaFromKobo(d.refundKobo)}</strong>
                  </p>
                </div>

                {d.status === 'open' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Return shipping payer for ${d.orderNumber}`}
                      value={chosenPayer}
                      onChange={(e) =>
                        setDisputePayers((prev) => ({
                          ...prev,
                          [d.id]: e.target.value as ReturnShippingPayer,
                        }))
                      }
                      className="rounded-lg border border-line bg-surface px-3 py-2 font-medium text-ink"
                    >
                      <option value="vendor">Vendor pays return shipping</option>
                      <option value="customer">Client (Customer) pays return shipping</option>
                      <option value="rider">Rider pays return shipping</option>
                      <option value="split">Split 50/50</option>
                      <option value="platform">Platform absorbs</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        resolveDispute(
                          d.id,
                          chosenPayer,
                          chosenPayer,
                          d.refundKobo,
                          `Resolved: ${chosenPayer} pays return shipping`
                        );
                        setToast(
                          `Dispute ${d.orderNumber} resolved — return shipping assigned to ${chosenPayer}.`
                        );
                      }}
                      className="rounded-lg bg-brand px-4 py-2 font-semibold text-brand-ink hover:bg-brand-hover"
                    >
                      Resolve Dispute
                    </button>
                  </div>
                ) : (
                  <span className="rounded-md bg-emerald-soft px-3 py-1.5 font-semibold text-emerald">
                    Resolved ({d.returnShippingPayer} pays return shipping)
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
