import React, { useState } from 'react';
import { CheckCircle2, Landmark, Settings, TrendingUp } from 'lucide-react';
import { useCredit } from '../../context/CreditContext.tsx';
import { CreditApplicationStatus } from '../../lib/credit.ts';
import { formatNairaFromKobo, parseNairaToKobo } from '../../lib/money.ts';

type CreditAdminTab = 'queue' | 'settings';

export const AdminCreditPage: React.FC = () => {
  const {
    creditSettings,
    applications,
    updateCreditSettings,
    advanceCreditApplication,
    markRepaymentPaid,
  } = useCredit();

  const [tab, setTab] = useState<CreditAdminTab>('queue');
  const [filter, setFilter] = useState<'all' | 'pending' | 'active' | 'closed'>('all');
  const [settingsDraft, setSettingsDraft] = useState(creditSettings);
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const [interestDrafts, setInterestDrafts] = useState<Record<string, string>>({});
  const [partnerRefDrafts, setPartnerRefDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [repayRefs, setRepayRefs] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);

  const totalDisbursedKobo = applications
    .filter((a) => ['disbursed', 'repaying', 'repaid'].includes(a.status))
    .reduce((sum, a) => sum + (a.approvedAmountKobo ?? a.requestedAmountKobo), 0);

  const outstandingKobo = applications.reduce(
    (sum, a) =>
      sum +
      a.repayments
        .filter((r) => r.status !== 'paid')
        .reduce((s, r) => s + r.amountDueKobo, 0),
    0
  );

  const pendingQueueCount = applications.filter((a) =>
    ['submitted', 'under_review', 'partner_submitted', 'approved'].includes(a.status)
  ).length;

  const filteredApps = applications.filter((a) => {
    if (filter === 'pending') {
      return ['submitted', 'under_review', 'partner_submitted', 'approved'].includes(a.status);
    }
    if (filter === 'active') return ['disbursed', 'repaying'].includes(a.status);
    if (filter === 'closed') return ['repaid', 'rejected', 'defaulted'].includes(a.status);
    return true;
  });

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updateCreditSettings(settingsDraft);
    setToast(
      `Saved BesideMall Credit policy (${settingsDraft.partnerLenderName}, ${settingsDraft.defaultMonthlyInterestPct}%/mo interest, ${settingsDraft.originationFeePct}% fee).`
    );
  };

  return (
    <div className="space-y-6">
      {/* Portfolio KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Partner Disbursed Volume</span>
            <TrendingUp className="h-4 w-4 text-brand" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink tabular-naira">
            {formatNairaFromKobo(totalDisbursedKobo)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">Restaurants, Traders &amp; Farmers</p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Outstanding Repayments</span>
            <Landmark className="h-4 w-4 text-brand" />
          </div>
          <p className="mt-2 text-2xl font-bold text-ink tabular-naira">
            {formatNairaFromKobo(outstandingKobo)}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Grace period: {creditSettings.graceDays} days
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <p className="text-xs font-medium text-ink-muted">Underwriting &amp; Partner Queue</p>
          <p className="mt-2 text-2xl font-bold text-ink">{pendingQueueCount} files</p>
          <p className="mt-1 text-xs text-ink-muted">
            Default rate: {creditSettings.defaultMonthlyInterestPct}%/mo +{' '}
            {creditSettings.originationFeePct}% fee
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface p-5 shadow-soft">
          <p className="text-xs font-medium text-ink-muted">Third-Party Lending Partner</p>
          <p className="mt-2 text-base font-bold text-ink">{creditSettings.partnerLenderName}</p>
          <p className="mt-1 text-xs text-ink-muted">
            Program status: {creditSettings.isEnabled ? 'Active' : 'Paused'}
          </p>
        </div>
      </div>

      {/* Tab Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface p-4 shadow-soft">
        <div className="inline-flex rounded-xl border border-line bg-bg p-1">
          <button
            type="button"
            onClick={() => setTab('queue')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'queue' ? 'bg-brand text-white' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Landmark className="h-3.5 w-3.5" />
            Credit Applications &amp; Repayments ({applications.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'settings' ? 'bg-brand text-white' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            Partner &amp; Rate Settings
          </button>
        </div>

        {tab === 'queue' && (
          <select
            aria-label="Filter credit applications"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            className="rounded-xl border border-line bg-bg px-3 py-2 text-xs font-semibold text-ink"
          >
            <option value="all">All Requests ({applications.length})</option>
            <option value="pending">Review &amp; Partner Queue ({pendingQueueCount})</option>
            <option value="active">Active &amp; Repaying</option>
            <option value="closed">Repaid / Rejected</option>
          </select>
        )}
      </div>

      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-xs font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toast}
        </div>
      )}

      {tab === 'queue' && (
        <div className="space-y-4">
          {filteredApps.map((app) => {
            const approvedNaira =
              amountDrafts[app.id] ??
              String(Math.round((app.approvedAmountKobo ?? app.requestedAmountKobo) / 100));
            const interestDraft =
              interestDrafts[app.id] ?? String(app.monthlyInterestPct);
            const partnerRefDraft =
              partnerRefDrafts[app.id] ?? (app.partnerReference || '');

            const triggerTransition = (nextStatus: CreditApplicationStatus) => {
              advanceCreditApplication(app.id, {
                status: nextStatus,
                approvedAmountKobo: parseNairaToKobo(approvedNaira),
                monthlyInterestPct: Number(interestDraft),
                partnerReference: partnerRefDraft,
                reviewNote: noteDrafts[app.id],
              });
              setToast(
                `${app.referenceCode} (${app.businessName}) moved to ${nextStatus.replace(
                  '_',
                  ' '
                )}.`
              );
            };

            return (
              <div
                key={app.id}
                className="rounded-2xl border border-line bg-surface p-5 shadow-soft"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-brand">{app.referenceCode}</span>
                      <h3 className="text-base font-bold text-ink">{app.businessName}</h3>
                      <span className="rounded-full bg-surface-alt px-2.5 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                        {app.businessType}
                      </span>
                      <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase text-brand">
                        {app.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {app.applicantName} · {app.email} · {app.phone} · {app.state} · CAC/NIN:{' '}
                      {app.cacOrNinRef} (BVN ****{app.bvnLast4})
                    </p>
                  </div>

                  <div className="text-right text-xs">
                    <p className="text-ink-muted">Preferred Payout Account</p>
                    <p className="font-semibold text-ink">
                      {app.bankName} · {app.accountNumber} ({app.accountName})
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 border-t border-line pt-4 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-ink-muted">Requested / Approved</p>
                    <p className="mt-0.5 font-semibold text-ink tabular-naira">
                      {formatNairaFromKobo(app.requestedAmountKobo)} →{' '}
                      {formatNairaFromKobo(app.approvedAmountKobo ?? app.requestedAmountKobo)}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Total Repayable ({app.tenureDays}d)</p>
                    <p className="mt-0.5 font-semibold text-ink tabular-naira">
                      {formatNairaFromKobo(app.totalRepayableKobo)} ({app.monthlyInterestPct}%/mo)
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Declared Monthly Revenue</p>
                    <p className="mt-0.5 font-semibold text-ink tabular-naira">
                      {formatNairaFromKobo(app.monthlyRevenueKobo)}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Guarantor</p>
                    <p className="mt-0.5 font-medium text-ink">
                      {app.guarantorName} ({app.guarantorPhone})
                    </p>
                  </div>
                </div>

                <p className="mt-2.5 text-xs text-ink-muted">
                  <strong className="text-ink">Purpose:</strong> {app.purpose}
                </p>

                {/* Underwriting & Partner Controls */}
                {!['repaid', 'rejected'].includes(app.status) && (
                  <div className="mt-4 space-y-3 border-t border-line pt-4">
                    <div className="grid gap-3 sm:grid-cols-4 text-xs">
                      <label className="block">
                        <span className="text-ink-muted">Approved Principal (₦)</span>
                        <input
                          type="number"
                          step={10000}
                          value={approvedNaira}
                          onChange={(e) =>
                            setAmountDrafts((p) => ({ ...p, [app.id]: e.target.value }))
                          }
                          className="tabular-naira mt-1 w-full rounded-xl border border-line bg-bg px-3 py-1.5 font-semibold text-ink"
                        />
                      </label>
                      <label className="block">
                        <span className="text-ink-muted">Monthly Interest (%)</span>
                        <input
                          type="number"
                          step="0.25"
                          min={0}
                          max={25}
                          value={interestDraft}
                          onChange={(e) =>
                            setInterestDrafts((p) => ({ ...p, [app.id]: e.target.value }))
                          }
                          className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-1.5 font-semibold text-ink"
                        />
                      </label>
                      <label className="block">
                        <span className="text-ink-muted">Partner Reference</span>
                        <input
                          type="text"
                          value={partnerRefDraft}
                          onChange={(e) =>
                            setPartnerRefDrafts((p) => ({ ...p, [app.id]: e.target.value }))
                          }
                          placeholder="e.g. PLP-NG-2026-..."
                          className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-1.5 text-ink"
                        />
                      </label>
                      <label className="block">
                        <span className="text-ink-muted">Underwriting Note</span>
                        <input
                          type="text"
                          value={noteDrafts[app.id] ?? app.reviewNote ?? ''}
                          onChange={(e) =>
                            setNoteDrafts((p) => ({ ...p, [app.id]: e.target.value }))
                          }
                          placeholder="Review note..."
                          className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-1.5 text-ink"
                        />
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {(app.status === 'submitted' || app.status === 'under_review') && (
                        <button
                          type="button"
                          onClick={() => triggerTransition('partner_submitted')}
                          className="rounded-xl border border-brand/30 bg-brand/5 px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand/10"
                        >
                          Send to Lending Partner
                        </button>
                      )}
                      {app.status !== 'repaying' && app.status !== 'disbursed' && (
                        <button
                          type="button"
                          onClick={() => triggerTransition('disbursed')}
                          className="rounded-xl bg-brand px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-hover"
                        >
                          Confirm Partner Disbursement to Bank
                        </button>
                      )}
                      {app.status !== 'repaying' && (
                        <button
                          type="button"
                          onClick={() => triggerTransition('rejected')}
                          className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/15"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Repayment Schedule */}
                {app.repayments.length > 0 && (
                  <div className="mt-4 rounded-xl border border-line bg-bg p-3.5 text-xs">
                    <p className="font-semibold text-ink">
                      Repayment Schedule ({app.repayments.filter((r) => r.status === 'paid').length}/
                      {app.repayments.length} paid)
                    </p>
                    <div className="mt-2.5 space-y-2">
                      {app.repayments.map((rep) => {
                        const key = `${app.id}-${rep.installmentNumber}`;
                        return (
                          <div
                            key={rep.installmentNumber}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2"
                          >
                            <span>
                              <strong>Installment #{rep.installmentNumber}</strong> · Due{' '}
                              {rep.dueDate} ·{' '}
                              <span className="tabular-naira font-semibold text-ink">
                                {formatNairaFromKobo(rep.amountDueKobo)}
                              </span>
                            </span>
                            {rep.status === 'paid' ? (
                              <span className="font-semibold text-success">
                                Paid ({rep.paymentReference}) on {rep.paidAt}
                              </span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={repayRefs[key] ?? ''}
                                  onChange={(e) =>
                                    setRepayRefs((p) => ({ ...p, [key]: e.target.value }))
                                  }
                                  placeholder="Transfer ref..."
                                  className="w-32 rounded-lg border border-line bg-bg px-2.5 py-1 text-xs text-ink"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    markRepaymentPaid(
                                      app.id,
                                      rep.installmentNumber,
                                      repayRefs[key] ?? ''
                                    );
                                    setToast(
                                      `Recorded installment #${rep.installmentNumber} payment for ${app.referenceCode}.`
                                    );
                                  }}
                                  className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-white hover:bg-brand-hover"
                                >
                                  Mark Paid
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-2xl border border-line bg-surface p-6 shadow-soft text-sm space-y-5"
        >
          <div>
            <h2 className="text-base font-bold text-ink">
              Third-Party Partner &amp; Credit Policy Settings
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              All rates, limits, fees, and third-party partner labels update live across /credit.
            </p>
          </div>

          <label className="flex items-center gap-2.5 font-medium text-ink">
            <input
              type="checkbox"
              checked={settingsDraft.isEnabled}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, isEnabled: e.target.checked })
              }
            />
            Enable BesideMall Credit applications for Restaurants, Traders &amp; Farmers
          </label>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            <label className="block">
              <span className="font-medium text-ink">Third-Party Lending Partner Name</span>
              <input
                type="text"
                value={settingsDraft.partnerLenderName}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, partnerLenderName: e.target.value })
                }
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Default Monthly Interest (%)</span>
              <input
                type="number"
                step="0.25"
                min={0}
                max={25}
                value={settingsDraft.defaultMonthlyInterestPct}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    defaultMonthlyInterestPct: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Origination / Processing Fee (%)</span>
              <input
                type="number"
                step="0.25"
                min={0}
                max={10}
                value={settingsDraft.originationFeePct}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    originationFeePct: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Min Facility Amount (₦)</span>
              <input
                type="number"
                step={10000}
                value={Math.round(settingsDraft.minLoanKobo / 100)}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    minLoanKobo: parseNairaToKobo(e.target.value),
                  })
                }
                className="tabular-naira mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Max Restaurant Facility (₦)</span>
              <input
                type="number"
                step={50000}
                value={Math.round(settingsDraft.maxRestaurantLoanKobo / 100)}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    maxRestaurantLoanKobo: parseNairaToKobo(e.target.value),
                  })
                }
                className="tabular-naira mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Max Trader Facility (₦)</span>
              <input
                type="number"
                step={50000}
                value={Math.round(settingsDraft.maxTraderLoanKobo / 100)}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    maxTraderLoanKobo: parseNairaToKobo(e.target.value),
                  })
                }
                className="tabular-naira mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Max Farmer Facility (₦)</span>
              <input
                type="number"
                step={50000}
                value={Math.round(settingsDraft.maxFarmerLoanKobo / 100)}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    maxFarmerLoanKobo: parseNairaToKobo(e.target.value),
                  })
                }
                className="tabular-naira mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Late Penalty (% / month)</span>
              <input
                type="number"
                step="0.5"
                min={0}
                max={20}
                value={settingsDraft.latePenaltyPct}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    latePenaltyPct: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>

            <label className="block">
              <span className="font-medium text-ink">Grace Period (Days)</span>
              <input
                type="number"
                min={0}
                max={30}
                value={settingsDraft.graceDays}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    graceDays: Number(e.target.value),
                  })
                }
                className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
              />
            </label>
          </div>

          <button
            type="submit"
            className="rounded-xl bg-brand px-5 py-2.5 text-xs font-semibold text-white hover:bg-brand-hover"
          >
            Save Credit Policy Settings
          </button>
        </form>
      )}
    </div>
  );
};
