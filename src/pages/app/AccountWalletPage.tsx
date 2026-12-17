import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Gift,
  Headphones,
  LogOut,
  MapPin,
  Navigation,
  Package,
  Pencil,
  RotateCcw,
  Settings,
  Share2,
  ShieldCheck,
  Store,
  Truck,
  Upload,
  XCircle,
} from 'lucide-react';
import { formatNairaFromKobo, formatWeightFromGrams } from '../../lib/money.ts';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import {
  isValidDeliveryAddress,
  loadSavedDeliveryAddress,
  saveDeliveryAddress,
  type SavedDeliveryAddress,
} from '../../lib/address.ts';
import { uploadBesideMallFile } from '../../lib/storage.ts';
import { BusinessKycCard } from '../../components/account/BusinessKycCard.tsx';
import { ClientSupportDesk } from '../../components/account/ClientSupportDesk.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useCart } from '../../context/CartContext.tsx';
import {
  useBuyerCancelUnpaidOrder,
  useMyOrders,
  useOrdersRealtimeSync,
  useSubmitBankTransferProof,
  type BuyerOrderRow,
} from '../../hooks/useOrders.ts';
import {
  useCustomerAnalytics,
  useFetchReorderItems,
  useOrderLiveTracking,
} from '../../hooks/useAnalytics.ts';
import { useApplyReferralCode, useMyReferralCode } from '../../hooks/useGrowth.ts';
import { useCreatePayForMeRequest } from '../../hooks/useCommerceFlows.ts';
import { useMyPortalAccess } from '../../hooks/usePortalAccess.ts';

const TIMELINE_STEPS = [
  { key: 'placed', label: 'Placed' },
  { key: 'verified', label: 'Paid' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'delivered', label: 'Delivered' },
];

function getStepIndex(status: string): number {
  switch (status) {
    case 'awaiting_payment':
    case 'awaiting_verification':
      return 0;
    case 'deposit_paid':
    case 'pool_waiting':
    case 'paid':
    case 'ready_for_prep':
      return 1;
    case 'vendor_accepted':
      return 2;
    case 'preparing':
    case 'ready_for_pickup':
    case 'rider_assigned':
    case 'picked_up':
    case 'in_transit':
      return 3;
    case 'delivered':
    case 'completed':
      return 4;
    default:
      return -1;
  }
}

export const AccountWalletPage: React.FC = () => {
  const { selectedState, setSelectedState, bankAccounts, platformSettings } = useSettings();
  const { user, signOut } = useAuth();
  const location = useLocation();
  const { data: portalAccess } = useMyPortalAccess(user?.id);
  const { addItem, setDrawerOpen } = useCart();

  type AccountTab = 'orders' | 'settings' | 'support';
  const resolveTabFromHash = (hash: string): AccountTab => {
    const clean = hash.replace('#', '').toLowerCase();
    if (clean === 'support') return 'support';
    if (clean === 'kyc' || clean === 'settings' || clean === 'address') return 'settings';
    return 'orders';
  };
  const [activeTab, setActiveTab] = useState<AccountTab>(() => resolveTabFromHash(location.hash));

  useEffect(() => {
    setActiveTab(resolveTabFromHash(location.hash));
  }, [location.hash]);

  useOrdersRealtimeSync(Boolean(user));
  const { data: orders = [], isLoading: loadingOrders, error: ordersError } = useMyOrders(
    Boolean(user)
  );
  const { data: customerStats } = useCustomerAnalytics(Boolean(user));
  const submitProof = useSubmitBankTransferProof();
  const cancelOrder = useBuyerCancelUnpaidOrder();
  const fetchReorder = useFetchReorderItems();
  const createPayForMe = useCreatePayForMeRequest();
  const [pfmLinks, setPfmLinks] = useState<Record<string, string>>({});
  const [copiedPfmOrderId, setCopiedPfmOrderId] = useState<string | null>(null);

  const [trackingOrderId, setTrackingOrderId] = useState<string | null>(null);
  const { data: liveTrack } = useOrderLiveTracking(trackingOrderId);
  const { data: myReferral } = useMyReferralCode(
    Boolean(user && platformSettings.referralProgramEnabled)
  );
  const applyReferral = useApplyReferralCode();
  const [refInput, setRefInput] = useState('');
  const [refNotice, setRefNotice] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  const [addressForm, setAddressForm] = useState<SavedDeliveryAddress>({
    fullName: '',
    phone: '',
    state: selectedState || 'Lagos',
    city: '',
    streetAddress: '',
  });
  const [savingAddress, setSavingAddress] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);

  // Inline Bank Transfer proof submission state per order
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [senderName, setSenderName] = useState('');
  const [senderBank, setSenderBank] = useState('');
  const [bankSessionId, setBankSessionId] = useState('');
  const [bankAccountId, setBankAccountId] = useState('');
  const [receiptPath, setReceiptPath] = useState('');
  const [receiptName, setReceiptName] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [orderNotice, setOrderNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeBanks = bankAccounts.filter((b) => b.isActive);

  useEffect(() => {
    if (!bankAccountId && activeBanks[0]) {
      setBankAccountId(activeBanks[0].id);
    }
  }, [activeBanks, bankAccountId]);

  useEffect(() => {
    let active = true;
    async function hydrateDefaultAddress() {
      const saved = await loadSavedDeliveryAddress(user?.id);
      if (!active || !saved) return;
      setAddressForm(saved);
    }
    void hydrateDefaultAddress();
    return () => {
      active = false;
    };
  }, [user?.id]);

  const handleSaveDefaultAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidDeliveryAddress(addressForm)) {
      setAddressNotice('Please complete full name, phone, state, city/LGA, and street address.');
      return;
    }
    setSavingAddress(true);
    setAddressNotice(null);
    const res = await saveDeliveryAddress(addressForm, user?.id);
    setSelectedState(addressForm.state);
    setSavingAddress(false);
    setEditingAddress(false);
    setAddressNotice(
      res.ok
        ? 'Default delivery address saved. Future checkouts will pre-fill it for quick confirmation.'
        : `Saved locally (${res.error ?? 'sign in to sync across devices'}).`
    );
  };

  const handleReceiptChange = async (orderNumber: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingReceipt(true);
    setOrderNotice(null);
    const res = await uploadBesideMallFile('payment-receipts', orderNumber, file);
    if (res.ok && res.path) {
      setReceiptPath(res.path);
      setReceiptName(file.name);
    } else {
      setOrderNotice({ type: 'err', text: res.error || 'Receipt upload failed.' });
    }
    setUploadingReceipt(false);
    e.target.value = '';
  };

  const handleOrderProofSubmit = async (ord: BuyerOrderRow, e: React.FormEvent) => {
    e.preventDefault();
    setOrderNotice(null);
    if (!receiptPath) {
      setOrderNotice({ type: 'err', text: 'Please upload your bank transfer receipt image/PDF.' });
      return;
    }

    try {
      await submitProof.mutateAsync({
        orderId: ord.id,
        bankAccountId: bankAccountId || null,
        senderName: senderName.trim() || addressForm.fullName || 'BesideMall Customer',
        senderBank,
        bankSessionId,
        receiptPath,
        paymentStage:
          ord.order_mode === 'lock_pay'
            ? ord.status === 'deposit_paid'
              ? 'balance'
              : 'deposit'
            : 'full',
      });
      setOrderNotice({
        type: 'ok',
        text: `Transfer proof (${bankSessionId}) submitted for ${ord.order_number}. Finance will verify shortly.`,
      });
      setPayingOrderId(null);
      setBankSessionId('');
      setReceiptPath('');
      setReceiptName(null);
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit transfer proof.',
      });
    }
  };

  const handleCancelOrder = async (ord: BuyerOrderRow) => {
    setOrderNotice(null);
    try {
      await cancelOrder.mutateAsync(ord.id);
      setOrderNotice({
        type: 'ok',
        text: `Order ${ord.order_number} cancelled and reserved stock released.`,
      });
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to cancel order.',
      });
    }
  };

  const handleReorder = async (ord: BuyerOrderRow) => {
    setOrderNotice(null);
    try {
      const reorderItems = await fetchReorder.mutateAsync(ord.id);
      if (reorderItems.length === 0) {
        setOrderNotice({
          type: 'err',
          text: 'Items from this order are currently out of stock or unpublished.',
        });
        return;
      }
      for (const item of reorderItems) {
        addItem({
          key: `${item.product_id}-${item.variant_id}-solo`,
          productId: item.product_id,
          variantId: item.variant_id,
          title: item.title,
          variantLabel: item.variant_label,
          mode: 'solo',
          qty: Math.min(item.qty, item.available_stock),
          unitPriceKobo: item.unit_price_kobo,
          weightGrams: item.weight_grams,
        });
      }
      setDrawerOpen(true);
    } catch (err) {
      setOrderNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load reorder items.',
      });
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">My Orders &amp; Delivery Profile</h1>
          <p className="mt-1 text-sm text-ink-muted">
            {user
              ? `Signed in as ${user.email}`
              : 'Track live order status, submit bank transfer proofs, and manage your delivery address.'}
          </p>
        </div>

        {user ? (
          <div className="flex flex-wrap items-center gap-2">
            {portalAccess?.canAccessAdmin && (
              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 rounded-brand bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-hover"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Admin Portal
              </Link>
            )}
            {portalAccess?.isVendor && (
              <Link
                to="/vendor"
                className="inline-flex items-center gap-1.5 rounded-brand border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-soft"
              >
                <Store className="h-3.5 w-3.5 text-brand" />
                Vendor Portal
              </Link>
            )}
            {portalAccess?.isRider && (
              <Link
                to="/rider"
                className="inline-flex items-center gap-1.5 rounded-brand border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-soft"
              >
                <Truck className="h-3.5 w-3.5 text-brand" />
                Rider Portal
              </Link>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('support')}
              className="inline-flex items-center gap-1.5 rounded-brand border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:border-brand"
            >
              <Headphones className="h-3.5 w-3.5 text-brand" />
              Help &amp; Support
            </button>
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-1.5 rounded-brand border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink-muted hover:border-danger/40 hover:text-danger"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        ) : (
          <Link
            to="/auth?next=%2Faccount"
            className="inline-flex items-center rounded-brand bg-brand px-4 py-2 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
          >
            Sign In to View Orders
          </Link>
        )}
      </div>

      {user && customerStats && (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-line bg-surface p-3.5 text-xs">
            <span className="text-ink-muted">Spend This Month</span>
            <p className="tabular-naira mt-1 text-base font-bold text-brand">
              {formatNairaFromKobo(customerStats.spend_this_month_kobo)}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 text-xs">
            <span className="text-ink-muted">Lifetime Spend</span>
            <p className="tabular-naira mt-1 text-base font-bold text-ink">
              {formatNairaFromKobo(customerStats.lifetime_spend_kobo)}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 text-xs">
            <span className="text-ink-muted">Active Orders</span>
            <p className="tabular-naira mt-1 text-base font-bold text-ink">
              {customerStats.active_orders}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-surface p-3.5 text-xs">
            <span className="text-ink-muted">Delivered Orders</span>
            <p className="tabular-naira mt-1 text-base font-bold text-emerald">
              {customerStats.delivered_orders}
            </p>
          </div>
        </div>
      )}

      {/* Clean Account Section Tabs (Orders | Profile & Settings | Help & Support) */}
      <div className="mt-6 flex flex-wrap items-center gap-2 border-b border-line pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('orders')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'orders'
              ? 'bg-brand text-white shadow-sm'
              : 'border border-line bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          <Package className="h-3.5 w-3.5" />
          Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'settings'
              ? 'bg-brand text-white shadow-sm'
              : 'border border-line bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          Profile &amp; Settings
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('support')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            activeTab === 'support'
              ? 'bg-brand text-white shadow-sm'
              : 'border border-line bg-surface text-ink-muted hover:text-ink'
          }`}
        >
          <Headphones className="h-3.5 w-3.5" />
          Help &amp; Support
        </button>
      </div>

      {/* TAB 2: Profile & Settings (Address, Wallet, KYC, Referrals) */}
      {activeTab === 'settings' && (
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {/* Default Delivery Address Card (Compact summary once saved, expandable via Edit) */}
          <div className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MapPin className="h-4 w-4 text-brand" />
                <h2 className="text-sm font-bold text-ink">Default Delivery Address</h2>
              </div>
              {isValidDeliveryAddress(addressForm) && !editingAddress && (
                <button
                  type="button"
                  onClick={() => setEditingAddress(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-2.5 py-1 text-xs font-semibold text-ink hover:border-brand"
                >
                  <Pencil className="h-3 w-3 text-brand" />
                  Edit
                </button>
              )}
            </div>

            {isValidDeliveryAddress(addressForm) && !editingAddress ? (
              <div className="rounded-xl border border-line bg-bg p-3.5 leading-relaxed">
                <p className="font-semibold text-ink">{addressForm.fullName}</p>
                <p className="text-ink-muted">{addressForm.phone}</p>
                <p className="mt-1 text-ink">
                  {addressForm.streetAddress}, {addressForm.city}, {addressForm.state}
                </p>
                <p className="mt-2 text-[11px] text-ink-muted">
                  Pre-filled automatically at checkout. You can also change your delivery address for
                  any order directly during checkout.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSaveDefaultAddress} className="space-y-3">
                <p className="text-ink-muted">
                  Save your regular address here so checkout pulls it automatically for one-tap
                  confirmation.
                </p>

                <input
                  type="text"
                  required
                  value={addressForm.fullName}
                  onChange={(e) =>
                    setAddressForm((prev) => ({ ...prev, fullName: e.target.value }))
                  }
                  placeholder="Recipient full name"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                />
                <input
                  type="tel"
                  required
                  value={addressForm.phone}
                  onChange={(e) => setAddressForm((prev) => ({ ...prev, phone: e.target.value }))}
                  placeholder="Phone number"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                />
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    aria-label="Default delivery state"
                    value={addressForm.state}
                    onChange={(e) =>
                      setAddressForm((prev) => ({ ...prev, state: e.target.value }))
                    }
                    className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                  >
                    {ALL_NIGERIA_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={addressForm.city}
                    onChange={(e) => setAddressForm((prev) => ({ ...prev, city: e.target.value }))}
                    placeholder="City / LGA"
                    className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={addressForm.streetAddress}
                  onChange={(e) =>
                    setAddressForm((prev) => ({ ...prev, streetAddress: e.target.value }))
                  }
                  placeholder="Street address & nearest landmark"
                  className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-xs text-ink"
                />

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    disabled={savingAddress}
                    className="flex-1 rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60"
                  >
                    {savingAddress ? 'Saving Address...' : 'Save Default Address'}
                  </button>
                  {isValidDeliveryAddress(addressForm) && (
                    <button
                      type="button"
                      onClick={() => setEditingAddress(false)}
                      className="rounded-brand border border-line bg-bg px-3.5 py-2.5 text-xs font-semibold text-ink hover:bg-surface-soft"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            )}

            {addressNotice && (
              <p className="rounded-lg bg-surface-soft px-3 py-2 text-[11px] text-ink-muted">
                {addressNotice}
              </p>
            )}
          </div>

          {/* Wallet Card */}
          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                BesideMall Wallet
              </p>
              <span className="rounded-full bg-surface-alt px-2.5 py-0.5 text-[11px] font-semibold text-brand">
                Coming Soon
              </span>
            </div>
            <p className="mt-3 text-lg font-bold text-ink">Wallet Coming Soon</p>
            <p className="mt-2 text-xs leading-relaxed text-ink-muted">
              Direct wallet top-ups are launching soon. Active checkout payments run cleanly via
              direct corporate bank transfer
              {platformSettings.enablePaystack ? ', Paystack' : ''}
              {platformSettings.enableFlutterwave ? ', Flutterwave' : ''}.
            </p>
          </div>

          {/* Buyer Referral Card - only shown when Owner enables the referral program */}
          {user && platformSettings.referralProgramEnabled && myReferral?.enabled !== false && myReferral?.code && (
            <div className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Gift className="h-4 w-4 text-brand" />
                  <h2 className="text-sm font-bold text-ink">Refer Friends &amp; Earn</h2>
                </div>
                <span className="rounded-full bg-surface-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand">
                  {myReferral.total_referrals} joined
                </span>
              </div>
              <p className="text-ink-muted">
                Share your code with family &amp; neighbours. Earn{' '}
                <strong className="text-ink">
                  {formatNairaFromKobo(myReferral.reward_kobo)}
                </strong>{' '}
                credit when their first verified order delivers.
              </p>
              <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-bg px-3 py-2">
                <span className="font-mono text-sm font-bold text-brand">{myReferral.code}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard
                      .writeText(`https://besidemall.com/join?ref=${myReferral.code}`)
                      .catch(() => {});
                    setCopiedRef(true);
                    setTimeout(() => setCopiedRef(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:border-brand"
                >
                  {copiedRef ? <Check className="h-3 w-3 text-emerald" /> : <Copy className="h-3 w-3" />}
                  {copiedRef ? 'Copied' : 'Copy Link'}
                </button>
              </div>
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={refInput}
                  onChange={(e) => setRefInput(e.target.value.toUpperCase())}
                  placeholder="Have a friend's BM-REF code?"
                  className="flex-1 rounded-lg border border-line bg-bg px-2.5 py-1.5 font-mono text-xs text-ink"
                />
                <button
                  type="button"
                  disabled={applyReferral.isPending || !refInput.trim()}
                  onClick={async () => {
                    setRefNotice(null);
                    try {
                      const res = await applyReferral.mutateAsync(refInput.trim());
                      setRefNotice(`Referral code ${res.code_used} linked!`);
                      setRefInput('');
                    } catch (err) {
                      setRefNotice(err instanceof Error ? err.message : 'Unable to apply code.');
                    }
                  }}
                  className="rounded-lg bg-brand px-3 py-1.5 font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                >
                  Redeem
                </button>
              </div>
              {refNotice && <p className="text-[11px] text-ink-muted">{refNotice}</p>}
            </div>
          )}

          {/* Business KYC / KYB Upload & Status (Restaurants, Traders, Farmers) */}
          <BusinessKycCard />
        </div>
      )}

      {/* TAB 1: Live Orders & Transfer Proof Submission */}
      {activeTab === 'orders' && (
        <div className="mt-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-ink">Live Orders ({orders.length})</h2>
            <Link to="/catalog" className="text-xs font-semibold text-brand hover:underline">
              Shop Foodstuff &rarr;
            </Link>
          </div>

          {orderNotice && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
                orderNotice.type === 'ok'
                  ? 'border-emerald/30 bg-emerald-soft text-emerald'
                  : 'border-red-300 bg-red-50 text-red-900'
              }`}
            >
              {orderNotice.type === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{orderNotice.text}</span>
            </div>
          )}

          {!user ? (
            <div className="rounded-2xl border border-line bg-surface p-8 text-center">
              <Package className="mx-auto h-8 w-8 text-ink-muted" />
              <p className="mt-3 text-sm font-semibold text-ink">Sign in to view your orders</p>
              <p className="mt-1 text-xs text-ink-muted">
                Track bank transfer approvals, Lock &amp; Pay balances, and deliveries in real time.
              </p>
              <Link
                to="/auth"
                className="mt-4 inline-flex rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
              >
                Sign In with Email Code
              </Link>
            </div>
          ) : ordersError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
              {ordersError.message}
            </div>
          ) : loadingOrders ? (
            <div className="space-y-3">
              <div className="h-36 animate-pulse rounded-2xl border border-line bg-surface" />
              <div className="h-36 animate-pulse rounded-2xl border border-line bg-surface" />
            </div>
          ) : orders.length === 0 ? (
            <div className="rounded-2xl border border-line bg-surface p-8 text-center">
              <p className="text-sm font-semibold text-ink">No orders placed yet</p>
              <p className="mt-1 text-xs text-ink-muted">
                Browse verified Nigerian foodstuff vendors and check out cleanly via bank transfer.
              </p>
              <Link
                to="/catalog"
                className="mt-4 inline-flex rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
              >
                Explore Foodstuff Aisle
              </Link>
            </div>
          ) : (
            orders.map((ord) => {
              const balanceKobo = Math.max(0, ord.total_kobo - ord.paid_kobo);
              const stepIdx = getStepIndex(ord.status);
              const canSubmitProof =
                platformSettings.enableBankTransfer &&
                (ord.status === 'awaiting_payment' ||
                  (ord.status === 'deposit_paid' && balanceKobo > 0));
              const canCancel = ord.status === 'awaiting_payment' && ord.paid_kobo === 0;
              const isPayingThis = payingOrderId === ord.id;

              return (
                <article
                  key={ord.id}
                  className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-ink">
                          {ord.order_number}
                        </span>
                        <span className="rounded bg-surface-soft px-2 py-0.5 text-[11px] font-semibold capitalize text-brand">
                          {ord.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-ink-muted">
                        Vendor:{' '}
                        <Link
                          to={`/store/${ord.vendor_slug}`}
                          className="font-medium text-ink hover:text-brand"
                        >
                          {ord.vendor_name}
                        </Link>{' '}
                        &middot; Ref:{' '}
                        <span className="font-mono font-semibold text-ink">
                          {ord.payment_reference}
                        </span>
                      </p>
                    </div>

                    <div className="text-right">
                      <p className="tabular-naira text-sm font-bold text-ink">
                        {formatNairaFromKobo(ord.total_kobo)}
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        Paid: {formatNairaFromKobo(ord.paid_kobo)}
                        {balanceKobo > 0 && ` · Due: ${formatNairaFromKobo(balanceKobo)}`}
                      </p>
                    </div>
                  </div>

                  {/* Line Items */}
                  <div className="rounded-lg border border-line bg-bg px-3 py-2">
                    {ord.items.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between py-1 text-[11px]"
                      >
                        <span className="text-ink">
                          {item.qty}x <strong>{item.title}</strong> ({item.variant_label})
                        </span>
                        <span className="tabular-naira font-semibold text-ink">
                          {formatNairaFromKobo(item.line_total_kobo)}
                        </span>
                      </div>
                    ))}
                    <p className="mt-1 border-t border-line pt-1 text-[11px] text-ink-muted">
                      Weight: {formatWeightFromGrams(ord.total_weight_grams)} &middot; Delivery:{' '}
                      {ord.delivery_city}, {ord.delivery_state}
                    </p>
                  </div>

                  {/* Live Status Step Bar */}
                  {stepIdx >= 0 && (
                    <div className="grid grid-cols-5 gap-1.5 pt-1">
                      {TIMELINE_STEPS.map((s, idx) => (
                        <div key={s.key} className="text-center">
                          <div
                            className={`h-1.5 rounded-full ${
                              idx <= stepIdx ? 'bg-brand' : 'bg-surface-soft'
                            }`}
                          />
                          <span
                            className={`mt-1 block text-[10px] font-medium ${
                              idx <= stepIdx ? 'text-ink' : 'text-ink-muted'
                            }`}
                          >
                            {s.label}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Transfer Proofs History */}
                  {ord.proofs.length > 0 && (
                    <div className="space-y-1.5 rounded-lg bg-surface-soft p-2.5 text-[11px]">
                      {ord.proofs.map((pp) => (
                        <div key={pp.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            NIP <strong>{pp.bank_session_id}</strong> ({pp.sender_bank})  - {' '}
                            {formatNairaFromKobo(pp.amount_kobo)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold uppercase ${
                              pp.status === 'approved'
                                ? 'bg-emerald-soft text-emerald'
                                : pp.status === 'rejected'
                                  ? 'bg-red-100 text-red-800'
                                  : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {pp.status}
                          </span>
                          {pp.review_note && (
                            <p className="w-full text-ink-muted">Note: {pp.review_note}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Actions: Transfer Proof, Live Rider Tracking, Reorder, Cancel */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {canSubmitProof && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayingOrderId(isPayingThis ? null : ord.id);
                          setSenderName(addressForm.fullName || '');
                        }}
                        className="rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-brand-ink hover:bg-brand-hover"
                      >
                        {isPayingThis ? 'Close Transfer Form' : 'Submit Bank Transfer Proof'}
                      </button>
                    )}

                    {['rider_assigned', 'picked_up', 'in_transit'].includes(ord.status) && (
                      <button
                        type="button"
                        onClick={() =>
                          setTrackingOrderId((cur) => (cur === ord.id ? null : ord.id))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-brand bg-brand/5 px-3 py-2 text-xs font-semibold text-brand hover:bg-brand/10"
                      >
                        <Navigation className="h-3.5 w-3.5" />
                        {trackingOrderId === ord.id ? 'Hide Rider Map' : 'Track Rider on Map'}
                      </button>
                    )}

                    {['delivered', 'completed', 'cancelled'].includes(ord.status) && (
                      <button
                        type="button"
                        disabled={fetchReorder.isPending}
                        onClick={() => handleReorder(ord)}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-bg px-3 py-2 text-xs font-semibold text-ink hover:border-brand disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Reorder
                      </button>
                    )}

                    {canCancel && (
                      <>
                        <button
                          type="button"
                          disabled={createPayForMe.isPending}
                          onClick={async () => {
                            setOrderNotice(null);
                            try {
                              const res = await createPayForMe.mutateAsync({ orderId: ord.id });
                              setPfmLinks((prev) => ({ ...prev, [ord.id]: res.share_url }));
                            } catch (err) {
                              setOrderNotice({
                                type: 'err',
                                text:
                                  err instanceof Error
                                    ? err.message
                                    : 'Unable to create Pay-for-Me link.',
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-brand/40 bg-emerald-soft/60 px-3 py-2 text-xs font-semibold text-brand hover:bg-emerald-soft disabled:opacity-50"
                        >
                          <Share2 className="h-3.5 w-3.5" /> Ask Someone to Pay
                        </button>

                        <button
                          type="button"
                          disabled={cancelOrder.isPending}
                          onClick={() => handleCancelOrder(ord)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Cancel Unpaid Order
                        </button>
                      </>
                    )}
                  </div>

                  {/* Generated 1-Tap Pay-for-Me Share Box */}
                  {pfmLinks[ord.id] && (
                    <div className="rounded-xl border border-brand/30 bg-emerald-soft/40 p-3 text-xs">
                      <p className="font-semibold text-ink">
                        Share this secure Pay-for-Me link (address &amp; phone stay private):
                      </p>
                      <p className="font-mono-tabular mt-1 truncate rounded border border-line bg-surface px-2.5 py-1.5 text-[11px] text-brand">
                        {pfmLinks[ord.id]}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(pfmLinks[ord.id]).catch(() => {});
                            setCopiedPfmOrderId(ord.id);
                            setTimeout(() => setCopiedPfmOrderId(null), 1800);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 font-semibold text-ink hover:border-brand"
                        >
                          {copiedPfmOrderId === ord.id ? (
                            <Check className="h-3.5 w-3.5 text-emerald" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedPfmOrderId === ord.id ? 'Copied' : 'Copy Link'}
                        </button>
                        <a
                          href={`https://wa.me/?text=${encodeURIComponent(
                            `Hi! Please help settle my BesideMall order ${ord.order_number} (${formatNairaFromKobo(
                              ord.total_kobo
                            )}): ${pfmLinks[ord.id]}`
                          )}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald px-3 py-1.5 font-semibold text-white hover:opacity-90"
                        >
                          <Share2 className="h-3.5 w-3.5" /> Share on WhatsApp
                        </a>
                      </div>
                    </div>
                  )}

                  {/* Live Rider GPS Map Panel (Visible only while order is actively in transit) */}
                  {trackingOrderId === ord.id && liveTrack && (
                    <div className="space-y-2.5 rounded-xl border border-brand/30 bg-bg p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-ink">
                            Rider: {liveTrack.rider_first_name || 'Assigned Rider'} (
                            {liveTrack.vehicle_type?.toUpperCase() || 'DISPATCH'}
                            {liveTrack.plate_number ? ` · ${liveTrack.plate_number}` : ''})
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            {liveTrack.last_ping_at
                              ? `Last GPS update: ${new Date(liveTrack.last_ping_at).toLocaleTimeString()}`
                              : 'Waiting for rider to share first GPS ping...'}
                          </p>
                        </div>
                        {liveTrack.last_lat !== null && liveTrack.last_lng !== null && (
                          <a
                            href={`https://www.google.com/maps?q=${liveTrack.last_lat},${liveTrack.last_lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-md bg-brand px-2.5 py-1.5 text-[11px] font-semibold text-brand-ink hover:bg-brand-hover"
                          >
                            Open Google Maps <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      {liveTrack.last_lat !== null && liveTrack.last_lng !== null ? (
                        <iframe
                          title={`Live rider location for ${ord.order_number}`}
                          src={`https://www.openstreetmap.org/export/embed.html?bbox=${liveTrack.last_lng - 0.01},${liveTrack.last_lat - 0.01},${liveTrack.last_lng + 0.01},${liveTrack.last_lat + 0.01}&layer=mapnik&marker=${liveTrack.last_lat},${liveTrack.last_lng}`}
                          className="h-48 w-full rounded-lg border border-line"
                          loading="lazy"
                        />
                      ) : (
                        <p className="rounded-lg bg-surface p-3 text-[11px] text-ink-muted">
                          Your rider has accepted the order. Live map pin will appear here as soon
                          as they tap Auto-GPS or Ping GPS.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Inline Bank Transfer Proof Form */}
                  {isPayingThis && (
                    <form
                      onSubmit={(e) => handleOrderProofSubmit(ord, e)}
                      className="space-y-2.5 rounded-xl border border-brand/30 bg-bg p-3.5"
                    >
                      <p className="font-semibold text-ink">
                        Transfer {formatNairaFromKobo(balanceKobo)} using narration{' '}
                        <span className="font-mono text-brand">{ord.payment_reference}</span>
                      </p>

                      {activeBanks.length > 0 && (
                        <div className="space-y-1 rounded-lg bg-surface-soft p-2.5">
                          {activeBanks.map((b) => (
                            <div key={b.id}>
                              <strong>{b.bankName}</strong> - {b.accountName} (
                              <span className="font-mono font-bold text-brand">
                                {b.accountNumber}
                              </span>
                              )
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          required
                          value={senderName}
                          onChange={(e) => setSenderName(e.target.value)}
                          placeholder="Sender account name"
                          className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
                        />
                        <input
                          type="text"
                          required
                          value={senderBank}
                          onChange={(e) => setSenderBank(e.target.value)}
                          placeholder="Sender bank"
                          className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
                        />
                      </div>

                      <input
                        type="text"
                        required
                        minLength={6}
                        value={bankSessionId}
                        onChange={(e) => setBankSessionId(e.target.value)}
                        placeholder="NIP Session ID / Transfer Reference"
                        className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink"
                      />

                      <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line-strong bg-surface-soft px-3 py-2.5 font-medium text-ink hover:border-brand">
                        <Upload className="h-3.5 w-3.5 text-brand" />
                        <span>
                          {uploadingReceipt
                            ? 'Uploading...'
                            : receiptName
                              ? `Attached: ${receiptName}`
                              : 'Attach Transfer Receipt (Image / PDF)'}
                        </span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          disabled={uploadingReceipt}
                          onChange={(e) => handleReceiptChange(ord.order_number, e)}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={submitProof.isPending || uploadingReceipt}
                        className="w-full rounded-brand bg-brand px-4 py-2 text-xs font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                      >
                        {submitProof.isPending ? 'Submitting...' : 'Submit Proof'}
                      </button>
                    </form>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}

      {/* TAB 3: Help & Support Desk */}
      {activeTab === 'support' && <ClientSupportDesk />}
    </div>
  );
};
