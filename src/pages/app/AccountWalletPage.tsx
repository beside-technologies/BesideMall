import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { formatNairaFromKobo, formatWeightFromGrams } from '../../lib/money.ts';
import { ALL_NIGERIA_STATES } from '../../lib/catalogData.ts';
import {
  isValidDeliveryAddress,
  loadSavedDeliveryAddress,
  saveDeliveryAddress,
  type SavedDeliveryAddress,
} from '../../lib/address.ts';
import { useSettings } from '../../context/SettingsContext.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { isSupabaseConfigured, supabase } from '../../lib/supabase.ts';
import { reportError } from '../../lib/telemetry.ts';

interface AccountOrderSummary {
  orderNumber: string;
  title: string;
  weightGrams: number;
  mode: string;
  paidKobo: number;
  balanceKobo: number;
  status: string;
}

export const AccountWalletPage: React.FC = () => {
  const { installmentSettings, selectedState, setSelectedState } = useSettings();
  const { user } = useAuth();

  const [addressForm, setAddressForm] = useState<SavedDeliveryAddress>({
    fullName: '',
    phone: '',
    state: selectedState || 'Lagos',
    city: '',
    streetAddress: '',
  });
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressNotice, setAddressNotice] = useState<string | null>(null);

  const demoOrders: AccountOrderSummary[] = [
    {
      orderNumber: 'BM-884102',
      title: 'Stone-Free Parboiled Local Rice (25 kg)',
      weightGrams: 25_000,
      mode: 'Lock & Pay',
      paidKobo: 2_600_000,
      balanceKobo: 2_600_000,
      status: `${installmentSettings.defaultDepositPct}% deposit verified — balance due in ${installmentSettings.defaultWindowMaxDays}d`,
    },
    {
      orderNumber: 'BM-883940',
      title: 'BesideMall Family Foodstuff Gift Box',
      weightGrams: 12_000,
      mode: 'Gift Drop',
      paidKobo: 6_550_000,
      balanceKobo: 0,
      status: 'Surprise link unclaimed — share /gift/BM-GIFT-3310',
    },
  ];

  const [activeOrders, setActiveOrders] = useState<AccountOrderSummary[]>(
    isSupabaseConfigured ? [] : demoOrders
  );
  const [loadingOrders, setLoadingOrders] = useState<boolean>(
    Boolean(isSupabaseConfigured && user)
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !user) {
      if (isSupabaseConfigured) {
        setActiveOrders([]);
      }
      setLoadingOrders(false);
      return;
    }

    let active = true;
    setLoadingOrders(true);

    async function loadUserOrders() {
      if (!supabase || !user) return;
      try {
        const { data, error } = await supabase
          .from('orders')
          .select('order_number, order_mode, total_weight_grams, paid_kobo, total_kobo, status')
          .eq('buyer_user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(25);

        if (error) {
          reportError(error, { area: 'account', action: 'load_user_orders' });
          return;
        }
        if (active && data) {
          setActiveOrders(
            data.map((row: Record<string, unknown>) => {
              const total = Number(row.total_kobo ?? 0);
              const paid = Number(row.paid_kobo ?? 0);
              return {
                orderNumber: String(row.order_number),
                title: `BesideMall Order ${String(row.order_number)}`,
                weightGrams: Number(row.total_weight_grams ?? 0),
                mode: String(row.order_mode ?? 'standard').replace(/_/g, ' '),
                paidKobo: paid,
                balanceKobo: Math.max(0, total - paid),
                status: String(row.status ?? 'awaiting_payment').replace(/_/g, ' '),
              };
            })
          );
        }
      } catch (err) {
        reportError(err, { area: 'account', action: 'load_user_orders_exception' });
      } finally {
        if (active) setLoadingOrders(false);
      }
    }

    void loadUserOrders();
    return () => {
      active = false;
    };
  }, [user]);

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
    setAddressNotice(
      res.ok
        ? 'Default delivery address saved. Future checkouts will pre-fill it for quick confirmation.'
        : `Saved locally (${res.error ?? 'sign in to sync across devices'}).`
    );
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-ink">My Orders &amp; BesideMall Wallet</h1>
      <p className="mt-1 text-sm text-ink-muted">
        Track active Lock &amp; Pay balances, Buy Together pools, and Gift Drop links.
      </p>

      <div className="mt-6 grid gap-6 md:grid-cols-12">
        {/* Left column: Wallet + Default Delivery Address */}
        <div className="space-y-6 md:col-span-5">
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
              Direct wallet top-ups and credits are launching soon. For now, pay cleanly via bank
              transfer, Lock &amp; Pay instalments, Group Buy pools, or Pay For Me links.
            </p>
          </div>

          {/* Default Delivery Address Card */}
          <form
            onSubmit={handleSaveDefaultAddress}
            className="space-y-3 rounded-2xl border border-line bg-surface p-5 text-xs"
          >
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-brand" />
              <h2 className="text-sm font-bold text-ink">Default Delivery Address</h2>
            </div>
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
                onChange={(e) => setAddressForm((prev) => ({ ...prev, state: e.target.value }))}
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

            <button
              type="submit"
              disabled={savingAddress}
              className="w-full rounded-brand bg-brand px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60"
            >
              {savingAddress ? 'Saving Address...' : 'Save Default Address'}
            </button>

            {addressNotice && (
              <p className="rounded-lg bg-surface-soft px-3 py-2 text-[11px] text-ink-muted">
                {addressNotice}
              </p>
            )}
          </form>
        </div>

        {/* Orders */}
        <div className="space-y-4 md:col-span-7">
          {loadingOrders ? (
            <div className="rounded-xl border border-line bg-surface p-6 text-xs text-ink-muted">
              Loading your orders...
            </div>
          ) : activeOrders.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-6 text-xs text-ink-muted">
              <p className="font-semibold text-ink">No orders yet</p>
              <p className="mt-1">
                {isSupabaseConfigured && !user
                  ? 'Sign in to view your live BesideMall orders, Lock & Pay schedules, and Gift Drops.'
                  : 'Your placed foodstuff orders and active Lock & Pay balances will appear here.'}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {isSupabaseConfigured && !user && (
                  <Link
                    to="/auth"
                    className="rounded-brand bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-hover"
                  >
                    Sign In
                  </Link>
                )}
                <Link
                  to="/catalog"
                  className="rounded-brand border border-line px-4 py-2 font-semibold text-ink hover:bg-surface-alt"
                >
                  Browse Foodstuff Catalog
                </Link>
              </div>
            </div>
          ) : (
            activeOrders.map((ord) => (
              <div
                key={ord.orderNumber}
                className="rounded-xl border border-line bg-surface p-5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    {ord.orderNumber} &mdash; {ord.mode}
                  </span>
                  <span className="rounded-md bg-surface-soft px-2.5 py-1 font-medium text-ink">
                    {formatWeightFromGrams(ord.weightGrams)}
                  </span>
                </div>
                <p className="mt-1.5 text-sm font-bold text-ink">{ord.title}</p>
                <p className="mt-1 text-ink-muted">{ord.status}</p>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <span>
                    Paid:{' '}
                    <strong className="tabular-naira">
                      {formatNairaFromKobo(ord.paidKobo)}
                    </strong>
                    {ord.balanceKobo > 0 && (
                      <>
                        {' '}
                        | Balance:{' '}
                        <strong className="tabular-naira text-accent">
                          {formatNairaFromKobo(ord.balanceKobo)}
                        </strong>
                      </>
                    )}
                  </span>
                  <Link to="/catalog" className="font-semibold text-brand hover:underline">
                    Browse Catalog
                  </Link>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
