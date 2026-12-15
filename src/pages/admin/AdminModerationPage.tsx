import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  PackageCheck,
  ShieldAlert,
  Store,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { formatNairaFromKobo, formatWeightFromGrams } from '../../lib/money.ts';
import {
  useAdminModerationQueue,
  useAdminOnboardingQueue,
  useApproveOnboarding,
  useCatalogRealtimeSync,
  useModerateProduct,
  useReviewOnboardingDecision,
  useSetVendorStatus,
} from '../../hooks/useCatalog.ts';
import {
  useAdminSetHeroFeatured,
  useHeroFeaturedProducts,
} from '../../hooks/useCommerceFlows.ts';

type QueueTab = 'products' | 'onboarding' | 'vendors';

export const AdminModerationPage: React.FC = () => {
  useCatalogRealtimeSync();

  const {
    data: modData,
    isLoading: modLoading,
    error: modError,
  } = useAdminModerationQueue();
  const {
    data: onboardingApps = [],
    isLoading: appsLoading,
    error: appsError,
  } = useAdminOnboardingQueue();

  const approveOnboarding = useApproveOnboarding();
  const reviewOnboarding = useReviewOnboardingDecision();
  const moderateProduct = useModerateProduct();
  const setVendorStatus = useSetVendorStatus();
  const setHeroFeatured = useAdminSetHeroFeatured();
  const { data: heroPinned = [] } = useHeroFeaturedProducts(8);
  const heroPinnedIds = new Set(heroPinned.map((h) => h.id));

  const [tab, setTab] = useState<QueueTab>('products');
  const [commissionDrafts, setCommissionDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const products = modData?.products ?? [];
  const vendors = modData?.vendors ?? [];

  const pendingProductsCount = products.filter(
    (p) => p.moderation_status === 'pending_approval'
  ).length;
  const pendingAppsCount = onboardingApps.filter((a) =>
    ['pending_review', 'needs_info'].includes(a.status)
  ).length;

  const handleModerate = async (
    productId: string,
    decision: 'active' | 'rejected' | 'archived'
  ) => {
    setToast(null);
    try {
      await moderateProduct.mutateAsync({
        productId,
        decision,
        note: noteDrafts[productId]?.trim() || undefined,
      });
      setToast({
        type: 'ok',
        text:
          decision === 'active'
            ? 'Product approved and published live on the storefront.'
            : `Product marked ${decision}.`,
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Moderation update failed.',
      });
    }
  };

  const handleApproveApp = async (appId: string, roleType: string) => {
    setToast(null);
    const rawPct = commissionDrafts[appId];
    const pct = rawPct !== undefined && rawPct.trim() !== '' ? Number(rawPct) : null;
    try {
      await approveOnboarding.mutateAsync({
        applicationId: appId,
        approvedCommissionPct: pct,
        reviewNote: noteDrafts[appId]?.trim() || 'Approved by BesideMall Admin',
      });
      setToast({
        type: 'ok',
        text:
          roleType === 'trader' || roleType === 'farmer'
            ? 'Onboarding approved and active vendor storefront created.'
            : 'B2B Restaurant account verified.',
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to approve application.',
      });
    }
  };

  const handleRejectApp = async (appId: string, decision: 'needs_info' | 'rejected') => {
    setToast(null);
    try {
      await reviewOnboarding.mutateAsync({
        applicationId: appId,
        decision,
        reviewNote: noteDrafts[appId]?.trim() || undefined,
      });
      setToast({ type: 'ok', text: `Application marked ${decision.replace('_', ' ')}.` });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update application.',
      });
    }
  };

  const handleVendorStatus = async (
    vendorId: string,
    status: 'active' | 'warning' | 'suspended'
  ) => {
    setToast(null);
    try {
      await setVendorStatus.mutateAsync({
        vendorId,
        status,
        reason: noteDrafts[vendorId]?.trim() || `Status updated to ${status}`,
      });
      setToast({
        type: 'ok',
        text:
          status === 'suspended'
            ? 'Vendor suspended — all their products are now hidden from the storefront.'
            : `Vendor status changed to ${status}.`,
      });
    } catch (err) {
      setToast({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update vendor status.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand">
          Live Catalog Governance
        </p>
        <h2 className="mt-1 text-2xl font-bold text-ink">
          Vendor Onboarding, Product Moderation &amp; Store Status
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          Approve verified traders and farmers, moderate newly submitted foodstuff packs, and
          suspend non-compliant stores in real time.
        </p>
      </div>

      {toast && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'ok'
              ? 'border-emerald/30 bg-emerald-soft text-emerald'
              : 'border-red-300 bg-red-50 text-red-800'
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

      {(modError || appsError) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950">
          {modError?.message || appsError?.message}
        </div>
      )}

      {/* Queue Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-3">
        <button
          type="button"
          onClick={() => setTab('products')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === 'products'
              ? 'bg-brand text-brand-ink'
              : 'bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          <PackageCheck className="h-3.5 w-3.5" />
          <span>Product Moderation</span>
          {pendingProductsCount > 0 && (
            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-white">
              {pendingProductsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('onboarding')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === 'onboarding'
              ? 'bg-brand text-brand-ink'
              : 'bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          <UserCheck className="h-3.5 w-3.5" />
          <span>Vendor Onboarding</span>
          {pendingAppsCount > 0 && (
            <span className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-white">
              {pendingAppsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTab('vendors')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition ${
            tab === 'vendors'
              ? 'bg-brand text-brand-ink'
              : 'bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          <Store className="h-3.5 w-3.5" />
          <span>Vendors Directory ({vendors.length})</span>
        </button>
      </div>

      {/* TAB 1: PRODUCT MODERATION */}
      {tab === 'products' && (
        <div className="space-y-3">
          {modLoading ? (
            <div className="h-40 animate-pulse rounded-xl border border-line bg-surface" />
          ) : products.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-ink-muted">
              No vendor products submitted yet.
            </div>
          ) : (
            products.map((p) => {
              const thumb =
                Array.isArray(p.image_urls) && p.image_urls[0]
                  ? p.image_urls[0]
                  : '/images/products/garri-beans.jpg';

              return (
                <div
                  key={p.id}
                  className="flex flex-col justify-between gap-4 rounded-xl border border-line bg-surface p-4 lg:flex-row lg:items-center"
                >
                  <div className="flex gap-3.5">
                    <img
                      src={thumb}
                      alt={p.title}
                      className="h-16 w-20 shrink-0 rounded-lg border border-line object-cover"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span
                          className={`rounded px-2 py-0.5 font-semibold ${
                            p.moderation_status === 'active'
                              ? 'bg-emerald-soft text-emerald'
                              : p.moderation_status === 'pending_approval'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {p.moderation_status}
                        </span>
                        <span className="text-ink-muted">{p.category_name}</span>
                        <span className="text-ink-muted">&middot;</span>
                        <Link
                          to={`/store/${p.vendor_slug}`}
                          className="font-medium text-brand hover:underline"
                        >
                          {p.vendor_name}
                        </Link>
                      </div>
                      <p className="mt-1 text-sm font-bold text-ink">{p.title}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        Solo: <strong className="text-ink">{formatNairaFromKobo(p.solo_price_kobo)}</strong>
                        {p.group_price_kobo && (
                          <> &middot; Group: {formatNairaFromKobo(p.group_price_kobo)}</>
                        )}{' '}
                        &middot; {formatWeightFromGrams(p.weight_grams)} &middot; Stock:{' '}
                        <strong>{p.total_stock}</strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <input
                      type="text"
                      value={noteDrafts[p.id] ?? ''}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                      }
                      placeholder="Moderation note (optional)"
                      className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
                    />
                    {p.moderation_status === 'active' && (
                      <button
                        type="button"
                        disabled={setHeroFeatured.isPending}
                        onClick={async () => {
                          const currentlyPinned = heroPinnedIds.has(p.id);
                          try {
                            await setHeroFeatured.mutateAsync({
                              productId: p.id,
                              featured: !currentlyPinned,
                            });
                            setToast({
                              type: 'ok',
                              text: currentlyPinned
                                ? `Removed "${p.title}" from Homepage Hero.`
                                : `Pinned "${p.title}" to the Homepage Hero showcase.`,
                            });
                          } catch (err) {
                            setToast({
                              type: 'err',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to update Hero pinning.',
                            });
                          }
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 font-semibold transition disabled:opacity-50 ${
                          heroPinnedIds.has(p.id)
                            ? 'border-accent bg-tint text-accent'
                            : 'border-line bg-bg text-ink hover:border-brand'
                        }`}
                      >
                        {heroPinnedIds.has(p.id) ? '★ Pinned in Hero' : 'Pin to Hero'}
                      </button>
                    )}
                    {p.moderation_status !== 'active' && (
                      <button
                        type="button"
                        disabled={moderateProduct.isPending}
                        onClick={() => handleModerate(p.id, 'active')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald px-3 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" /> Approve Live
                      </button>
                    )}
                    {p.moderation_status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={moderateProduct.isPending}
                        onClick={() => handleModerate(p.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* TAB 2: VENDOR ONBOARDING QUEUE */}
      {tab === 'onboarding' && (
        <div className="space-y-3">
          {appsLoading ? (
            <div className="h-40 animate-pulse rounded-xl border border-line bg-surface" />
          ) : onboardingApps.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-ink-muted">
              No onboarding applications in queue.
            </div>
          ) : (
            onboardingApps.map((app) => (
              <div
                key={app.id}
                className="rounded-xl border border-line bg-surface p-4"
              >
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="rounded bg-surface-soft px-2 py-0.5 font-semibold uppercase text-brand">
                        {app.role_type}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-semibold ${
                          app.status === 'approved'
                            ? 'bg-emerald-soft text-emerald'
                            : app.status === 'pending_review'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {app.status}
                      </span>
                      <span className="text-ink-muted">
                        {app.lga_or_market}, {app.state}
                      </span>
                    </div>
                    <h3 className="mt-1 text-base font-bold text-ink">
                      {app.business_or_farm_name}
                    </h3>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      Applicant: <strong className="text-ink">{app.applicant_name}</strong> ({app.email} &middot; {app.phone})
                    </p>
                    {app.primary_items && (
                      <p className="mt-0.5 text-xs text-ink-muted">
                        Items: {app.primary_items} &middot; Digital Scale:{' '}
                        {app.has_digital_scale ? 'Yes' : 'No'}
                      </p>
                    )}
                  </div>

                  {['pending_review', 'needs_info'].includes(app.status) && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={50}
                        value={commissionDrafts[app.id] ?? ''}
                        onChange={(e) =>
                          setCommissionDrafts((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                        placeholder="Comm % (default)"
                        className="w-32 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
                      />
                      <input
                        type="text"
                        value={noteDrafts[app.id] ?? ''}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [app.id]: e.target.value }))
                        }
                        placeholder="Review note"
                        className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs text-ink"
                      />
                      <button
                        type="button"
                        disabled={approveOnboarding.isPending || !app.user_id}
                        title={
                          !app.user_id
                            ? 'Applicant must verify email OTP to link user_id first'
                            : 'Approve and activate store'
                        }
                        onClick={() => handleApproveApp(app.id, app.role_type)}
                        className="rounded-lg bg-emerald px-3 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        Approve &amp; Activate
                      </button>
                      <button
                        type="button"
                        disabled={reviewOnboarding.isPending}
                        onClick={() => handleRejectApp(app.id, 'needs_info')}
                        className="rounded-lg border border-line bg-bg px-3 py-1.5 font-semibold text-ink hover:border-brand"
                      >
                        Needs Info
                      </button>
                      <button
                        type="button"
                        disabled={reviewOnboarding.isPending}
                        onClick={() => handleRejectApp(app.id, 'rejected')}
                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: VENDORS DIRECTORY */}
      {tab === 'vendors' && (
        <div className="space-y-3">
          {modLoading ? (
            <div className="h-40 animate-pulse rounded-xl border border-line bg-surface" />
          ) : vendors.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-ink-muted">
              No vendor stores created yet. Approve a Trader or Farmer in the Onboarding tab.
            </div>
          ) : (
            vendors.map((v) => (
              <div
                key={v.id}
                className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span
                      className={`rounded px-2 py-0.5 font-semibold capitalize ${
                        v.status === 'active'
                          ? 'bg-emerald-soft text-emerald'
                          : v.status === 'warning'
                            ? 'bg-amber-100 text-amber-900'
                            : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {v.status}
                    </span>
                    <span className="capitalize text-ink-muted">{v.supplier_type}</span>
                    <span className="text-ink-muted">&middot;</span>
                    <span className="text-ink-muted">
                      {v.pickup_city}, {v.pickup_state}
                    </span>
                  </div>
                  <Link
                    to={`/store/${v.slug}`}
                    className="mt-1 inline-block text-base font-bold text-ink hover:text-brand"
                  >
                    {v.business_name}
                  </Link>
                  <p className="text-xs text-ink-muted">
                    {v.product_count} listing{v.product_count === 1 ? '' : 's'} &middot; Commission:{' '}
                    {Number(v.commission_pct).toFixed(1)}% &middot; Score:{' '}
                    {Number(v.overall_score).toFixed(2)} / 5.0
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {v.status !== 'active' && (
                    <button
                      type="button"
                      disabled={setVendorStatus.isPending}
                      onClick={() => handleVendorStatus(v.id, 'active')}
                      className="rounded-lg bg-emerald px-3 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      Activate
                    </button>
                  )}
                  {v.status !== 'warning' && (
                    <button
                      type="button"
                      disabled={setVendorStatus.isPending}
                      onClick={() => handleVendorStatus(v.id, 'warning')}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Warning
                    </button>
                  )}
                  {v.status !== 'suspended' && (
                    <button
                      type="button"
                      disabled={setVendorStatus.isPending}
                      onClick={() => handleVendorStatus(v.id, 'suspended')}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" /> Suspend Store
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
