import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  MapPin,
  Navigation,
  Power,
  Radio,
  Send,
  Wallet,
} from 'lucide-react';
import { useSettings } from '../../context/SettingsContext.tsx';
import {
  formatNairaFromKobo,
  formatWeightFromGrams,
  selectRequiredVehicleType,
} from '../../lib/money.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import {
  useLogisticsRealtimeSync,
  useRiderCompleteDelivery,
  useRiderConfirmPickup,
  useRiderDashboard,
  useRiderPingLocation,
  useRiderRespondOffer,
  useRiderToggleAvailability,
  useSendHandoffMessage,
} from '../../hooks/useLogistics.ts';
import { resolveDateRange, useRiderAnalytics } from '../../hooks/useAnalytics.ts';

export const RiderPortalPage: React.FC = () => {
  useLogisticsRealtimeSync(true);
  const { platformSettings } = useSettings();
  const { data, isLoading, error } = useRiderDashboard();

  const toggleAvail = useRiderToggleAvailability();
  const respondOffer = useRiderRespondOffer();
  const confirmPickup = useRiderConfirmPickup();
  const completeDelivery = useRiderCompleteDelivery();
  const pingLocation = useRiderPingLocation();
  const sendMessage = useSendHandoffMessage();

  const [pickupCodes, setPickupCodes] = useState<Record<string, string>>({});
  const [conditions, setConditions] = useState<Record<string, 'intact' | 'minor_issue'>>({});
  const [deliveryPins, setDeliveryPins] = useState<Record<string, string>>({});
  const [podPaths, setPodPaths] = useState<Record<string, string>>({});
  const [podUploading, setPodUploading] = useState<Record<string, boolean>>({});
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});
  const [autoGpsAssignmentId, setAutoGpsAssignmentId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const { fromIso, toIso } = useMemo(() => resolveDateRange('30d'), []);
  const { data: riderStats } = useRiderAnalytics(fromIso, toIso, Boolean(data?.agent));

  // Foreground 10-second GPS Auto-Ping while Rider Portal tab stays open on an active run
  useEffect(() => {
    if (!autoGpsAssignmentId || !navigator.geolocation) return;

    const sendSinglePing = () => {
      if (document.visibilityState === 'hidden') return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void pingLocation.mutateAsync({
            assignmentId: autoGpsAssignmentId,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: pos.coords.accuracy,
          }).catch(() => {});
        },
        () => {},
        { enableHighAccuracy: true, timeout: 7000 }
      );
    };

    sendSinglePing();
    const timer = window.setInterval(sendSinglePing, 10_000);
    return () => window.clearInterval(timer);
  }, [autoGpsAssignmentId]);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="animate-pulse space-y-4">
          <div className="h-24 rounded-2xl border border-line bg-surface" />
          <div className="h-64 rounded-2xl border border-line bg-surface" />
        </div>
      </div>
    );
  }

  const agent = data?.agent ?? null;
  if (error || !agent) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <div className="rounded-2xl border border-line bg-surface p-8 text-center">
          <h1 className="text-xl font-bold text-ink">Delivery Agent Access Required</h1>
          <p className="mt-2 text-sm text-ink-muted">
            {error
              ? error.message
              : 'Delivery agents are invited exclusively by BesideMall Operations. Contact Operations if you have received an agent invite.'}
          </p>
        </div>
      </div>
    );
  }

  const offers = data?.offers ?? [];
  const activeJobs = data?.active_jobs ?? [];
  const queries = data?.queries ?? [];
  const payouts = data?.payouts ?? [];

  const handleToggleOnline = async () => {
    setToast(null);
    try {
      await toggleAvail.mutateAsync(!agent.is_available);
      setToast({
        type: 'ok',
        text: !agent.is_available
          ? 'You are now ONLINE and eligible for targeted dispatch offers.'
          : 'You are now OFFLINE. New offers paused.',
      });
    } catch (err) {
      setToast({ type: 'err', text: err instanceof Error ? err.message : 'Status update failed.' });
    }
  };

  const handlePodUpload = async (assignmentId: string, orderNumber: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPodUploading((prev) => ({ ...prev, [assignmentId]: true }));
    setToast(null);
    const res = await uploadBesideMallFile('dispatch-proofs', `pod-${orderNumber}`, file);
    if (res.ok && res.path) {
      setPodPaths((prev) => ({ ...prev, [assignmentId]: res.path }));
      setToast({ type: 'ok', text: `POD photo uploaded for ${orderNumber}.` });
    } else {
      setToast({ type: 'err', text: res.error || 'POD upload failed.' });
    }
    setPodUploading((prev) => ({ ...prev, [assignmentId]: false }));
    e.target.value = '';
  };

  const handleGpsPing = (assignmentId: string) => {
    setToast(null);
    if (!navigator.geolocation) {
      setToast({ type: 'err', text: 'GPS geolocation is not supported by this browser.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          await pingLocation.mutateAsync({
            assignmentId,
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyM: pos.coords.accuracy,
          });
          setToast({
            type: 'ok',
            text: `Live GPS position shared (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}).`,
          });
        } catch (err) {
          setToast({ type: 'err', text: err instanceof Error ? err.message : 'GPS ping failed.' });
        }
      },
      () => {
        setToast({ type: 'err', text: 'Location permission denied. Enable GPS to share live tracking.' });
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      {/* Header & Online Switch */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            Delivery Agent Portal &middot; {agent.status.replace(/_/g, ' ')}
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink">
            {agent.full_name} ({agent.vehicle_type.toUpperCase()}
            {agent.plate_number ? ` — ${agent.plate_number}` : ''})
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Accept targeted offers, verify 6-digit vendor pickup codes, share live GPS, and collect
            6-digit customer delivery PINs with POD photos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {agent.status === 'active' && (
            <button
              type="button"
              disabled={toggleAvail.isPending}
              onClick={handleToggleOnline}
              className={`inline-flex items-center gap-2 rounded-brand px-4 py-2.5 text-xs font-semibold transition ${
                agent.is_available
                  ? 'bg-emerald text-white hover:opacity-90'
                  : 'border border-line bg-surface text-ink hover:border-brand'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {agent.is_available ? 'Online (Accepting Offers)' : 'Offline (Go Online)'}
            </button>
          )}

          <div className="rounded-xl border border-line bg-surface px-4 py-2.5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="font-semibold text-ink">5-Factor Score</span>
              <span className="tabular-naira font-bold text-brand">
                {Number(agent.overall_score).toFixed(2)} / 5.0
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Strikes: {agent.active_strikes}/{platformSettings.riderStrikeLimit} &middot; Gift:{' '}
              {agent.is_gift_eligible ? 'Yes' : 'No'}
            </p>
          </div>
        </div>
      </div>

      {agent.status === 'pending_review' && (
        <div className="mb-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          Your Delivery Agent account is currently <strong>Pending Ops Review</strong>. Once
          Operations verifies your ID, vehicle, and guarantor details, your account will become
          active for dispatch offers.
        </div>
      )}

      {toast && (
        <div
          className={`mb-6 flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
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

      {/* Live 30-Day Earnings & Performance Analytics Strip */}
      {riderStats?.kpis && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-line bg-surface p-4 text-xs">
            <p className="text-ink-muted">Earnings Today</p>
            <p className="tabular-naira mt-1 text-lg font-bold text-emerald">
              {formatNairaFromKobo(riderStats.kpis.earnings_today_kobo)}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4 text-xs">
            <p className="text-ink-muted">30-Day Earnings ({riderStats.kpis.trips_completed} trips)</p>
            <p className="tabular-naira mt-1 text-lg font-bold text-ink">
              {formatNairaFromKobo(riderStats.kpis.earnings_period_kobo)}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4 text-xs">
            <p className="text-ink-muted">Acceptance / On-Time</p>
            <p className="tabular-naira mt-1 text-lg font-bold text-brand">
              {Number(riderStats.kpis.acceptance_rate_pct).toFixed(0)}% /{' '}
              {Number(riderStats.kpis.on_time_rate_pct).toFixed(0)}%
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-4 text-xs">
            <p className="text-ink-muted">Pending / Paid Payouts</p>
            <p className="tabular-naira mt-1 text-sm font-bold text-ink">
              {formatNairaFromKobo(riderStats.kpis.pending_payout_kobo)} /{' '}
              {formatNairaFromKobo(riderStats.kpis.paid_payout_kobo)}
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Left: Targeted Dispatch Offers & Active Trips */}
        <div className="space-y-6 lg:col-span-8">
          {/* Targeted Dispatch Offers */}
          <div className="rounded-xl border border-line bg-surface p-5 text-xs">
            <h2 className="text-base font-bold text-ink">
              Live Dispatch Offers ({offers.length})
            </h2>
            <p className="mt-1 text-ink-muted">
              Targeted offers matched to your zone, vehicle weight capacity (bike cap:{' '}
              {platformSettings.maxBikeWeightKg} kg), and rating.
            </p>

            <div className="mt-4 space-y-3">
              {offers.length === 0 ? (
                <p className="rounded-lg bg-bg p-4 text-ink-muted">
                  No active dispatch offers right now. Stay online to receive new pickup offers
                  automatically.
                </p>
              ) : (
                offers.map((offer) => {
                  const reqVehicle = selectRequiredVehicleType(
                    offer.total_weight_grams,
                    platformSettings.maxBikeWeightKg
                  );
                  return (
                    <div
                      key={offer.offer_id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-brand/30 bg-bg p-4 sm:flex-row sm:items-center"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-ink">
                            {offer.order_number}
                          </span>
                          <span className="rounded bg-emerald-soft px-2 py-0.5 font-bold text-emerald">
                            Pay: {formatNairaFromKobo(offer.offered_pay_kobo)}
                          </span>
                        </div>
                        <p className="text-ink-muted">
                          Pickup: <strong className="text-ink">{offer.vendor_name}</strong> (
                          {offer.pickup_city}, {offer.pickup_state})
                        </p>
                        <p className="text-ink-muted">
                          Drop: {offer.delivery_city}, {offer.delivery_state} &middot; Weight:{' '}
                          <strong>{formatWeightFromGrams(offer.total_weight_grams)}</strong> (
                          {reqVehicle === 'bike' ? 'Bike' : 'Car/Van'})
                        </p>
                        {offer.is_gift_drop && (
                          <p className="font-semibold text-accent">
                            GIFT DROP — KEEP ALL PRICES CONFIDENTIAL
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          disabled={respondOffer.isPending}
                          onClick={async () => {
                            try {
                              await respondOffer.mutateAsync({
                                offerId: offer.offer_id,
                                action: 'accept',
                              });
                              setToast({
                                type: 'ok',
                                text: `Accepted ${offer.order_number}. Proceed to vendor pickup.`,
                              });
                            } catch (err) {
                              setToast({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Accept failed.',
                              });
                            }
                          }}
                          className="rounded-brand bg-brand px-4 py-2 font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          disabled={respondOffer.isPending}
                          onClick={async () => {
                            try {
                              await respondOffer.mutateAsync({
                                offerId: offer.offer_id,
                                action: 'decline',
                              });
                              setToast({ type: 'ok', text: `Declined offer ${offer.order_number}.` });
                            } catch (err) {
                              setToast({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'Decline failed.',
                              });
                            }
                          }}
                          className="rounded-brand border border-line bg-surface px-3 py-2 font-semibold text-ink-muted hover:text-ink"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Active & Recent Jobs */}
          {activeJobs.map((job) => (
            <div key={job.assignment_id} className="rounded-xl border border-line bg-surface p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div>
                  <p className="font-mono text-sm font-bold text-ink">
                    {job.order_number} &mdash; {job.vendor_name}
                  </p>
                  <p className="mt-0.5 text-ink-muted">
                    <MapPin className="mr-1 inline h-3 w-3" />
                    {job.pickup_address} &rarr; {job.delivery_address}, {job.delivery_city}
                  </p>
                  {job.recipient_name && (
                    <p className="mt-0.5 text-ink-muted">
                      Recipient: <strong className="text-ink">{job.recipient_name}</strong>
                      {job.recipient_phone ? ` · ${job.recipient_phone}` : ''}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {['accepted', 'en_route_pickup', 'picked_up', 'in_transit'].includes(job.status) && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setAutoGpsAssignmentId((cur) =>
                            cur === job.assignment_id ? null : job.assignment_id
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold transition ${
                          autoGpsAssignmentId === job.assignment_id
                            ? 'border-emerald bg-emerald text-white'
                            : 'border-line bg-bg text-ink hover:border-brand'
                        }`}
                      >
                        <Radio className="h-3 w-3" />
                        {autoGpsAssignmentId === job.assignment_id ? 'Auto-GPS ON (10s)' : 'Auto-GPS'}
                      </button>
                      <button
                        type="button"
                        disabled={pingLocation.isPending}
                        onClick={() => handleGpsPing(job.assignment_id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-brand/40 bg-brand/5 px-2.5 py-1.5 font-semibold text-brand hover:bg-brand/10"
                      >
                        <Navigation className="h-3 w-3" /> Ping Now
                      </button>
                    </>
                  )}
                  <span className="rounded-md bg-surface-soft px-2.5 py-1 font-semibold uppercase text-brand">
                    {job.status.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>

              {job.is_gift_drop && (
                <div className="mt-3 rounded-lg border border-accent/30 bg-tint px-3 py-2 font-semibold text-accent">
                  GIFT DROP GUARDRAIL: Keep all item prices hidden from recipient.
                </div>
              )}

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {/* Handoff Verification */}
                <div className="rounded-lg border border-line bg-bg p-3.5">
                  {['accepted', 'en_route_pickup'].includes(job.status) && (
                    <div className="space-y-2.5">
                      <p className="font-semibold text-ink">
                        Step 1: Enter Vendor 6-Digit Pickup Code
                      </p>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={pickupCodes[job.assignment_id] ?? ''}
                        onChange={(e) =>
                          setPickupCodes((prev) => ({
                            ...prev,
                            [job.assignment_id]: e.target.value.replace(/\D/g, ''),
                          }))
                        }
                        placeholder="6-digit vendor handover code"
                        className="tabular-naira w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-ink"
                      />
                      <select
                        value={conditions[job.assignment_id] ?? 'intact'}
                        onChange={(e) =>
                          setConditions((prev) => ({
                            ...prev,
                            [job.assignment_id]: e.target.value as 'intact' | 'minor_issue',
                          }))
                        }
                        className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                      >
                        <option value="intact">Packaging intact &amp; sealed</option>
                        <option value="minor_issue">Minor outer wear noted</option>
                      </select>
                      <button
                        type="button"
                        disabled={confirmPickup.isPending}
                        onClick={async () => {
                          setToast(null);
                          try {
                            await confirmPickup.mutateAsync({
                              assignmentId: job.assignment_id,
                              pickupCode: pickupCodes[job.assignment_id] ?? '',
                              condition: conditions[job.assignment_id] ?? 'intact',
                            });
                            setToast({
                              type: 'ok',
                              text: `Pickup verified for ${job.order_number}. Now in transit.`,
                            });
                          } catch (err) {
                            setToast({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Invalid pickup code.',
                            });
                          }
                        }}
                        className="w-full rounded-brand bg-brand px-4 py-2 font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                      >
                        Confirm Pickup &amp; Start Transit
                      </button>
                    </div>
                  )}

                  {['picked_up', 'in_transit'].includes(job.status) && (
                    <div className="space-y-2.5">
                      <p className="font-semibold text-ink">
                        Step 2: Enter Customer 6-Digit PIN &amp; Upload POD
                      </p>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={deliveryPins[job.assignment_id] ?? ''}
                        onChange={(e) =>
                          setDeliveryPins((prev) => ({
                            ...prev,
                            [job.assignment_id]: e.target.value.replace(/\D/g, ''),
                          }))
                        }
                        placeholder="6-digit customer delivery PIN"
                        className="tabular-naira w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-ink"
                      />
                      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface px-3 py-2 font-medium text-ink hover:border-brand">
                        <Camera className="h-3.5 w-3.5 text-brand" />
                        <span>
                          {podUploading[job.assignment_id]
                            ? 'Uploading POD photo...'
                            : podPaths[job.assignment_id]
                              ? 'POD photo attached'
                              : 'Take / Upload Delivery Photo'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          disabled={podUploading[job.assignment_id]}
                          onChange={(e) => handlePodUpload(job.assignment_id, job.order_number, e)}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={completeDelivery.isPending || podUploading[job.assignment_id]}
                        onClick={async () => {
                          setToast(null);
                          const podPath = podPaths[job.assignment_id];
                          if (!podPath) {
                            setToast({ type: 'err', text: 'Upload a Proof of Delivery photo first.' });
                            return;
                          }
                          try {
                            await completeDelivery.mutateAsync({
                              assignmentId: job.assignment_id,
                              deliveryPin: deliveryPins[job.assignment_id] ?? '',
                              podPhotoPath: podPath,
                            });
                            setToast({
                              type: 'ok',
                              text: `Delivered ${job.order_number}. Escrow inspection window started.`,
                            });
                          } catch (err) {
                            setToast({
                              type: 'err',
                              text: err instanceof Error ? err.message : 'Invalid delivery PIN.',
                            });
                          }
                        }}
                        className="w-full rounded-brand bg-emerald px-4 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        Complete Delivery (POD Verified)
                      </button>
                    </div>
                  )}

                  {job.status === 'delivered' && (
                    <div className="text-emerald">
                      <p className="font-semibold">Delivery Completed (POD Verified)</p>
                      <p className="mt-1 text-ink-muted">
                        Trip Pay: <strong>{formatNairaFromKobo(job.trip_pay_kobo)}</strong>
                      </p>
                    </div>
                  )}
                </div>

                {/* Live Scoped Handoff Chat */}
                <div className="flex flex-col rounded-lg border border-line bg-bg p-3.5">
                  <p className="font-semibold text-ink">Handoff Chat (Rider &harr; Vendor)</p>
                  <div className="mt-2 max-h-36 flex-1 space-y-2 overflow-y-auto">
                    {job.messages.length === 0 ? (
                      <p className="text-[11px] text-ink-muted">No messages yet.</p>
                    ) : (
                      job.messages.map((m) => (
                        <div key={m.id} className="rounded-lg bg-surface p-2">
                          <span className="font-semibold uppercase text-brand">{m.sender_role}</span>
                          <p className="mt-0.5 text-ink">{m.body}</p>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    <input
                      type="text"
                      value={chatDrafts[job.order_id] ?? ''}
                      onChange={(e) =>
                        setChatDrafts((prev) => ({ ...prev, [job.order_id]: e.target.value }))
                      }
                      placeholder="Message vendor..."
                      className="flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                    />
                    <button
                      type="button"
                      aria-label="Send message"
                      disabled={sendMessage.isPending}
                      onClick={async () => {
                        const txt = (chatDrafts[job.order_id] ?? '').trim();
                        if (!txt) return;
                        try {
                          await sendMessage.mutateAsync({ orderId: job.order_id, body: txt });
                          setChatDrafts((prev) => ({ ...prev, [job.order_id]: '' }));
                        } catch (err) {
                          setToast({
                            type: 'err',
                            text: err instanceof Error ? err.message : 'Message failed.',
                          });
                        }
                      }}
                      className="rounded-lg bg-brand px-3 text-brand-ink hover:bg-brand-hover"
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Right: Earnings Statement & Formal Queries */}
        <div className="space-y-6 lg:col-span-4">
          <div className="rounded-xl border border-line bg-surface p-5 text-xs">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-brand" />
              <h2 className="text-base font-bold text-ink">Trip Earnings &amp; Payouts</h2>
            </div>
            <div className="mt-3 space-y-2">
              {payouts.length === 0 ? (
                <p className="text-ink-muted">No payouts generated yet.</p>
              ) : (
                payouts.map((p) => (
                  <div key={p.id} className="rounded-lg border border-line bg-bg p-3">
                    <div className="flex items-center justify-between">
                      <span className="tabular-naira font-bold text-ink">
                        {formatNairaFromKobo(p.net_kobo)}
                      </span>
                      <span className="rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-brand">
                        {p.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-ink-muted">
                      Gross: {formatNairaFromKobo(p.gross_kobo)}
                      {p.fines_deducted_kobo > 0 &&
                        ` · Fines: -${formatNairaFromKobo(p.fines_deducted_kobo)}`}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface p-5 text-xs">
            <h2 className="text-base font-bold text-ink">Formal Rider Queries ({queries.length})</h2>
            <div className="mt-3 space-y-2.5">
              {queries.length === 0 ? (
                <p className="text-ink-muted">Clean record — zero queries issued.</p>
              ) : (
                queries.map((q) => (
                  <div key={q.id} className="rounded-lg border border-line bg-bg p-3">
                    <div className="flex items-center justify-between">
                      <strong className="capitalize text-accent">
                        {q.category.replace(/_/g, ' ')}
                      </strong>
                      <span className="rounded bg-surface-soft px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                        {q.status}
                      </span>
                    </div>
                    <p className="mt-1 text-ink-muted">{q.summary}</p>
                    {q.verdict && (
                      <p className="mt-1 font-semibold text-ink">
                        Verdict: {q.verdict}
                        {q.fine_kobo > 0 ? ` (${formatNairaFromKobo(q.fine_kobo)})` : ''}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
