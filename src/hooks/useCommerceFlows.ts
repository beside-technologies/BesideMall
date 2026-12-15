import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';

// ---------------------------------------------------------------------------
// 1. PAY-FOR-ME HOOKS (Guide 2.1)
// ---------------------------------------------------------------------------
export interface PayForMeRequestData {
  token: string;
  payment_reference: string;
  status: 'open' | 'paid' | 'expired' | 'cancelled';
  order_status: string;
  expires_at: string;
  requester_first_name: string;
  requester_note: string | null;
  destination_summary: string;
  order_number: string;
  subtotal_kobo: number;
  delivery_fee_kobo: number;
  total_kobo: number;
  items: Array<{
    title: string;
    variant_label: string;
    qty: number;
    line_total_kobo: number;
  }>;
  bank_accounts: Array<{
    id: string;
    bank_name: string;
    account_name: string;
    account_number: string;
    instructions: string;
  }>;
  submitted_at: string | null;
}

export function usePayForMeRequest(token: string | undefined) {
  return useQuery<PayForMeRequestData | null>({
    queryKey: ['pay-for-me', token],
    enabled: Boolean(token && isSupabaseConfigured && supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase || !token) return null;
      const { data, error } = await supabase.rpc('get_pay_for_me_request', { p_token: token });
      if (error) throw new Error(error.message);
      return (data as PayForMeRequestData | null) ?? null;
    },
  });
}

export function useCreatePayForMeRequest() {
  return useMutation({
    mutationFn: async (input: { orderId: string; note?: string; expiresHours?: number }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('create_pay_for_me_request', {
        p_order_id: input.orderId,
        p_requester_note: input.note ?? null,
        p_expires_hours: input.expiresHours ?? 48,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; token: string; payment_reference: string; share_url: string };
    },
  });
}

export function useSubmitPayForMePayment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      token: string;
      bankAccountId: string | null;
      payerName: string;
      payerBank: string;
      bankSessionId: string;
      receiptPath: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('submit_pay_for_me_payment', {
        p_token: input.token,
        p_bank_account_id: input.bankAccountId,
        p_payer_name: input.payerName,
        p_payer_bank: input.payerBank,
        p_bank_session_id: input.bankSessionId,
        p_receipt_path: input.receiptPath,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; proof_id: string; order_number: string; status: string };
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['pay-for-me', vars.token] });
    },
  });
}

// ---------------------------------------------------------------------------
// 2. BUY TOGETHER GROUP POOL HOOKS (Guide 2.2)
// ---------------------------------------------------------------------------
export interface OpenGroupPoolSummary {
  id: string;
  pool_code: string;
  pool_type: 'standard' | 'chip_in_gift';
  billing_mode: 'split_pay' | 'creator_pays_all';
  delivery_mode: 'single_drop' | 'individual_addresses';
  target_slots: number;
  filled_slots: number;
  slots_remaining: number;
  unit_price_snapshot_kobo: number;
  expires_at: string;
  product_title: string;
  product_slug: string;
  image_urls: string[] | null;
  vendor_name: string;
}

export interface GroupPoolDetail {
  id: string;
  pool_code: string;
  pool_type: 'standard' | 'chip_in_gift';
  billing_mode: 'split_pay' | 'creator_pays_all';
  selection_mode: 'creator_locked' | 'member_choice';
  delivery_mode: 'single_drop' | 'individual_addresses';
  locked_variant_id: string | null;
  target_slots: number;
  filled_slots: number;
  slots_remaining: number;
  unit_price_snapshot_kobo: number;
  status: 'open' | 'completed' | 'expired' | 'fulfilled_by_admin' | 'cancelled';
  expires_at: string;
  completed_at: string | null;
  created_at: string;
  product: {
    id: string;
    slug: string;
    title: string;
    unit_label: string;
    solo_price_kobo: number;
    group_price_kobo: number | null;
    image_urls: string[] | null;
    weight_grams: number;
    vendor_name: string;
    vendor_slug: string;
    variants: Array<{
      id: string;
      label: string;
      weight_grams: number;
      price_delta_kobo: number;
      stock_qty: number;
    }>;
  };
  members: Array<{
    initials: string;
    slot_count: number;
    payment_status: string;
    is_creator: boolean;
    is_me: boolean;
    joined_at: string;
  }>;
  my_membership: {
    id: string;
    slot_count: number;
    payment_status: string;
    expiry_choice: 'wallet_credit' | 'topup_solo' | 'admin_fulfilled' | null;
  } | null;
}

export function useOpenGroupPools(limit = 12) {
  return useQuery<OpenGroupPoolSummary[]>({
    queryKey: ['group-pools', 'open', limit],
    enabled: Boolean(isSupabaseConfigured && supabase),
    staleTime: 15_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_open_group_pools', { p_limit: limit });
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as OpenGroupPoolSummary[]) : [];
    },
  });
}

export function useGroupPoolByCode(poolCode: string | undefined) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!poolCode || !isSupabaseConfigured || !supabase) return;
    const channel = supabase
      .channel(`pool-${poolCode.toUpperCase()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'group_buy_pools' },
        () => {
          qc.invalidateQueries({ queryKey: ['group-pools', poolCode.toUpperCase()] });
          qc.invalidateQueries({ queryKey: ['group-pools', 'open'] });
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [poolCode, qc]);

  return useQuery<GroupPoolDetail | null>({
    queryKey: ['group-pools', poolCode?.toUpperCase()],
    enabled: Boolean(poolCode && isSupabaseConfigured && supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase || !poolCode) return null;
      const { data, error } = await supabase.rpc('get_group_pool_by_code', {
        p_pool_code: poolCode,
      });
      if (error) throw new Error(error.message);
      return (data as GroupPoolDetail | null) ?? null;
    },
  });
}

export function useCreateGroupPool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      productId: string;
      variantId: string;
      billingMode: 'split_pay' | 'creator_pays_all';
      selectionMode: 'creator_locked' | 'member_choice';
      deliveryMode: 'single_drop' | 'individual_addresses';
      deliveryZoneCode?: string;
      deliveryAddress?: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('create_group_pool', {
        p_product_id: input.productId,
        p_variant_id: input.variantId,
        p_billing_mode: input.billingMode,
        p_selection_mode: input.selectionMode,
        p_delivery_mode: input.deliveryMode,
        p_delivery_zone_code: input.deliveryZoneCode ?? 'ZONE_1_METRO',
        p_delivery_address: input.deliveryAddress ?? '',
      });
      if (error) throw new Error(error.message);
      return data as { pool_id: string; pool_code: string };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['group-pools'] }),
  });
}

export function useJoinGroupPoolSlots() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      poolCode: string;
      variantId: string;
      slotCount: number;
      deliveryZoneCode?: string;
      deliveryAddress?: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('join_group_pool_slots', {
        p_pool_code: input.poolCode,
        p_variant_id: input.variantId,
        p_slot_count: input.slotCount,
        p_delivery_zone_code: input.deliveryZoneCode ?? 'ZONE_1_METRO',
        p_delivery_address: input.deliveryAddress ?? '',
      });
      if (error) throw new Error(error.message);
      return data as {
        ok: boolean;
        pool_id: string;
        pool_code: string;
        slots_claimed: number;
        filled_slots: number;
        target_slots: number;
        status: string;
      };
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['group-pools', vars.poolCode.toUpperCase()] });
      qc.invalidateQueries({ queryKey: ['group-pools', 'open'] });
    },
  });
}

export function useSetPoolExpiryPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      poolId: string;
      poolCode: string;
      choice: 'wallet_credit' | 'topup_solo' | 'admin_fulfilled';
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('set_pool_expiry_preference', {
        p_pool_id: input.poolId,
        p_choice: input.choice,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['group-pools', vars.poolCode.toUpperCase()] });
    },
  });
}

// ---------------------------------------------------------------------------
// 3. GIFT DROP HOOKS (Guide 2.3)
// ---------------------------------------------------------------------------
export interface GiftDropData {
  gift_code: string;
  mode: 'direct' | 'surprise_claim' | 'chip_in';
  sender_display_name: string;
  is_anonymous: boolean;
  gift_message: string | null;
  hide_prices: boolean;
  total_kobo?: number | null;
  claim_status: 'direct_ready' | 'unclaimed' | 'claimed' | 'expired' | 'refunded_wallet';
  claimed_at: string | null;
  expires_at: string | null;
  items: Array<{
    title: string;
    variant_label: string;
    qty: number;
    image_urls: string[] | null;
    line_total_kobo?: number | null;
  }>;
}

export function useGiftDropByCode(giftCode: string | undefined) {
  return useQuery<GiftDropData | null>({
    queryKey: ['gift-drop', giftCode?.toUpperCase()],
    enabled: Boolean(giftCode && isSupabaseConfigured && supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase || !giftCode) return null;
      const { data, error } = await supabase.rpc('get_gift_drop_by_code', {
        p_gift_code: giftCode,
      });
      if (error) throw new Error(error.message);
      return (data as GiftDropData | null) ?? null;
    },
  });
}

export function useClaimGiftDrop() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      giftCode: string;
      recipientName: string;
      recipientPhone: string;
      state: string;
      city: string;
      address: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('claim_gift_drop', {
        p_gift_code: input.giftCode,
        p_recipient_name: input.recipientName,
        p_recipient_phone: input.recipientPhone,
        p_state: input.state,
        p_city: input.city,
        p_address: input.address,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ['gift-drop', vars.giftCode.toUpperCase()] });
    },
  });
}

// ---------------------------------------------------------------------------
// 4. REAL PLATFORM ADVERTISING ENGINE HOOKS
// ---------------------------------------------------------------------------
export interface LiveAdCampaign {
  id: string;
  vendor_id: string | null;
  placement: 'home_banner' | 'category_top' | 'search_boost';
  title: string;
  subtitle: string;
  cta_label: string;
  target_url: string;
  media_url: string | null;
  target_states: string[] | null;
  fee_kobo?: number;
  status: 'pending_approval' | 'active' | 'paused' | 'ended' | 'rejected';
  starts_at: string;
  ends_at: string;
  impressions_count?: number;
  clicks_count?: number;
}

export function useActiveAds(placement?: 'home_banner' | 'category_top' | 'search_boost', state?: string) {
  return useQuery<LiveAdCampaign[]>({
    queryKey: ['active-ads', placement ?? 'all', state ?? 'all'],
    enabled: Boolean(isSupabaseConfigured && supabase),
    staleTime: 60_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_active_ads', {
        p_placement: placement ?? null,
        p_state: state ?? null,
      });
      if (error) return [];
      return Array.isArray(data) ? (data as LiveAdCampaign[]) : [];
    },
  });
}

export function useTrackAdEvent() {
  return useMutation({
    mutationFn: async (input: { adId: string; eventType: 'impression' | 'click' }) => {
      if (!isSupabaseConfigured || !supabase) return;
      await supabase.rpc('track_ad_event', {
        p_ad_id: input.adId,
        p_event_type: input.eventType,
      });
    },
  });
}

export function useAdminAds() {
  return useQuery<LiveAdCampaign[]>({
    queryKey: ['admin-ads'],
    enabled: Boolean(isSupabaseConfigured && supabase),
    staleTime: 15_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_admin_ad_campaigns');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as LiveAdCampaign[]) : [];
    },
  });
}

export function useAdminUpsertAd() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      adId?: string | null;
      placement: 'home_banner' | 'category_top' | 'search_boost';
      title: string;
      subtitle: string;
      ctaLabel: string;
      targetUrl: string;
      mediaUrl?: string | null;
      targetStates?: string[] | null;
      feeKobo?: number;
      status?: 'pending_approval' | 'active' | 'paused' | 'ended' | 'rejected';
      durationDays?: number;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('admin_upsert_ad_campaign', {
        p_ad_id: input.adId ?? null,
        p_placement: input.placement,
        p_title: input.title,
        p_subtitle: input.subtitle,
        p_cta_label: input.ctaLabel,
        p_target_url: input.targetUrl,
        p_media_url: input.mediaUrl ?? null,
        p_target_states: input.targetStates ?? null,
        p_fee_kobo: input.feeKobo ?? 0,
        p_status: input.status ?? 'active',
        p_duration_days: input.durationDays ?? 14,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-ads'] });
      qc.invalidateQueries({ queryKey: ['active-ads'] });
    },
  });
}

export function useAdminSetAdStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { adId: string; status: LiveAdCampaign['status'] }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('admin_set_ad_status', {
        p_ad_id: input.adId,
        p_status: input.status,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-ads'] });
      qc.invalidateQueries({ queryKey: ['active-ads'] });
    },
  });
}

// ---------------------------------------------------------------------------
// 5. CURATED HOMEPAGE HERO FEATURED PRODUCTS
// ---------------------------------------------------------------------------
export interface HeroFeaturedProduct {
  id: string;
  slug: string;
  title: string;
  unit_label: string | null;
  solo_price_kobo: number;
  group_price_kobo: number | null;
  image_urls: string[] | null;
  vendor_name: string;
  category_name: string;
  hero_sort_order: number;
}

export function useHeroFeaturedProducts(limit = 4) {
  return useQuery<HeroFeaturedProduct[]>({
    queryKey: ['hero-featured-products', limit],
    enabled: Boolean(isSupabaseConfigured && supabase),
    staleTime: 30_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_hero_featured_products', { p_limit: limit });
      if (error) return [];
      return Array.isArray(data) ? (data as HeroFeaturedProduct[]) : [];
    },
  });
}

export function useAdminSetHeroFeatured() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { productId: string; featured: boolean; sortOrder?: number }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('admin_set_product_hero_featured', {
        p_product_id: input.productId,
        p_featured: input.featured,
        p_sort_order: input.sortOrder ?? 10,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hero-featured-products'] });
      qc.invalidateQueries({ queryKey: ['admin-moderation'] });
    },
  });
}
