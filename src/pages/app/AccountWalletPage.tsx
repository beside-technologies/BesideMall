import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatNairaFromKobo, formatWeightFromGrams } from '../../lib/money.ts';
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
  const { installmentSettings } = useSettings();
  const { user } = useAuth();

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

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-ink">My Orders &amp; BesideMall Wallet</h1>
      <p className="mt-1 text-sm text-ink-muted">
        Track active Lock &amp; Pay balances, Buy Together pools, and Gift Drop links.
      </p>

      <div className="mt-6 grid gap-6 md:grid-cols-12">
        {/* Wallet Card */}
        <div className="rounded-2xl border border-line bg-surface p-5 md:col-span-5">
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
