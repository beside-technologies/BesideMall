import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  Download,
  ShieldAlert,
  Truck,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { formatNairaFromKobo, formatWeightFromGrams } from '../../lib/money.ts';
import { buildCsvDownload } from '../../lib/financialGuards.ts';
import {
  useAdjudicateRiderQuery,
  useAdminCreateAgent,
  useAdminLogisticsConsole,
  useAdminManageDeliveryAgent,
  useAdminManualAssignRider,
  useLedgerTrialBalance,
  useLogisticsRealtimeSync,
  useMarkPayoutPaid,
  useReleaseEscrowAndPayouts,
} from '../../hooks/useLogistics.ts';

type LogisticsTab = 'fleet' | 'dispatch' | 'queries' | 'payouts';

export const AdminLogisticsPage: React.FC = () => {
  useLogisticsRealtimeSync(true);

  const { data, isLoading, error } = useAdminLogisticsConsole();
  const { data: trialBalance } = useLedgerTrialBalance();

  const createAgent = useAdminCreateAgent();
  const manageAgent = useAdminManageDeliveryAgent();
  const manualAssign = useAdminManualAssignRider();
  const adjudicateQuery = useAdjudicateRiderQuery();
  const releaseEscrow = useReleaseEscrowAndPayouts();
  const markPayoutPaid = useMarkPayoutPaid();

  const [tab, setTab] = useState<LogisticsTab>('fleet');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Admin-only Invite Delivery Agent Form State
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [agentType, setAgentType] = useState<'in_house_rider' | 'freelance_rider' | 'courier_partner'>('in_house_rider');
  const [vehicleType, setVehicleType] = useState<'bike' | 'car' | 'van' | 'interstate_bus'>('bike');
  const [plateNumber, setPlateNumber] = useState('');
  const [guarantorName, setGuarantorName] = useState('');
  const [guarantorPhone, setGuarantorPhone] = useState('');

  // Manual assign & payout reference drafts
  const [assignDrafts, setAssignDrafts] = useState<Record<string, string>>({});
  const [payoutRefDrafts, setPayoutRefDrafts] = useState<Record<string, string>>({});

  const agents = data?.agents ?? [];
  const activeAgents = agents.filter((a) => a.status === 'active');
  const assignments = data?.assignments ?? [];
  const queries = data?.queries ?? [];
  const disputes = data?.disputes ?? [];
  const vendorPayouts = data?.vendor_payouts ?? [];
  const riderPayouts = data?.rider_payouts ?? [];

  const handleInviteAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    setToast(null);
    try {
      const res = await createAgent.mutateAsync({
        email,
        fullName,
        phone,
        agentType,
        vehicleType,
        plateNumber,
        assignedZoneCodes: ['ZONE_1_METRO'],
        guarantorName,
        guarantorPhone,
      });
      setToast({
        type: 'ok',
        text: res.invited
          ? `Delivery Agent ${fullName} invited via email and created in Pending Review.`
          : `Delivery Agent profile linked for ${fullName} (Pending Review).`,
      });
      setEmail('');
      setFullName('');
      setPhone('');
      setPlateNumber('');
      setGuarantorName('');
      setGuarantorPhone('');
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to invite delivery agent.',
      });
    }
  };

  const handleExportPayoutsCsv = () => {
    buildCsvDownload(
      `besidemall-payouts-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Type', 'Payee', 'Gross (Naira)', 'Deductions/Commission (Naira)', 'Net (Naira)', 'Status', 'Reference'],
      [
        ...vendorPayouts.map((vp) => [
          'Vendor',
          vp.vendor_name,
          (vp.gross_kobo / 100).toFixed(2),
          (vp.commission_kobo / 100).toFixed(2),
          (vp.net_kobo / 100).toFixed(2),
          vp.status,
          vp.payout_reference ?? '',
        ]),
        ...riderPayouts.map((rp) => [
          'Rider',
          rp.agent_name,
          (rp.gross_kobo / 100).toFixed(2),
          (rp.fines_deducted_kobo / 100).toFixed(2),
          (rp.net_kobo / 100).toFixed(2),
          rp.status,
          rp.payout_reference ?? '',
        ]),
      ]
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand">
          Ops, Fleet &amp; Double-Entry Settlement
        </p>
        <h2 className="mt-1 text-2xl font-bold text-ink">
          Delivery Agents, Live Dispatch, Queries &amp; Payout Ledger
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Invite and activate delivery agents exclusively through admin controls, dispatch orders,
          release escrow, settle payouts, and audit the double-entry trial balance.
        </p>
      </div>

      {toast && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'ok'
              ? 'border-emerald/30 bg-emerald-soft text-emerald'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          {error.message}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        {[
          { id: 'fleet', label: `Fleet & Invite Agent (${agents.length})`, icon: UserPlus },
          { id: 'dispatch', label: `Active Dispatch (${assignments.length})`, icon: Truck },
          { id: 'queries', label: `Queries & Disputes (${queries.length + disputes.length})`, icon: ShieldAlert },
          { id: 'payouts', label: `Escrow, Payouts & Ledger`, icon: BookOpenCheck },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as LogisticsTab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === item.id
                  ? 'bg-brand text-brand-ink'
                  : 'bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-line bg-surface" />
      ) : null}

      {/* TAB 1: FLEET & ADMIN-ONLY AGENT CREATION */}
      {tab === 'fleet' && !isLoading && (
        <div className="grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleInviteAgent}
            className="space-y-3 rounded-xl border border-line bg-surface p-5 text-xs lg:col-span-5"
          >
            <h3 className="text-base font-bold text-ink">Invite Delivery Agent (Admin-Only)</h3>
            <p className="text-ink-muted">
              No public rider signup exists. Inviting creates a <code>pending_review</code> agent
              via the <code>admin-create-agent</code> Edge Function (requires Owner/Ops MFA).
            </p>

            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Agent email address"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Phone number"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <select
                value={agentType}
                onChange={(e) => setAgentType(e.target.value as typeof agentType)}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              >
                <option value="in_house_rider">In-house rider</option>
                <option value="freelance_rider">Freelance rider</option>
                <option value="courier_partner">Courier partner</option>
              </select>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as typeof vehicleType)}
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              >
                <option value="bike">Dispatch Bike (&le; 25 kg)</option>
                <option value="car">Car</option>
                <option value="van">Delivery Van</option>
                <option value="interstate_bus">Interstate Bus</option>
              </select>
            </div>

            <input
              type="text"
              value={plateNumber}
              onChange={(e) => setPlateNumber(e.target.value)}
              placeholder="Vehicle plate number (e.g. KJA-404-BM)"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
            />

            <div className="grid gap-2 sm:grid-cols-2">
              <input
                type="text"
                value={guarantorName}
                onChange={(e) => setGuarantorName(e.target.value)}
                placeholder="Guarantor name"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
              <input
                type="tel"
                value={guarantorPhone}
                onChange={(e) => setGuarantorPhone(e.target.value)}
                placeholder="Guarantor phone"
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />
            </div>

            <button
              type="submit"
              disabled={createAgent.isPending}
              className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
            >
              {createAgent.isPending ? 'Creating Invite...' : 'Invite Delivery Agent'}
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            <h3 className="text-base font-bold text-ink">Delivery Agents ({agents.length})</h3>
            {agents.length === 0 ? (
              <div className="rounded-xl border border-line bg-surface p-6 text-xs text-ink-muted">
                No delivery agents added yet. Use the form to invite your first rider.
              </div>
            ) : (
              agents.map((ag) => (
                <div
                  key={ag.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 text-xs sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-ink">{ag.full_name}</span>
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase ${
                          ag.status === 'active'
                            ? 'bg-emerald-soft text-emerald'
                            : ag.status === 'pending_review'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {ag.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="mt-0.5 text-ink-muted">
                      {ag.vehicle_type.toUpperCase()} ({ag.plate_number || 'No plate'}) &middot;{' '}
                      {ag.phone} &middot; Score {Number(ag.overall_score).toFixed(2)} &middot;
                      Strikes: {ag.active_strikes}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {ag.status !== 'active' && (
                      <button
                        type="button"
                        disabled={manageAgent.isPending}
                        onClick={async () => {
                          try {
                            await manageAgent.mutateAsync({
                              agentId: ag.id,
                              status: 'active',
                              note: 'Approved by Ops',
                            });
                            setToast({ type: 'ok', text: `${ag.full_name} is now ACTIVE.` });
                          } catch (err) {
                            setToast({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Update failed.',
                            });
                          }
                        }}
                        className="rounded-lg bg-emerald px-3 py-1.5 font-semibold text-white hover:opacity-90"
                      >
                        Activate
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={manageAgent.isPending}
                      onClick={async () => {
                        try {
                          await manageAgent.mutateAsync({
                            agentId: ag.id,
                            isGiftEligible: !ag.is_gift_eligible,
                          });
                          setToast({
                            type: 'ok',
                            text: `${ag.full_name} Gift-Eligible set to ${!ag.is_gift_eligible}.`,
                          });
                        } catch (err) {
                          setToast({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Update failed.',
                          });
                        }
                      }}
                      className="rounded-lg border border-line bg-bg px-2.5 py-1.5 font-semibold text-ink hover:border-brand"
                    >
                      {ag.is_gift_eligible ? 'Gift: ON' : 'Gift: OFF'}
                    </button>
                    {ag.status !== 'suspended' && (
                      <button
                        type="button"
                        disabled={manageAgent.isPending}
                        onClick={async () => {
                          try {
                            await manageAgent.mutateAsync({
                              agentId: ag.id,
                              status: 'suspended',
                              note: 'Suspended by Ops',
                            });
                            setToast({ type: 'ok', text: `${ag.full_name} suspended.` });
                          } catch (err) {
                            setToast({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Update failed.',
                            });
                          }
                        }}
                        className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-semibold text-red-700"
                      >
                        Suspend
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ACTIVE DISPATCH & MANUAL OVERRIDE */}
      {tab === 'dispatch' && !isLoading && (
        <div className="space-y-3">
          {assignments.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-xs text-ink-muted">
              No dispatch assignments yet. When a vendor marks a paid order ready, it appears here.
            </div>
          ) : (
            assignments.map((a) => (
              <div
                key={a.assignment_id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 text-xs sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-ink">{a.order_number}</span>
                    <span className="rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-brand">
                      {a.assignment_status}
                    </span>
                    <span className="text-ink-muted">{a.dispatch_mode}</span>
                  </div>
                  <p className="mt-1 text-ink-muted">
                    {a.vendor_name} &rarr; {a.delivery_city}, {a.delivery_state} &middot;{' '}
                    {formatWeightFromGrams(a.total_weight_grams)} &middot; Trip pay:{' '}
                    <strong>{formatNairaFromKobo(a.trip_pay_kobo)}</strong>
                  </p>
                  <p className="mt-0.5 text-ink">
                    Assigned Rider: <strong>{a.agent_name || 'Unassigned (Waiting)'}</strong>
                  </p>
                </div>

                {!['in_transit', 'delivered'].includes(a.assignment_status) && activeAgents.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={assignDrafts[a.order_id] ?? activeAgents[0].id}
                      onChange={(e) =>
                        setAssignDrafts((prev) => ({ ...prev, [a.order_id]: e.target.value }))
                      }
                      className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
                    >
                      {activeAgents.map((ag) => (
                        <option key={ag.id} value={ag.id}>
                          {ag.full_name} ({ag.vehicle_type})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={manualAssign.isPending}
                      onClick={async () => {
                        try {
                          await manualAssign.mutateAsync({
                            orderId: a.order_id,
                            agentId: assignDrafts[a.order_id] ?? activeAgents[0].id,
                          });
                          setToast({ type: 'ok', text: `Manually assigned rider to ${a.order_number}.` });
                        } catch (err) {
                          setToast({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Manual assign failed.',
                          });
                        }
                      }}
                      className="rounded-lg bg-brand px-3 py-1.5 font-semibold text-brand-ink hover:bg-brand-hover"
                    >
                      Assign Rider
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: QUERIES & DISPUTES */}
      {tab === 'queries' && !isLoading && (
        <div className="space-y-4 text-xs">
          <h3 className="text-base font-bold text-ink">Rider Queries ({queries.length})</h3>
          {queries.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-6 text-ink-muted">
              No formal rider queries on record.
            </div>
          ) : (
            queries.map((q) => (
              <div key={q.id} className="rounded-xl border border-line bg-surface p-4">
                <div className="flex items-center justify-between">
                  <strong className="text-ink">
                    {q.agent_name} &mdash; {q.category.replace(/_/g, ' ')}
                  </strong>
                  <span className="rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase">
                    {q.status}
                  </span>
                </div>
                <p className="mt-1 text-ink-muted">{q.summary}</p>
                {q.status !== 'resolved' ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[
                      { verdict: 'cleared' as const, label: 'Clear', fine: 0 },
                      { verdict: 'warning_strike' as const, label: 'Warning (+1 Strike)', fine: 0 },
                      { verdict: 'fine_deducted' as const, label: 'Fine ₦1,500', fine: 150_000 },
                      { verdict: 'suspended' as const, label: 'Suspend', fine: 0 },
                    ].map((opt) => (
                      <button
                        key={opt.verdict}
                        type="button"
                        disabled={adjudicateQuery.isPending}
                        onClick={async () => {
                          try {
                            await adjudicateQuery.mutateAsync({
                              queryId: q.id,
                              verdict: opt.verdict,
                              fineKobo: opt.fine,
                            });
                            setToast({ type: 'ok', text: `Query adjudicated: ${opt.label}` });
                          } catch (err) {
                            setToast({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Adjudication failed.',
                            });
                          }
                        }}
                        className="rounded-lg border border-line bg-bg px-3 py-1.5 font-semibold text-ink hover:border-brand"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 font-semibold text-brand">
                    Verdict: {q.verdict} {q.fine_kobo > 0 ? `(${formatNairaFromKobo(q.fine_kobo)})` : ''}
                  </p>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 4: ESCROW RELEASE, PAYOUTS & DOUBLE-ENTRY TRIAL BALANCE */}
      {tab === 'payouts' && !isLoading && (
        <div className="space-y-6 text-xs">
          {/* Trial Balance Card */}
          <div className="rounded-xl border border-line bg-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-ink">Double-Entry Ledger Trial Balance</h3>
                <p className="mt-0.5 text-ink-muted">
                  Every escrow funding, release, commission, fine, and payout posts strictly
                  balanced integer-kobo debit/credit journal entries.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-3 py-1 font-bold ${
                    (trialBalance?.imbalance_kobo ?? 0) === 0
                      ? 'bg-emerald-soft text-emerald'
                      : 'bg-red-100 text-red-800'
                  }`}
                >
                  Imbalance: {formatNairaFromKobo(trialBalance?.imbalance_kobo ?? 0)}
                </span>
                <button
                  type="button"
                  disabled={releaseEscrow.isPending}
                  onClick={async () => {
                    try {
                      const res = await releaseEscrow.mutateAsync({ forceImmediate: false });
                      setToast({
                        type: 'ok',
                        text: `Escrow release completed: ${res.orders_released} eligible delivered order(s) settled into payouts.`,
                      });
                    } catch (err) {
                      setToast({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Escrow release failed.',
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 font-semibold text-brand-ink hover:bg-brand-hover"
                >
                  <Wallet className="h-3.5 w-3.5" /> Run Escrow Release Job
                </button>
                <button
                  type="button"
                  onClick={handleExportPayoutsCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg px-3 py-2 font-semibold text-ink hover:border-brand"
                >
                  <Download className="h-3.5 w-3.5" /> Export Payouts CSV
                </button>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left">
                <thead className="border-b border-line text-ink-muted">
                  <tr>
                    <th className="py-2 pr-4">Account</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4 text-right">Debits</th>
                    <th className="py-2 text-right">Credits</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {(trialBalance?.accounts ?? []).map((acct) => (
                    <tr key={acct.code}>
                      <td className="py-2 pr-4 font-medium text-ink">
                        <span className="font-mono text-[11px] text-ink-muted">{acct.code}</span>{' '}
                        &mdash; {acct.name}
                      </td>
                      <td className="py-2 pr-4 capitalize text-ink-muted">{acct.account_type}</td>
                      <td className="tabular-naira py-2 pr-4 text-right font-semibold text-ink">
                        {formatNairaFromKobo(acct.debit_kobo)}
                      </td>
                      <td className="tabular-naira py-2 text-right font-semibold text-ink">
                        {formatNairaFromKobo(acct.credit_kobo)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-line font-bold text-ink">
                  <tr>
                    <td colSpan={2} className="py-2.5">
                      TOTAL
                    </td>
                    <td className="tabular-naira py-2.5 pr-4 text-right">
                      {formatNairaFromKobo(trialBalance?.total_debit_kobo ?? 0)}
                    </td>
                    <td className="tabular-naira py-2.5 text-right">
                      {formatNairaFromKobo(trialBalance?.total_credit_kobo ?? 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Vendor & Rider Payouts */}
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-line bg-surface p-5">
              <h3 className="text-base font-bold text-ink">
                Vendor Payouts ({vendorPayouts.length})
              </h3>
              <div className="mt-3 space-y-2.5">
                {vendorPayouts.length === 0 ? (
                  <p className="text-ink-muted">No vendor payouts generated yet.</p>
                ) : (
                  vendorPayouts.map((vp) => (
                    <div key={vp.id} className="space-y-2 rounded-lg border border-line bg-bg p-3">
                      <div className="flex items-center justify-between">
                        <strong className="text-ink">{vp.vendor_name}</strong>
                        <span className="tabular-naira font-bold text-brand">
                          Net {formatNairaFromKobo(vp.net_kobo)}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted">
                        Gross {formatNairaFromKobo(vp.gross_kobo)} &minus; Commission{' '}
                        {formatNairaFromKobo(vp.commission_kobo)} &middot; Status:{' '}
                        <strong className="uppercase">{vp.status}</strong>
                      </p>
                      {vp.status !== 'paid' && (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={payoutRefDrafts[vp.id] ?? ''}
                            onChange={(e) =>
                              setPayoutRefDrafts((prev) => ({ ...prev, [vp.id]: e.target.value }))
                            }
                            placeholder="Bank / Transfer reference"
                            className="flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                          />
                          <button
                            type="button"
                            disabled={markPayoutPaid.isPending}
                            onClick={async () => {
                              try {
                                await markPayoutPaid.mutateAsync({
                                  payoutType: 'vendor',
                                  payoutId: vp.id,
                                  payoutReference: payoutRefDrafts[vp.id] ?? '',
                                });
                                setToast({
                                  type: 'ok',
                                  text: `Vendor payout settled for ${vp.vendor_name}.`,
                                });
                              } catch (err) {
                                setToast({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Settlement failed.',
                                });
                              }
                            }}
                            className="rounded-md bg-emerald px-3 py-1.5 font-semibold text-white"
                          >
                            Mark Paid
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface p-5">
              <h3 className="text-base font-bold text-ink">
                Rider Payouts ({riderPayouts.length})
              </h3>
              <div className="mt-3 space-y-2.5">
                {riderPayouts.length === 0 ? (
                  <p className="text-ink-muted">No rider payouts generated yet.</p>
                ) : (
                  riderPayouts.map((rp) => (
                    <div key={rp.id} className="space-y-2 rounded-lg border border-line bg-bg p-3">
                      <div className="flex items-center justify-between">
                        <strong className="text-ink">{rp.agent_name}</strong>
                        <span className="tabular-naira font-bold text-brand">
                          Net {formatNairaFromKobo(rp.net_kobo)}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted">
                        Gross {formatNairaFromKobo(rp.gross_kobo)} &minus; Fines{' '}
                        {formatNairaFromKobo(rp.fines_deducted_kobo)} &middot; Status:{' '}
                        <strong className="uppercase">{rp.status}</strong>
                      </p>
                      {rp.status !== 'paid' && (
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={payoutRefDrafts[rp.id] ?? ''}
                            onChange={(e) =>
                              setPayoutRefDrafts((prev) => ({ ...prev, [rp.id]: e.target.value }))
                            }
                            placeholder="Bank / Transfer reference"
                            className="flex-1 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                          />
                          <button
                            type="button"
                            disabled={markPayoutPaid.isPending}
                            onClick={async () => {
                              try {
                                await markPayoutPaid.mutateAsync({
                                  payoutType: 'rider',
                                  payoutId: rp.id,
                                  payoutReference: payoutRefDrafts[rp.id] ?? '',
                                });
                                setToast({
                                  type: 'ok',
                                  text: `Rider payout settled for ${rp.agent_name}.`,
                                });
                              } catch (err) {
                                setToast({
                                  type: 'err',
                                  text: err instanceof Error ? err.message : 'Settlement failed.',
                                });
                              }
                            }}
                            className="rounded-md bg-emerald px-3 py-1.5 font-semibold text-white"
                          >
                            Mark Paid
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
