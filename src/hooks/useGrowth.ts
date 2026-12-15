import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import type { ProductReviewItem, ReviewMediaItem } from '../lib/catalogData.ts';

export interface ValidatedPromoResult {
  ok: boolean;
  promo_code_id: string;
  code: string;
  description: string;
  discount_type: 'percent' | 'flat_kobo';
  discount_kobo: number;
}

export interface AdminPromoCodeRow {
  id: string;
  code: string;
  description: string;
  discount_type: 'percent' | 'flat_kobo';
  discount_value: number;
  max_discount_kobo: number | null;
  min_order_kobo: number;
  max_uses: number | null;
  uses_count: number;
  per_user_limit: number;
  is_active: boolean;
  ends_at: string | null;
  created_at: string;
}

export interface MyReferralCodeData {
  enabled?: boolean;
  code: string | null;
  reward_kobo: number;
  total_referrals: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useValidatePromo() {
  return useMutation({
    mutationFn: async (input: { code: string; subtotalKobo: number }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('validate_promo_code', {
        p_code: input.code,
        p_subtotal_kobo: input.subtotalKobo,
      });
      if (error) throw new Error(error.message);
      return data as ValidatedPromoResult;
    },
  });
}

export function useApplyPromoToSession() {
  return useMutation({
    mutationFn: async (input: { checkoutSessionId: string; code: string }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('apply_promo_to_checkout_session', {
        p_checkout_session_id: input.checkoutSessionId,
        p_code: input.code,
      });
      if (error) throw new Error(error.message);
      return data as {
        ok: boolean;
        code: string;
        discount_kobo: number;
        new_total_kobo: number;
        new_due_now_kobo: number;
      };
    },
  });
}

export function useAdminPromoCodes() {
  return useQuery<AdminPromoCodeRow[]>({
    queryKey: ['admin-promo-codes'],
    staleTime: 15_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) return [];
      const { data, error } = await supabase.rpc('get_admin_promo_codes');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as AdminPromoCodeRow[]) : [];
    },
  });
}

export function useAdminUpsertPromo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      code: string;
      description: string;
      discountType: 'percent' | 'flat_kobo';
      discountValue: number;
      minOrderKobo?: number;
      maxUses?: number | null;
      perUserLimit?: number;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('admin_upsert_promo_code', {
        p_code: input.code,
        p_description: input.description,
        p_discount_type: input.discountType,
        p_discount_value: input.discountValue,
        p_min_order_kobo: input.minOrderKobo ?? 0,
        p_max_uses: input.maxUses ?? null,
        p_per_user_limit: input.perUserLimit ?? 1,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-promo-codes'] }),
  });
}

export function useAdminTogglePromo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { promoId: string; isActive: boolean }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('admin_toggle_promo_code', {
        p_promo_id: input.promoId,
        p_is_active: input.isActive,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-promo-codes'] }),
  });
}

export function useMyReferralCode(enabled = true) {
  return useQuery<MyReferralCodeData | null>({
    queryKey: ['my-referral-code'],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 60_000,
    queryFn: async () => {
      if (!supabase) return null;
      const { data, error } = await supabase.rpc('get_or_create_my_referral_code');
      if (error) throw new Error(error.message);
      return data as MyReferralCodeData;
    },
  });
}

export function useApplyReferralCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('apply_referral_code', { p_code: code });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; code_used: string; reward_kobo: number };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['my-referral-code'] }),
  });
}

export function useProductReviews(productId: string | undefined) {
  const validId = Boolean(productId && UUID_RE.test(productId));
  return useQuery<ProductReviewItem[]>({
    queryKey: ['product-reviews', productId],
    enabled: Boolean(validId && isSupabaseConfigured && supabase),
    staleTime: 20_000,
    queryFn: async () => {
      if (!supabase || !productId) return [];
      const { data, error } = await supabase.rpc('get_product_reviews', {
        p_product_id: productId,
      });
      if (error || !Array.isArray(data)) return [];
      return data.map((r: Record<string, unknown>) => ({
        id: String(r.id),
        productId: String(r.product_id),
        reviewerName: String(r.reviewer_name ?? 'BesideMall Shopper'),
        rating: Number(r.rating ?? 5),
        title: String(r.title ?? ''),
        body: String(r.body ?? ''),
        createdAt: String(r.created_at ?? '').slice(0, 10),
        isVerifiedPurchase: Boolean(r.is_verified_purchase),
        media: Array.isArray(r.media) ? (r.media as ReviewMediaItem[]) : [],
      }));
    },
  });
}

export function useSubmitProductReview() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      productId: string;
      rating: number;
      title: string;
      body: string;
      media: ReviewMediaItem[];
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('submit_product_review', {
        p_product_id: input.productId,
        p_rating: input.rating,
        p_title: input.title,
        p_body: input.body,
        p_media_items: input.media,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; review_id: string; is_verified_purchase: boolean };
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['product-reviews', vars.productId] });
    },
  });
}
