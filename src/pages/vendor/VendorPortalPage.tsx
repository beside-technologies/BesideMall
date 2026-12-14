import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Check, CheckCircle2, Copy, Send, Share2 } from 'lucide-react';
import { useOperations } from '../../context/OperationsContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { SHOWCASE_PRODUCTS } from '../../lib/catalogData.ts';
import { formatNairaFromKobo, formatWeightFromGrams, parseNairaToKobo } from '../../lib/money.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { buildVendorStoreUrl, buildVendorStoreWhatsAppMessage } from '../../lib/shareLinks.ts';

export const VendorPortalPage: React.FC = () => {
  const { opsOrders, handoffMessages, markOrderReadyForPickup, sendHandoffMessage } =
    useOperations();
  const { submitPriceChangeRequest, platformSettings } = useSettings();

  const vendorScorecard = SHOWCASE_PRODUCTS[0].vendor;
  const storeUrl = buildVendorStoreUrl(vendorScorecard.slug);
  const storeWhatsapp = buildVendorStoreWhatsAppMessage({
    vendorName: vendorScorecard.businessName,
    vendorSlug: vendorScorecard.slug,
    overallScore: vendorScorecard.overallScore,
  });
  const [copiedStore, setCopiedStore] = useState(false);

  // Pre-dispatch state per order
  const [scaleWeightsKg, setScaleWeightsKg] = useState<Record<string, string>>({
    'ops-ord-1': '25.0',
  });
  const [photoNames, setPhotoNames] = useState<Record<string, string>>({});
  const [chatDrafts, setChatDrafts] = useState<Record<string, string>>({});

  // Price change submission state
  const [priceProdId, setPriceProdId] = useState(SHOWCASE_PRODUCTS[0].id);
  const [reqSoloNaira, setReqSoloNaira] = useState('54000');
  const [reqGroupNaira, setReqGroupNaira] = useState('47000');
  const [priceReason, setPriceReason] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const handleMarkReady = (orderId: string, defaultGrams: number) => {
    const kgVal = Number(scaleWeightsKg[orderId] ?? defaultGrams / 1000);
    const measuredGrams = Math.round((Number.isFinite(kgVal) ? kgVal : 0) * 1000);
    const photo = photoNames[orderId] || '/images/products/rice-25kg.svg';
    markOrderReadyForPickup(orderId, photo, measuredGrams);
    setToast(
      `Order marked Ready for Pickup (${formatWeightFromGrams(
        measuredGrams
      )}). BesideMall Auto-Dispatch Wave 1 pinged nearby riders.`
    );
  };

  const handleSubmitPrice = (e: React.FormEvent) => {
    e.preventDefault();
    const target = SHOWCASE_PRODUCTS.find((p) => p.id === priceProdId) ?? SHOWCASE_PRODUCTS[0];
    submitPriceChangeRequest({
      productId: target.id,
      productTitle: `${target.title} (${target.unitLabel})`,
      vendorName: target.vendor.businessName,
      currentSoloPriceKobo: target.soloPriceKobo,
      requestedSoloPriceKobo: parseNairaToKobo(reqSoloNaira),
      currentGroupPriceKobo: target.groupPriceKobo,
      requestedGroupPriceKobo: target.groupPriceKobo
        ? parseNairaToKobo(reqGroupNaira)
        : null,
      reason: priceReason.trim() || 'Supplier cost update',
    });
    setPriceReason('');
    setToast('Price change request submitted to Owner Price Review Queue.');
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-brand">
            Vendor Portal
          </p>
          <h1 className="mt-1 text-2xl font-bold text-ink">
            Fulfillment, Scale Verification &amp; Price Requests
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Upload your Pre-Dispatch Packing Photo and digital scale weight. BesideMall
            automatically dispatches verified Delivery Agents.
          </p>
        </div>

        {/* Live 4-Factor Scorecard Summary */}
        <div className="rounded-xl border border-line bg-surface px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-6">
            <span className="font-semibold text-ink">4-Factor Quality Scorecard</span>
            <span className="tabular-naira font-bold text-brand">
              {vendorScorecard.overallScore.toFixed(2)} / 5.0
            </span>
          </div>
          <p className="mt-1 text-ink-muted">
            Neatness {vendorScorecard.neatnessAvg} | Timeliness {vendorScorecard.timelinessAvg} |
            Packaging {vendorScorecard.packagingAvg} | Quality {vendorScorecard.qualityAvg}
          </p>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-xs">
        <div>
          <span className="font-semibold text-ink">Shareable Storefront Link: </span>
          <Link to={`/store/${vendorScorecard.slug}`} className="font-medium text-brand hover:underline">
            {storeUrl}
          </Link>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(storeUrl).catch(() => {});
              setCopiedStore(true);
              setTimeout(() => setCopiedStore(false), 2000);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-3 py-1.5 font-semibold text-ink hover:border-brand"
          >
            {copiedStore ? <Check className="h-3.5 w-3.5 text-emerald" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedStore ? 'Copied' : 'Copy Store Link'}
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(storeWhatsapp)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald px-3 py-1.5 font-semibold text-white hover:opacity-90"
          >
            <Share2 className="h-3.5 w-3.5" /> WhatsApp
          </a>
        </div>
      </div>

      {toast && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-emerald/30 bg-emerald-soft px-4 py-3 text-xs font-medium text-emerald">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <div className="grid gap-8 lg:grid-cols-12">
        {/* Order Queue & Live Rider Handoff */}
        <div className="space-y-5 lg:col-span-8">
          {opsOrders.map((ord) => {
            const orderChats = handoffMessages.filter((m) => m.orderId === ord.id);
            return (
              <div key={ord.id} className="rounded-xl border border-line bg-surface p-5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
                  <div>
                    <p className="text-sm font-bold text-ink">
                      {ord.orderNumber} &mdash; {ord.title}
                    </p>
                    <p className="mt-0.5 text-ink-muted">
                      Destination: {ord.destinationSummary} ({ord.destinationState})
                    </p>
                  </div>
                  <span className="rounded-md bg-surface-soft px-2.5 py-1 font-semibold uppercase text-brand">
                    {ord.status.replace(/_/g, ' ')}
                  </span>
                </div>

                {ord.isGiftDrop && (
                  <div className="mt-3 rounded-lg border border-accent/30 bg-tint px-3 py-2 font-semibold text-accent">
                    GIFT DROP ORDER: Enclose printed gift card. Do NOT include any price slip.
                  </div>
                )}

                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {/* Pre-Dispatch Photo + Digital Scale Weight */}
                  <div className="rounded-lg border border-line bg-bg p-3.5">
                    <p className="font-semibold text-ink">
                      Step 1: Pre-Dispatch Photo &amp; Scale Weight
                    </p>
                    <p className="mt-0.5 text-ink-muted">
                      Ordered: {formatWeightFromGrams(ord.orderedWeightGrams)} (max{' '}
                      {platformSettings.weightTolerancePct}% variance)
                    </p>

                    {ord.status === 'ready_for_prep' ? (
                      <div className="mt-3 space-y-2.5">
                        <label className="block">
                          <span className="text-ink-muted">Digital Scale Reading (kg)</span>
                          <input
                            type="number"
                            step="0.1"
                            value={scaleWeightsKg[ord.id] ?? (ord.orderedWeightGrams / 1000).toString()}
                            onChange={(e) =>
                              setScaleWeightsKg((prev) => ({ ...prev, [ord.id]: e.target.value }))
                            }
                            className="tabular-naira mt-1 w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-ink"
                          />
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface px-3 py-2 text-ink hover:border-brand">
                          <Camera className="h-4 w-4 text-brand" />
                          <span>{photoNames[ord.id] ?? 'Upload Pre-Dispatch Photo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                const uploaded = await uploadBesideMallFile(
                                  'dispatch-proofs',
                                  ord.orderNumber,
                                  file
                                );
                                setPhotoNames((prev) => ({
                                  ...prev,
                                  [ord.id]: uploaded.ok
                                    ? uploaded.previewUrl ?? uploaded.path
                                    : uploaded.error ?? file.name,
                                }));
                              }
                            }}
                            className="hidden"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleMarkReady(ord.id, ord.orderedWeightGrams)}
                          className="w-full rounded-brand bg-brand px-4 py-2 font-semibold text-brand-ink hover:bg-brand-hover"
                        >
                          Ready for Pickup (Auto-Dispatch Rider)
                        </button>
                      </div>
                    ) : (
                      <div className="mt-3 space-y-1.5">
                        <p className="text-ink">
                          Measured:{' '}
                          <strong className="tabular-naira">
                            {formatWeightFromGrams(ord.measuredWeightGrams ?? ord.orderedWeightGrams)}
                          </strong>
                          {ord.weightVarianceFlagged && (
                            <span className="ml-2 font-semibold text-red-600">
                              Short-weight flagged
                            </span>
                          )}
                        </p>
                        <div className="rounded-lg border border-line bg-surface p-2.5">
                          <span className="text-ink-muted">4-Digit Pickup Handover Code: </span>
                          <strong className="tabular-naira text-base text-brand">
                            {ord.pickupHandoverCode}
                          </strong>
                        </div>
                        {ord.assignedRiderName ? (
                          <p className="font-medium text-emerald">
                            Assigned Rider: {ord.assignedRiderName} ({ord.assignedRiderPlate})
                          </p>
                        ) : (
                          <p className="text-ink-muted">
                            Broadcasting to nearby BesideMall riders (Wave 1)...
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Live Scoped Handoff Chat */}
                  <div className="flex flex-col rounded-lg border border-line bg-bg p-3.5">
                    <p className="font-semibold text-ink">
                      Live Handoff Chat (Vendor &harr; Rider)
                    </p>
                    <div className="mt-2 max-h-36 flex-1 space-y-2 overflow-y-auto">
                      {orderChats.length === 0 ? (
                        <p className="text-ink-muted">
                          Messages sent here sync live with the assigned Delivery Agent.
                        </p>
                      ) : (
                        orderChats.map((m) => (
                          <div key={m.id} className="rounded-lg bg-surface p-2">
                            <span className="font-semibold text-brand">
                              {m.senderName} ({m.senderRole})
                            </span>{' '}
                            <span className="text-[10px] text-ink-muted">{m.createdAt}</span>
                            <p className="mt-0.5 text-ink">{m.body}</p>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="mt-2 flex gap-1.5">
                      <input
                        type="text"
                        value={chatDrafts[ord.id] ?? ''}
                        onChange={(e) =>
                          setChatDrafts((prev) => ({ ...prev, [ord.id]: e.target.value }))
                        }
                        placeholder="Note for rider..."
                        className="flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        aria-label="Send message"
                        onClick={() => {
                          sendHandoffMessage(
                            ord.id,
                            'vendor',
                            ord.vendorName,
                            chatDrafts[ord.id] ?? ''
                          );
                          setChatDrafts((prev) => ({ ...prev, [ord.id]: '' }));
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

        {/* Submit Price Change for Approved Product */}
        <div className="lg:col-span-4">
          <form
            onSubmit={handleSubmitPrice}
            className="rounded-xl border border-line bg-surface p-5 text-xs"
          >
            <h2 className="text-base font-bold text-ink">Request Price Update</h2>
            <p className="mt-1 text-ink-muted">
              Approved product prices cannot change silently. Submit a new price awaiting Owner
              approval.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="font-medium text-ink">Approved Product</span>
                <select
                  value={priceProdId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setPriceProdId(nextId);
                    const p = SHOWCASE_PRODUCTS.find((item) => item.id === nextId);
                    if (p) {
                      setReqSoloNaira(String(p.soloPriceKobo / 100));
                      setReqGroupNaira(String((p.groupPriceKobo ?? p.soloPriceKobo) / 100));
                    }
                  }}
                  className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                >
                  {SHOWCASE_PRODUCTS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} ({formatNairaFromKobo(p.soloPriceKobo)})
                    </option>
                  ))}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-medium text-ink">New Solo Price (₦)</span>
                  <input
                    type="number"
                    required
                    min={100}
                    value={reqSoloNaira}
                    onChange={(e) => setReqSoloNaira(e.target.value)}
                    className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                  />
                </label>
                <label className="block">
                  <span className="font-medium text-ink">New Group Price (₦)</span>
                  <input
                    type="number"
                    min={100}
                    value={reqGroupNaira}
                    onChange={(e) => setReqGroupNaira(e.target.value)}
                    className="tabular-naira mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
                  />
                </label>
              </div>

              <textarea
                rows={2}
                required
                value={priceReason}
                onChange={(e) => setPriceReason(e.target.value)}
                placeholder="Reason for price adjustment..."
                className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-ink"
              />

              <button
                type="submit"
                className="w-full rounded-brand bg-brand px-4 py-2.5 font-semibold text-brand-ink hover:bg-brand-hover"
              >
                Submit for Admin Approval
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
