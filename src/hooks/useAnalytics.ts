import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';

export type DateRangePreset = 'today' | '7d' | '30d' | 'custom';

export function resolveDateRange(
  preset: DateRangePreset,
  customFrom?: string,
  customTo?: string
): { fromIso: string; toIso: string } {
  const now = new Date();
  if (preset === 'custom' && customFrom && customTo) {
    const start = new Date(`${customFrom}T00:00:00.000Z`);
    const end = new Date(`${customTo}T23:59:59.999Z`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      return { fromIso: start.toISOString(), toIso: end.toISOString() };
    }
  }

  const endIso = now.toISOString();
  const start = new Date(now);
  if (preset === 'today') {
    start.setHours(0, 0, 0, 0);
  } else if (preset === '7d') {
    start.setDate(start.getDate() - 7);
  } else {
    start.setDate(start.getDate() - 30);
  }
  return { fromIso: start.toISOString(), toIso: endIso };
}

export interface AdminAnalyticsData {
  from: string;
  to: string;
  kpis: {
    gmv_kobo: number;
    collected_kobo: number;
    total_orders: number;
    paid_orders: number;
    delivered_orders: number;
    cancelled_orders: number;
    disputed_orders: number;
    commission_revenue_kobo: number;
    delivery_revenue_kobo: number;
    pending_vendor_payouts_kobo: number;
    pending_rider_payouts_kobo: number;
    wallet_liability_kobo: number;
    unique_buyers: number;
    repeat_buyers: number;
    rejected_proofs: number;
  };
  funnel: Array<{ stage: string; count: number }>;
  daily: Array<{ day: string; orders: number; gmv_kobo: number }>;
  top_vendors: Array<{
    vendor_id: string;
    business_name: string;
    slug: string;
    overall_score: number;
    order_count: number;
    gmv_kobo: number;
  }>;
  catalog_health: Array<{ category_name: string; live_listings: number }>;
  queues: {
    pending_payment_proofs: number;
    pending_products: number;
    pending_onboarding: number;
    open_disputes: number;
    open_rider_queries: number;
    active_vendors: number;
    active_riders: number;
  };
}

export interface VendorAnalyticsData {
  vendor_id: string;
  business_name: string;
  kpis: {
    gross_revenue_kobo: number;
    total_orders: number;
    completed_orders: number;
    rejected_or_cancelled: number;
    avg_basket_kobo: number;
    unique_customers: number;
    repeat_customers: number;
    commission_paid_kobo: number;
    pending_payout_kobo: number;
    paid_payout_kobo: number;
  };
  daily: Array<{ day: string; orders: number; revenue_kobo: number }>;
  top_products: Array<{
    product_id: string;
    title: string;
    units_sold: number;
    revenue_kobo: number;
  }>;
  low_stock: Array<{
    variant_id: string;
    product_title: string;
    label: string;
    available_stock: number;
  }>;
}

export interface RiderAnalyticsData {
  agent_id: string;
  full_name: string;
  kpis: {
    earnings_period_kobo: number;
    earnings_today_kobo: number;
    trips_completed: number;
    acceptance_rate_pct: number;
    on_time_rate_pct: number;
    pod_compliance_pct: number;
    overall_score: number;
    active_strikes: number;
    fines_total_kobo: number;
    pending_payout_kobo: number;
    paid_payout_kobo: number;
  };
  daily: Array<{ day: string; trips: number; earnings_kobo: number }>;
}

export interface CustomerAnalyticsData {
  spend_this_month_kobo: number;
  lifetime_spend_kobo: number;
  total_orders: number;
  delivered_orders: number;
  active_orders: number;
}

export interface LiveOrderTrackingData {
  active: boolean;
  order_status: string;
  assignment_status?: string;
  rider_first_name?: string;
  vehicle_type?: string;
  plate_number?: string | null;
  last_lat: number | null;
  last_lng: number | null;
  last_ping_at: string | null;
}

export interface ReorderItemRow {
  product_id: string;
  variant_id: string;
  title: string;
  variant_label: string;
  qty: number;
  unit_price_kobo: number;
  weight_grams: number;
  available_stock: number;
}

export function useAdminAnalytics(fromIso: string, toIso: string) {
  return useQuery<AdminAnalyticsData>({
    queryKey: ['analytics', 'admin', fromIso, toIso],
    staleTime: 15_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error('Supabase not configured');
      }
      const { data, error } = await supabase.rpc('get_admin_analytics', {
        p_from: fromIso,
        p_to: toIso,
      });
      if (error) throw new Error(error.message);
      return data as AdminAnalyticsData;
    },
  });
}

export function useVendorAnalytics(fromIso: string, toIso: string, enabled = true) {
  return useQuery<VendorAnalyticsData>({
    queryKey: ['analytics', 'vendor', fromIso, toIso],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 15_000,
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('get_vendor_analytics', {
        p_from: fromIso,
        p_to: toIso,
      });
      if (error) throw new Error(error.message);
      return data as VendorAnalyticsData;
    },
  });
}

export function useRiderAnalytics(fromIso: string, toIso: string, enabled = true) {
  return useQuery<RiderAnalyticsData>({
    queryKey: ['analytics', 'rider', fromIso, toIso],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 15_000,
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('get_rider_analytics', {
        p_from: fromIso,
        p_to: toIso,
      });
      if (error) throw new Error(error.message);
      return data as RiderAnalyticsData;
    },
  });
}

export function useCustomerAnalytics(enabled = true) {
  return useQuery<CustomerAnalyticsData>({
    queryKey: ['analytics', 'customer'],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 15_000,
    queryFn: async () => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('get_customer_analytics');
      if (error) throw new Error(error.message);
      return data as CustomerAnalyticsData;
    },
  });
}

export function useOrderLiveTracking(orderId: string | null) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!orderId || !isSupabaseConfigured || !supabase) return;
    const channel = supabase
      .channel(`besidemall-track-${orderId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'delivery_location_pings', filter: `order_id=eq.${orderId}` },
        () => {
          qc.invalidateQueries({ queryKey: ['order-live-tracking', orderId] });
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [orderId, qc]);

  return useQuery<LiveOrderTrackingData | null>({
    queryKey: ['order-live-tracking', orderId],
    enabled: Boolean(orderId && isSupabaseConfigured && supabase),
    refetchInterval: 10_000,
    queryFn: async () => {
      if (!supabase || !orderId) return null;
      const { data, error } = await supabase.rpc('get_order_live_tracking', {
        p_order_id: orderId,
      });
      if (error) throw new Error(error.message);
      return data as LiveOrderTrackingData;
    },
  });
}

export function useFetchReorderItems() {
  return useMutation({
    mutationFn: async (orderId: string) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('get_reorder_items', { p_order_id: orderId });
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as ReorderItemRow[]) : [];
    },
  });
}
