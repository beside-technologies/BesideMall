import React, { useState } from 'react';
import { CheckCircle2, Send } from 'lucide-react';
import { useOperations } from '../../context/OperationsContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import {
  formatNairaFromKobo,
  formatWeightFromGrams,
  selectRequiredVehicleType,
} from '../../lib/money.ts';

export const RiderPortalPage: React.FC = () => {
  const {
    opsOrders,
    handoffMessages,
    activeRider,
    riderQueries,
    acceptDispatchJob,
    confirmVendorPickup,
    completeOrderDelivery,
    sendHandoffMessage,
    submitRiderQueryResponse,
  } = useOperations();
  const { platformSettings } = useSettings();

  const [pickupCodes, setPickupCodes] = useState<Record<string, string>>({});
  const [conditions, setConditions] = useState<Record<string, 'intact' | 'minor_issue'>>({});
  const [deliveryPins, setDeliveryPins] = useState<Record<string, string>>({});
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});
  const [queryReplies, setQueryReplies] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const broadcastingJobs = opsOrders.filter((o) => o.status === 'ready_for_pickup');
  const myActiveJobs = opsOrders.filter(
    (o) =>
      o.assignedRiderId === activeRider.id &&
      (o.status === 'rider_assigned' || o.status === 'in_transit' || o.status === 'delivered')
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            Delivery Agent Portal
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink">
            {activeRider.fullName} ({activeRider.vehicleType.toUpperCase()} &mdash;{' '}
            {activeRider.plateNumber})
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Claim auto-dispatched pickups, enter Vendor 4-digit handover codes, and complete
            deliveries with recipient 4-digit PINs.
          </p>
        </div>

        {/* 5-Factor Rider Scorecard */}
        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-6">
            <span className="font-semibold text-ink">5-Factor Rider Scorecard</span>
            <span className="tabular-naira font-bold text-brand">
              {activeRider.overallScore.toFixed(2)} / 5.0
            </span>
          </div>
          <p className="mt-1 text-ink-muted">
            Strikes: {activeRider.activeStrikes}/{platformSettings.riderStrikeLimit} | Gift
            Eligible: {activeRider.isGiftEligible ? 'Yes' : 'No'} | Status: {activeRider.status}
          </p>
        </div>
      </div>

      {feedback && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-emerald/30 bg-emerald-soft px-4 py-3 text-xs font-medium text-emerald">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Auto-Dispatch Broadcast & Active Runs */}
        <div className="space-y-6 lg:col-span-8">
          {/* Broadcasting Jobs */}
          <div className="rounded-xl border border-line bg-surface p-5 text-xs">
            <h2 className="text-base font-bold text-ink">
              Automatic Dispatch Queue ({broadcastingJobs.length} available)
            </h2>
            <p className="mt-1 text-ink-muted">
              Jobs match your vehicle weight capacity (bike cap: {platformSettings.maxBikeWeightKg}{' '}
              kg) and Gift-Ready rating.
            </p>

            <div className="mt-4 space-y-3">
              {broadcastingJobs.length === 0 ? (
                <p className="rounded-lg bg-bg p-4 text-ink-muted">
                  No open pickups right now. Mark an order ready in the Vendor Portal to trigger an
                  instant Auto-Dispatch ping.
                </p>
              ) : (
                broadcastingJobs.map((job) => {
                  const reqVehicle = selectRequiredVehicleType(
                    job.orderedWeightGrams,
                    platformSettings.maxBikeWeightKg
                  );
                  return (
                    <div
                      key={job.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-bg p-4 sm:flex-row sm:items-center"
                    >
                      <div>
                        <p className="text-sm font-bold text-ink">
                          {job.orderNumber} &mdash; {job.title}
                        </p>
                        <p className="mt-0.5 text-ink-muted">
                          Pickup: {job.vendorName} ({job.pickupAddress})
                        </p>
                        <p className="mt-0.5 text-ink-muted">
                          Drop: {job.destinationSummary} | Weight:{' '}
                          <strong className="text-ink">
                            {formatWeightFromGrams(job.orderedWeightGrams)}
                          </strong>{' '}
                          ({reqVehicle === 'bike' ? 'Bike ok' : 'Car/Van required'})
                        </p>
                        {job.isGiftDrop && (
                          <p className="mt-1 font-semibold text-accent">
                            GIFT DROP — DO NOT MENTION PRICE TO RECIPIENT
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const res = acceptDispatchJob(job.id);
                          setFeedback(
                            res.ok
                              ? `Claimed ${job.orderNumber}. Live Vendor chat is now open.`
                              : res.error ?? 'Could not accept job.'
                          );
                        }}
                        className="shrink-0 rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink hover:bg-brand-hover"
                      >
                        Accept Pickup
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Assigned Deliveries */}
          {myActiveJobs.map((job) => {
            const jobChats = handoffMessages.filter((m) => m.orderId === job.id);
            return (
              <div key={job.id} className="rounded-xl border border-line bg-surface p-5 text-xs">
                <div className="flex items-center justify-between border-b border-line pb-3">
                  <div>
                    <p className="text-sm font-bold text-ink">
                      Active Run: {job.orderNumber} &mdash; {job.title}
                    </p>
                    <p className="text-ink-muted">
                      {job.pickupAddress} &rarr; {job.destinationSummary}
                    </p>
                  </div>
                  <span className="rounded-md bg-surface-soft px-2.5 py-1 font-semibold uppercase text-brand">
                    {job.status.replace(/_/g, ' ')}
                  </span>
                </div>

                {job.isGiftDrop && (
                  <div className="mt-3 rounded-lg border border-accent/30 bg-tint px-3 py-2 font-semibold text-accent">
                    GIFT DROP GUARDRAIL: Keep all prices confidential. Handle hamper with care.
                  </div>
                )}

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {/* Handshake & POD */}
                  <div className="rounded-lg border border-line bg-bg p-3.5">
                    {job.status === 'rider_assigned' && (
                      <div className="space-y-2.5">
                        <p className="font-semibold text-ink">
                          Step 1: Enter Vendor 4-Digit Pickup Code
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          Demo code from Vendor screen: <strong>{job.pickupHandoverCode}</strong>
                        </p>
                        <input
                          type="text"
                          maxLength={4}
                          value={pickupCodes[job.id] ?? ''}
                          onChange={(e) =>
                            setPickupCodes((prev) => ({ ...prev, [job.id]: e.target.value }))
                          }
                          placeholder="4-digit pickup code"
                          className="tabular-naira w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                        />
                        <select
                          value={conditions[job.id] ?? 'intact'}
                          onChange={(e) =>
                            setConditions((prev) => ({
                              ...prev,
                              [job.id]: e.target.value as 'intact' | 'minor_issue',
                            }))
                          }
                          className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                        >
                          <option value="intact">Packaging intact &amp; sealed</option>
                          <option value="minor_issue">Minor outer wear noted</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => {
                            const res = confirmVendorPickup(
                              job.id,
                              pickupCodes[job.id] ?? '',
                              conditions[job.id] ?? 'intact'
                            );
                            setFeedback(
                              res.ok
                                ? `Pickup confirmed for ${job.orderNumber}. Transit clock started.`
                                : res.error ?? 'Invalid code.'
                            );
                          }}
                          className="w-full rounded-brand bg-brand px-4 py-2 font-semibold text-brand-ink hover:bg-brand-hover"
                        >
                          Confirm Pickup &amp; Start Transit
                        </button>
                      </div>
                    )}

                    {job.status === 'in_transit' && (
                      <div className="space-y-2.5">
                        <p className="font-semibold text-ink">
                          Step 2: Complete Delivery (Recipient 4-Digit PIN)
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          Demo recipient PIN: <strong>{job.deliveryPin}</strong>
                        </p>
                        <input
                          type="text"
                          maxLength={4}
                          value={deliveryPins[job.id] ?? ''}
                          onChange={(e) =>
                            setDeliveryPins((prev) => ({ ...prev, [job.id]: e.target.value }))
                          }
                          placeholder="Recipient 4-digit PIN"
                          className="tabular-naira w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const res = completeOrderDelivery(
                              job.id,
                              deliveryPins[job.id] ?? '',
                              'pod-photo.jpg'
                            );
                            setFeedback(
                              res.ok
                                ? `Delivered ${job.orderNumber}. Escrow inspection window started.`
                                : res.error ?? 'Invalid PIN.'
                            );
                          }}
                          className="w-full rounded-brand bg-emerald px-4 py-2 font-semibold text-white hover:opacity-90"
                        >
                          Confirm POD &amp; Complete Drop
                        </button>
                      </div>
                    )}

                    {job.status === 'delivered' && (
                      <div className="text-emerald">
                        <p className="font-semibold">Delivery Completed (POD Verified)</p>
                        <p className="mt-1 text-ink-muted">
                          Payout: {formatNairaFromKobo(job.shippingFeeKobo)}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Live Scoped Chat */}
                  <div className="flex flex-col rounded-lg border border-line bg-bg p-3.5">
                    <p className="font-semibold text-ink">
                      Live Handoff Chat (Rider &harr; Vendor)
                    </p>
                    <div className="mt-2 max-h-36 flex-1 space-y-2 overflow-y-auto">
                      {jobChats.map((m) => (
                        <div key={m.id} className="rounded-lg bg-surface p-2">
                          <span className="font-semibold text-brand">
                            {m.senderName} ({m.senderRole})
                          </span>{' '}
                          <span className="text-[10px] text-ink-muted">{m.createdAt}</span>
                          <p className="mt-0.5 text-ink">{m.body}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex gap-1.5">
                      <input
                        type="text"
                        value={chatDrafts[job.id] ?? ''}
                        onChange={(e) =>
                          setChatDrafts((prev) => ({ ...prev, [job.id]: e.target.value }))
                        }
                        placeholder="Message vendor..."
                        className="flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        aria-label="Send rider message"
                        onClick={() => {
                          sendHandoffMessage(
                            job.id,
                            'rider',
                            activeRider.fullName,
                            chatDrafts[job.id] ?? ''
                          );
                          setChatDrafts((prev) => ({ ...prev, [job.id]: '' }));
                        }}
                        className="rounded-lg bg-brand px-3 text-brand-ink hover:bg-brand-hover"
                      >
                        <Send className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right: Formal Queries Inbox */}
        <div className="lg:col-span-4">
          <div className="rounded-xl border border-line bg-surface p-5 text-xs">
            <h2 className="text-base font-bold text-ink">Formal Rider Queries</h2>
            <p className="mt-1 text-ink-muted">
              Respond within {platformSettings.riderQueryResponseHours} hours with evidence before
              Ops issues a strike or deduction.
            </p>

            <div className="mt-4 space-y-3">
              {riderQueries.map((q) => (
                <div key={q.id} className="rounded-lg border border-line bg-bg p-3.5">
                  <div className="flex items-center justify-between">
                    <strong className="text-ink">{q.orderNumber}</strong>
                    <span className="rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                      {q.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-1 font-medium text-accent">{q.category.replace(/_/g, ' ')}</p>
                  <p className="mt-1 text-ink-muted">{q.summary}</p>

                  {q.status === 'issued' && (
                    <div className="mt-2.5 space-y-2">
                      <textarea
                        rows={2}
                        value={queryReplies[q.id] ?? ''}
                        onChange={(e) =>
                          setQueryReplies((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder="Explain what happened..."
                        className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-ink"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          submitRiderQueryResponse(q.id, queryReplies[q.id] ?? '');
                          setFeedback(`Response submitted for query on ${q.orderNumber}.`);
                        }}
                        className="w-full rounded-lg bg-brand px-3 py-2 font-semibold text-brand-ink hover:bg-brand-hover"
                      >
                        Submit Query Response
                      </button>
                    </div>
                  )}

                  {q.agentResponse && (
                    <p className="mt-2 rounded bg-surface p-2 text-ink">
                      Your reply: {q.agentResponse}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
