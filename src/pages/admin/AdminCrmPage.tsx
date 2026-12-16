import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  MessageSquare,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Truck,
  Users,
} from 'lucide-react';
import {
  ClientTrustTier,
  CrmClientRecord,
  resolveEffectiveInstallmentTerms,
  useAdminCrm,
} from '../../context/AdminCrmContext.tsx';
import { useOperations } from '../../context/OperationsContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { resolveEffectiveCommissionPct } from '../../lib/settings.ts';
import { formatNairaFromKobo } from '../../lib/money.ts';
import { isSupabaseConfigured } from '../../lib/supabase.ts';
import { useAdminCrmClients } from '../../hooks/useLiveCrmSupport.ts';

type CrmTab = 'clients' | 'vendors' | 'riders' | 'applications';

export const AdminCrmPage: React.FC = () => {
  const {
    clients,
    vendors,
    applications,
    reviewOnboardingApplication,
    updateVendorCommission,
    updateClientCommission,
    updateClientLockOverride,
    updateClientTrustTier,
    toggleClientSubscription,
    updateVendorStatus,
  } = useAdminCrm();
  const { riders } = useOperations();
  const { installmentSettings, platformSettings } = useSettings();
  const [searchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as CrmTab | null;

  const [activeTab, setActiveTab] = useState<CrmTab>(
    tabParam && ['clients', 'vendors', 'riders', 'applications'].includes(tabParam)
      ? tabParam
      : 'clients'
  );
  useEffect(() => {
    if (tabParam && ['clients', 'vendors', 'riders', 'applications'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);

  const [searchTerm, setSearchTerm] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | ClientTrustTier>('all');
  const [accountTypeFilter, setAccountTypeFilter] = useState<string>('all');
  const [kycFilter, setKycFilter] = useState<string>('all');
  const [clientPage, setClientPage] = useState<number>(1);
  const CLIENT_PAGE_SIZE = 25;

  const {
    data: liveClientsPage,
    isLoading: loadingLiveClients,
    isFetching: fetchingLiveClients,
    error: liveClientsError,
  } = useAdminCrmClients({
    query: searchTerm,
    accountType: accountTypeFilter,
    kycStatus: kycFilter,
    page: clientPage,
    pageSize: CLIENT_PAGE_SIZE,
    enabled: isSupabaseConfigured && activeTab === 'clients',
  });

  useEffect(() => {
    setClientPage(1);
  }, [searchTerm, accountTypeFilter, kycFilter]);

  const liveTotalClients = liveClientsPage?.total_count ?? 0;
  const liveClientRows = liveClientsPage?.rows ?? [];
  const totalClientPages = Math.max(1, Math.ceil(liveTotalClients / CLIENT_PAGE_SIZE));
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [appCommissions, setAppCommissions] = useState<Record<string, string>>({});
  const [vendorCommissionDrafts, setVendorCommissionDrafts] = useState<Record<string, string>>({});
  const [clientFeeDrafts, setClientFeeDrafts] = useState<Record<string, string>>({});
  const [editingClient, setEditingClient] = useState<CrmClientRecord | null>(null);
  const [overrideEnabled, setOverrideEnabled] = useState(true);
  const [depositPct, setDepositPct] = useState(40);
  const [minDays, setMinDays] = useState(7);
  const [maxDays, setMaxDays] = useState(14);
  const [graceHours, setGraceHours] = useState(48);
  const [reason, setReason] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const openOverrideEditor = (client: CrmClientRecord) => {
    const effective = resolveEffectiveInstallmentTerms(
      installmentSettings,
      client.lockOverride
    );
    setEditingClient(client);
    setOverrideEnabled(client.lockOverride?.enabled ?? true);
    setDepositPct(effective.depositPct);
    setMinDays(effective.minDays);
    setMaxDays(effective.maxDays);
    setGraceHours(effective.graceHours);
    setReason(
      client.lockOverride?.reason ?? 'Approved account-level Lock & Pay window adjustment'
    );
  };

  const handleSaveOverride = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient) return;
    if (!overrideEnabled) {
      updateClientLockOverride(editingClient.id, null);
      setToast(`${editingClient.fullName} reverted to global Lock & Pay defaults.`);
    } else {
      updateClientLockOverride(editingClient.id, {
        enabled: true,
        depositPct,
        minDays,
        maxDays: Math.max(minDays, maxDays),
        graceHours,
        reason: reason.trim() || 'Admin CRM account override',
      });
      setToast(
        `Saved custom Lock & Pay for ${editingClient.fullName}: ${depositPct}% upfront, ${minDays}–${Math.max(
          minDays,
          maxDays
        )} days.`
      );
    }
    setEditingClient(null);
  };

  const filteredClients = clients.filter((c) => {
    const matchesSearch =
      c.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.state.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesTier = tierFilter === 'all' || c.trustTier === tierFilter;
    return matchesSearch && matchesTier;
  });

  const filteredVendors = vendors.filter(
    (v) =>
      v.businessName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      v.ownerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      v.state.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const pendingApplicationsCount = applications.filter(
    (a) => a.status === 'pending_review' || a.status === 'needs_info'
  ).length;

  const filteredApplications = applications.filter(
    (a) =>
      a.businessOrFarmName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.applicantName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.state.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.roleType.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface p-4 shadow-soft">
        <div className="inline-flex rounded-xl border border-line bg-bg p-1">
          <button
            type="button"
            onClick={() => setActiveTab('clients')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'clients' ? 'bg-brand text-white' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Clients ({isSupabaseConfigured ? liveTotalClients : clients.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vendors')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'vendors' ? 'bg-brand text-white' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Store className="h-3.5 w-3.5" />
            Vendors ({vendors.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('riders')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'riders' ? 'bg-brand text-white' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            Riders ({riders.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('applications')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              activeTab === 'applications' ? 'bg-brand text-white' : 'text-ink-muted hover:text-ink'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Applications ({pendingApplicationsCount})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search name, state, or email..."
              className="rounded-xl border border-line bg-bg py-2 pl-9 pr-3 text-sm text-ink"
            />
          </div>

          {activeTab === 'clients' && isSupabaseConfigured ? (
            <>
              <select
                aria-label="Filter clients by account type"
                value={accountTypeFilter}
                onChange={(e) => setAccountTypeFilter(e.target.value)}
                className="rounded-xl border border-line bg-bg px-3 py-2 text-sm text-ink"
              >
                <option value="all">All Account Types</option>
                <option value="individual">Individual</option>
                <option value="restaurant">Restaurant B2B</option>
                <option value="trader">Trader</option>
                <option value="farmer">Farmer</option>
              </select>
              <select
                aria-label="Filter clients by KYC status"
                value={kycFilter}
                onChange={(e) => setKycFilter(e.target.value)}
                className="rounded-xl border border-line bg-bg px-3 py-2 text-sm text-ink"
              >
                <option value="all">All KYC Statuses</option>
                <option value="verified">KYC Verified</option>
                <option value="pending_review">KYC Pending</option>
                <option value="unverified">Unverified</option>
                <option value="rejected">KYC Rejected</option>
              </select>
            </>
          ) : activeTab === 'clients' ? (
            <select
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as 'all' | ClientTrustTier)}
              className="rounded-xl border border-line bg-bg px-3 py-2 text-sm text-ink"
            >
              <option value="all">All Trust Tiers</option>
              <option value="vip">VIP Buyers</option>
              <option value="standard">Standard</option>
              <option value="watchlist">Watchlist</option>
            </select>
          ) : null}
        </div>
      </div>

      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm font-medium text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toast}
        </div>
      )}

      {activeTab === 'clients' && isSupabaseConfigured && (
        <div className="space-y-4">
          {liveClientsError && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 p-4 text-xs text-danger">
              {liveClientsError.message}
            </div>
          )}

          {loadingLiveClients ? (
            <div className="space-y-3">
              <div className="h-24 animate-pulse rounded-2xl border border-line bg-surface" />
              <div className="h-24 animate-pulse rounded-2xl border border-line bg-surface" />
            </div>
          ) : liveClientRows.length === 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-8 text-center text-xs text-ink-muted">
              No client accounts match your current search or filter.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span>
                  Showing {(clientPage - 1) * CLIENT_PAGE_SIZE + 1} to{' '}
                  {Math.min(clientPage * CLIENT_PAGE_SIZE, liveTotalClients)} of{' '}
                  <strong className="text-ink">{liveTotalClients.toLocaleString()}</strong> accounts
                  {fetchingLiveClients ? ' (updating...)' : ''}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={clientPage <= 1}
                    onClick={() => setClientPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:border-brand disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Prev
                  </button>
                  <span className="font-medium text-ink">
                    Page {clientPage} / {totalClientPages}
                  </span>
                  <button
                    type="button"
                    disabled={clientPage >= totalClientPages}
                    onClick={() => setClientPage((p) => Math.min(totalClientPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:border-brand disabled:opacity-40"
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {liveClientRows.map((client) => (
                <div
                  key={client.id}
                  className="rounded-2xl border border-line bg-surface p-5 shadow-soft"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-ink">
                          {client.full_name}
                          {client.business_name ? ` (${client.business_name})` : ''}
                        </h3>
                        <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-brand">
                          {client.account_type}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                            client.kyc_status === 'verified'
                              ? 'bg-success/15 text-success'
                              : client.kyc_status === 'pending_review'
                                ? 'bg-accent/15 text-accent'
                                : client.kyc_status === 'rejected'
                                  ? 'bg-danger/10 text-danger'
                                  : 'bg-surface-alt text-ink-muted'
                          }`}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          KYC: {client.kyc_status.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-ink-muted">
                        {client.email || 'No email'}
                        {client.phone ? ` · ${client.phone}` : ''} · {client.default_city ? `${client.default_city}, ` : ''}
                        {client.default_state}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {client.cac_document_url && (
                        <a
                          href={client.cac_document_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-brand"
                        >
                          CAC Doc <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {client.passport_photo_url && (
                        <a
                          href={client.passport_photo_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-brand"
                        >
                          Passport <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <Link
                        to={`/admin/messages?audience=direct&recipientId=${encodeURIComponent(
                          client.id
                        )}&recipientLabel=${encodeURIComponent(
                          client.full_name
                        )}&recipientEmail=${encodeURIComponent(client.email)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand/10"
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        Message
                      </Link>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-3 border-t border-line pt-4 text-xs sm:grid-cols-4">
                    <div>
                      <p className="text-ink-muted">Lifetime Spend</p>
                      <p className="mt-0.5 font-semibold text-ink tabular-naira">
                        {formatNairaFromKobo(client.lifetime_spend_kobo)} ({client.total_orders} orders)
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-muted">CAC / NIN Ref</p>
                      <p className="mt-0.5 font-mono font-semibold text-ink">
                        {client.cac_or_nin || 'Not submitted'}
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-muted">Default Lock &amp; Pay</p>
                      <p className="mt-0.5 font-semibold text-ink">
                        {installmentSettings.defaultDepositPct}% deposit ·{' '}
                        {installmentSettings.defaultWindowMinDays}-{installmentSettings.defaultWindowMaxDays} days
                      </p>
                    </div>
                    <div>
                      <p className="text-ink-muted">Joined</p>
                      <p className="mt-0.5 font-semibold text-ink">
                        {new Date(client.created_at).toLocaleDateString('en-NG')}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {activeTab === 'clients' && !isSupabaseConfigured && (
        <div className="space-y-4">
          {filteredClients.map((client) => {
            const effective = resolveEffectiveInstallmentTerms(
              installmentSettings,
              client.lockOverride
            );
            return (
              <div
                key={client.id}
                className="rounded-2xl border border-line bg-surface p-5 shadow-soft"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-ink">{client.fullName}</h3>
                      {client.accountType === 'restaurant' && (
                        <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-brand">
                          Restaurant B2B
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                          client.trustTier === 'vip'
                            ? 'bg-brand/10 text-brand'
                            : client.trustTier === 'watchlist'
                            ? 'bg-danger/10 text-danger'
                            : 'bg-surface-alt text-ink-muted'
                        }`}
                      >
                        {client.trustTier}
                      </span>
                      {effective.isCustomOverride && (
                        <span className="rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                          Custom Lock &amp; Pay Active
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {client.email} · {client.phone} · {client.state} · Last active{' '}
                      {client.lastActiveAt}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Trust tier for ${client.fullName}`}
                      value={client.trustTier}
                      onChange={(e) =>
                        updateClientTrustTier(client.id, e.target.value as ClientTrustTier)
                      }
                      className="rounded-lg border border-line bg-bg px-2.5 py-1.5 text-xs font-medium text-ink"
                    >
                      <option value="vip">VIP Tier</option>
                      <option value="standard">Standard Tier</option>
                      <option value="watchlist">Watchlist</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => openOverrideEditor(client)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-3 py-1.5 text-xs font-semibold text-brand hover:bg-brand/10"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Edit Lock &amp; Pay
                    </button>

                    <Link
                      to={`/admin/messages?audience=direct&recipient=${encodeURIComponent(
                        client.fullName
                      )}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-bg px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-alt"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      Message
                    </Link>
                  </div>
                </div>

                <div className="mt-4 grid gap-3 border-t border-line pt-4 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-ink-muted">Lifetime Pantry Spend</p>
                    <p className="mt-0.5 font-semibold text-ink tabular-naira">
                      {formatNairaFromKobo(client.lifetimeSpendKobo)} ({client.totalOrders} orders)
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Active Locked Balance</p>
                    <p className="mt-0.5 font-semibold text-ink tabular-naira">
                      {formatNairaFromKobo(client.activeLockBalanceKobo)}
                    </p>
                  </div>
                  <div>
                    <p className="text-ink-muted">Effective Lock &amp; Pay Terms</p>
                    <p className="mt-0.5 font-semibold text-ink">
                      {effective.depositPct}% deposit · {effective.minDays}–{effective.maxDays} days
                    </p>
                  </div>
                  <div className="flex items-center justify-between sm:block">
                    <p className="text-ink-muted">Marketing &amp; B2B Fee</p>
                    <button
                      type="button"
                      onClick={() => toggleClientSubscription(client.id)}
                      className={`mt-0.5 rounded-full px-2.5 py-0.5 font-semibold ${
                        client.isSubscribed
                          ? 'bg-success/15 text-success'
                          : 'bg-surface-alt text-ink-muted'
                      }`}
                    >
                      {client.isSubscribed ? 'Subscribed' : 'Unsubscribed'}
                    </button>
                  </div>
                </div>

                {client.accountType === 'restaurant' && (() => {
                  const effectiveFee = resolveEffectiveCommissionPct(
                    'restaurant',
                    platformSettings,
                    client.customCommissionPct
                  );
                  const draftVal =
                    clientFeeDrafts[client.id] ?? String(effectiveFee.commissionPct);
                  return (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-bg px-3.5 py-2.5 text-xs">
                      <span className="text-ink-muted">
                        Restaurant B2B Service Fee:{' '}
                        <strong className="text-ink">{effectiveFee.commissionPct}%</strong>
                        {effectiveFee.isCustomOverride ? ' (Custom override)' : ' (Role default)'}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          max={50}
                          aria-label={`B2B fee percentage for ${client.fullName}`}
                          value={draftVal}
                          onChange={(e) =>
                            setClientFeeDrafts((prev) => ({
                              ...prev,
                              [client.id]: e.target.value,
                            }))
                          }
                          className="w-20 rounded-lg border border-line bg-surface px-2 py-1 text-xs text-ink"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            updateClientCommission(client.id, Number(draftVal));
                            setToast(
                              `Updated B2B service fee for ${client.fullName} to ${Number(draftVal)}%.`
                            );
                          }}
                          className="rounded-lg bg-brand px-2.5 py-1 font-semibold text-white hover:bg-brand-hover"
                        >
                          Save Fee
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      {activeTab === 'vendors' && (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredVendors.map((vendor) => (
            <div
              key={vendor.id}
              className="rounded-2xl border border-line bg-surface p-5 shadow-soft"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-ink">{vendor.businessName}</h3>
                    <span className="rounded-full bg-surface-alt px-2 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                      {vendor.supplierType ?? 'trader'}
                    </span>
                  </div>
                  <p className="text-xs text-ink-muted">
                    {vendor.ownerName} · {vendor.state} · {vendor.email}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                    vendor.status === 'approved'
                      ? 'bg-success/15 text-success'
                      : vendor.status === 'warning'
                      ? 'bg-accent/15 text-accent'
                      : 'bg-danger/15 text-danger'
                  }`}
                >
                  {vendor.status}
                </span>
              </div>

              <div className="mt-4 grid grid-cols-4 gap-2 rounded-xl bg-bg p-3 text-center text-xs">
                <div>
                  <p className="text-ink-muted">Neatness</p>
                  <p className="font-semibold text-ink">{vendor.neatnessScore.toFixed(1)}</p>
                </div>
                <div>
                  <p className="text-ink-muted">Timely</p>
                  <p className="font-semibold text-ink">{vendor.timelyScore.toFixed(1)}</p>
                </div>
                <div>
                  <p className="text-ink-muted">Packaging</p>
                  <p className="font-semibold text-ink">{vendor.packagingScore.toFixed(1)}</p>
                </div>
                <div>
                  <p className="text-ink-muted">Quality</p>
                  <p className="font-semibold text-ink">{vendor.qualityScore.toFixed(1)}</p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
                <span className="text-ink-muted">
                  Score {vendor.overallScore.toFixed(2)}/5.0 · Rate {vendor.commissionPct}%
                  {vendor.isCustomCommission ? ' (Custom)' : ''}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-2 py-1">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={50}
                      aria-label={`Commission percentage for ${vendor.businessName}`}
                      value={
                        vendorCommissionDrafts[vendor.id] ?? String(vendor.commissionPct)
                      }
                      onChange={(e) =>
                        setVendorCommissionDrafts((prev) => ({
                          ...prev,
                          [vendor.id]: e.target.value,
                        }))
                      }
                      className="w-14 bg-transparent text-xs font-semibold text-ink focus:outline-none"
                    />
                    <span className="text-ink-muted">%</span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextRate = Number(
                          vendorCommissionDrafts[vendor.id] ?? vendor.commissionPct
                        );
                        updateVendorCommission(vendor.id, nextRate);
                        setToast(
                          `Updated ${vendor.businessName} commission to ${nextRate}%.`
                        );
                      }}
                      className="ml-1 rounded bg-brand px-2 py-0.5 font-semibold text-white hover:bg-brand-hover"
                    >
                      Save %
                    </button>
                  </div>
                  <Link
                    to={`/store/${vendor.slug}`}
                    className="rounded-lg border border-line px-2.5 py-1.5 font-medium text-ink hover:bg-surface-alt"
                  >
                    Storefront
                  </Link>
                  <Link
                    to={`/admin/messages?audience=vendor&recipient=${encodeURIComponent(
                      vendor.businessName
                    )}`}
                    className="rounded-lg border border-line px-2.5 py-1.5 font-medium text-ink hover:bg-surface-alt"
                  >
                    Message
                  </Link>
                  <select
                    aria-label={`Vendor status for ${vendor.businessName}`}
                    value={vendor.status}
                    onChange={(e) => {
                      const nextStatus = e.target.value as typeof vendor.status;
                      updateVendorStatus(
                        vendor.id,
                        nextStatus,
                        `Admin CRM status change via directory`
                      );
                      setToast(`Updated ${vendor.businessName} to ${nextStatus}.`);
                    }}
                    className="rounded-lg border border-line bg-bg px-2.5 py-1.5 font-semibold text-ink"
                  >
                    <option value="approved">Approved</option>
                    <option value="warning">Warning</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'riders' && (
        <div className="grid gap-4 md:grid-cols-2">
          {riders.map((rider) => (
            <div
              key={rider.id}
              className="rounded-2xl border border-line bg-surface p-5 shadow-soft"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-ink">{rider.fullName}</h3>
                  <p className="text-xs text-ink-muted">
                    {rider.vehicleType.toUpperCase()} · {rider.plateNumber} · {rider.zoneName}
                  </p>
                </div>
                <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-xs font-semibold text-brand">
                  {rider.overallScore.toFixed(2)} / 5.0
                </span>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                <span>
                  {rider.isGiftEligible ? 'Gift-Drop Cleared' : 'Standard Parcels'} ·{' '}
                  {rider.activeStrikes} strikes
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    to={`/admin/messages?audience=rider&recipient=${encodeURIComponent(
                      rider.fullName
                    )}`}
                    className="rounded-lg border border-line px-2.5 py-1.5 font-medium text-ink hover:bg-surface-alt"
                  >
                    Message Rider
                  </Link>
                  <Link
                    to="/admin/logistics"
                    className="rounded-lg bg-brand/10 px-2.5 py-1.5 font-semibold text-brand hover:bg-brand/15"
                  >
                    Manage Queries
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'applications' && (
        <div className="space-y-4">
          {filteredApplications.map((app) => (
            <div
              key={app.id}
              className="rounded-2xl border border-line bg-surface p-5 shadow-soft"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-semibold text-ink">
                      {app.businessOrFarmName}
                    </h3>
                    <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-brand">
                      {app.roleType}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                        app.status === 'approved'
                          ? 'bg-success/15 text-success'
                          : app.status === 'rejected'
                          ? 'bg-danger/15 text-danger'
                          : app.status === 'needs_info'
                          ? 'bg-accent/15 text-accent'
                          : 'bg-surface-alt text-ink'
                      }`}
                    >
                      {app.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    Applicant: {app.applicantName} · {app.email} · {app.phone} · {app.state} (
                    {app.lgaOrMarket}) · {app.createdAt}
                  </p>
                </div>

                <span className="rounded-lg border border-line bg-bg px-3 py-1.5 text-xs font-medium text-ink">
                  ID / CAC: {app.idOrCacRef || 'Pending check'}
                </span>
              </div>

              <div className="mt-4 grid gap-3 border-t border-line pt-4 text-xs sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <p className="text-ink-muted">Primary Foodstuff &amp; Scale Status</p>
                  <p className="mt-0.5 font-medium text-ink">{app.primaryItems}</p>
                  <p className="mt-0.5 text-ink-muted">
                    {app.hasDigitalScale
                      ? 'Digital kg scale & packing photos confirmed'
                      : 'Buyer / bulk procurement role'}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Schedule &amp; Handoff</p>
                  <p className="mt-0.5 font-medium text-ink">{app.cycleOrVolume}</p>
                  <p className="mt-0.5 text-ink-muted">
                    {app.fulfillmentMode.replace(/_/g, ' ')}
                  </p>
                </div>
                <div>
                  <p className="text-ink-muted">Payout / Storefront Slug</p>
                  <p className="mt-0.5 font-medium text-ink">
                    {app.payoutBankName ? `${app.payoutBankName} (${app.payoutAccountNumber})` : 'N/A'}
                  </p>
                  <p className="mt-0.5 text-brand font-medium">/store/{app.proposedSlug}</p>
                </div>
              </div>

              {app.status === 'pending_review' || app.status === 'needs_info' ? (() => {
                const roleDefaultPct = resolveEffectiveCommissionPct(
                  app.roleType,
                  platformSettings
                ).commissionPct;
                const feeDraft = appCommissions[app.id] ?? String(roleDefaultPct);
                return (
                <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-line pt-4">
                  <label className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-bg px-3 py-1.5 text-xs">
                    <span className="font-medium text-ink-muted">
                      {app.roleType === 'restaurant' ? 'Fee %' : 'Commission %'}
                    </span>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={50}
                      aria-label={`Approved rate for ${app.businessOrFarmName}`}
                      value={feeDraft}
                      onChange={(e) =>
                        setAppCommissions((prev) => ({
                          ...prev,
                          [app.id]: e.target.value,
                        }))
                      }
                      className="w-16 bg-transparent font-semibold text-ink focus:outline-none"
                    />
                  </label>
                  <input
                    type="text"
                    value={reviewNotes[app.id] ?? ''}
                    onChange={(e) =>
                      setReviewNotes((prev) => ({ ...prev, [app.id]: e.target.value }))
                    }
                    placeholder="Optional verification note or request for documents..."
                    className="min-w-[200px] flex-1 rounded-xl border border-line bg-bg px-3 py-2 text-xs text-ink"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const rate = Number(feeDraft);
                      reviewOnboardingApplication(
                        app.id,
                        'approved',
                        reviewNotes[app.id] ?? '',
                        rate
                      );
                      setToast(
                        `Approved ${app.businessOrFarmName} (${app.roleType}) at ${rate}%. Directory & alert updated.`
                      );
                    }}
                    className="rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
                  >
                    Approve &amp; Activate
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      reviewOnboardingApplication(
                        app.id,
                        'needs_info',
                        reviewNotes[app.id] ?? 'Please upload scale / market stall verification.'
                      );
                      setToast(`Requested additional verification from ${app.businessOrFarmName}.`);
                    }}
                    className="rounded-xl border border-line bg-bg px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-alt"
                  >
                    Request Info
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      reviewOnboardingApplication(
                        app.id,
                        'rejected',
                        reviewNotes[app.id] ?? 'Application did not pass hygiene/ID checks.'
                      );
                      setToast(`Declined onboarding for ${app.businessOrFarmName}.`);
                    }}
                    className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2 text-xs font-semibold text-danger hover:bg-danger/15"
                  >
                    Reject
                  </button>
                </div>
                );
              })() : (
                (app.reviewNote || app.approvedCommissionPct !== undefined) && (
                  <p className="mt-3 border-t border-line pt-3 text-xs text-ink-muted">
                    {app.approvedCommissionPct !== undefined
                      ? `Approved Rate: ${app.approvedCommissionPct}% · `
                      : ''}
                    {app.reviewNote ? `Review Note: ${app.reviewNote}` : ''}
                  </p>
                )
              )}
            </div>
          ))}
        </div>
      )}

      {/* Per-Client Lock & Pay Override Modal */}
      {editingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-lift">
            <h3 className="text-lg font-semibold text-ink">
              Per-Client Lock &amp; Pay Policy - {editingClient.fullName}
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              Global default is {installmentSettings.defaultDepositPct}% deposit /{' '}
              {installmentSettings.defaultWindowMinDays}–{installmentSettings.defaultWindowMaxDays}{' '}
              days. Override for this specific client below.
            </p>

            <form onSubmit={handleSaveOverride} className="mt-5 space-y-4 text-sm">
              <label className="flex items-center gap-2.5 font-medium text-ink">
                <input
                  type="checkbox"
                  checked={overrideEnabled}
                  onChange={(e) => setOverrideEnabled(e.target.checked)}
                />
                Enable custom terms for this client (uncheck to revert to global defaults)
              </label>

              {overrideEnabled && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-xs font-medium text-ink-muted">Deposit (%)</span>
                    <input
                      type="number"
                      min={10}
                      max={95}
                      value={depositPct}
                      onChange={(e) => setDepositPct(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-ink-muted">Grace Hours</span>
                    <input
                      type="number"
                      min={0}
                      max={168}
                      value={graceHours}
                      onChange={(e) => setGraceHours(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-ink-muted">Min Days</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={minDays}
                      onChange={(e) => setMinDays(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                    />
                  </label>

                  <label className="block">
                    <span className="text-xs font-medium text-ink-muted">Max Days</span>
                    <input
                      type="number"
                      min={minDays}
                      max={60}
                      value={maxDays}
                      onChange={(e) => setMaxDays(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="text-xs font-medium text-ink-muted">
                      Audit Reason (recorded automatically)
                    </span>
                    <input
                      type="text"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      required
                      className="mt-1 w-full rounded-xl border border-line bg-bg px-3 py-2 text-ink"
                    />
                  </label>
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="rounded-xl border border-line px-4 py-2 text-xs font-semibold text-ink hover:bg-surface-alt"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
                >
                  Save Client Terms
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
