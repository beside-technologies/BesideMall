import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';

export type BuyingGroupBillingMode = 'split_pay' | 'host_pays_all';
export type BuyingGroupDeliveryMode = 'shared_drop' | 'own_address';
export type BuyingGroupProductScope = 'any_catalog' | 'single_vendor' | 'curated_list';
export type BuyingGroupQuantityRule = 'member_choice' | 'equal_fixed';

export interface BuyingGroupAllowedProductVariant {
  id: string;
  label: string;
  price_delta_kobo: number;
  weight_grams: number;
  stock_qty: number;
}

export interface BuyingGroupAllowedProduct {
  id: string;
  slug: string;
  title: string;
  unit_label: string;
  solo_price_kobo: number;
  group_price_kobo: number | null;
  image_urls: string[] | null;
  vendor_name: string;
  variants: BuyingGroupAllowedProductVariant[];
}

export interface BuyingGroupSummary {
  id: string;
  invite_code: string;
  name: string;
  description: string | null;
  accent_hex: string;
  billing_mode: BuyingGroupBillingMode;
  round_number: number;
  status: 'open' | 'locked' | 'completed' | 'archived';
  my_role: 'host' | 'member';
  member_count: number;
  round_item_count: number;
  round_total_kobo: number;
  updated_at: string;
}

export interface BuyingGroupFeaturedProduct {
  id: string;
  slug: string;
  title: string;
  unit_label: string;
  solo_price_kobo: number;
  group_price_kobo: number | null;
  image_urls: string[] | null;
  vendor_name: string;
  default_variant_id: string | null;
}

export interface BuyingGroupMember {
  user_id: string;
  display_name: string;
  initials: string;
  role: 'host' | 'member';
  delivery_mode: BuyingGroupDeliveryMode;
  delivery_state: string | null;
  delivery_city: string | null;
  delivery_address: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  is_me: boolean;
  joined_at: string;
}

export interface BuyingGroupItem {
  id: string;
  member_user_id: string;
  member_name: string;
  is_mine: boolean;
  product_id: string;
  product_slug: string;
  product_title: string;
  vendor_name: string;
  image_urls: string[] | null;
  variant_id: string;
  variant_label: string;
  qty: number;
  unit_price_kobo: number;
  line_total_kobo: number;
  weight_grams: number;
  note: string | null;
  payment_status: 'unpaid' | 'pending_payment' | 'paid' | 'cancelled';
  created_at: string;
}

export interface BuyingGroupMessage {
  id: string;
  sender_user_id: string | null;
  sender_name: string;
  is_mine: boolean;
  message_type: 'text' | 'system';
  body: string;
  created_at: string;
}

export interface BuyingGroupRequiresJoin {
  requires_join: true;
  id: string;
  invite_code: string;
  name: string;
  description: string | null;
  accent_hex: string;
  member_count: number;
}

export interface BuyingGroupFullDetail {
  requires_join: false;
  id: string;
  invite_code: string;
  name: string;
  description: string | null;
  accent_hex: string;
  billing_mode: BuyingGroupBillingMode;
  shared_drop_state: string | null;
  shared_drop_city: string | null;
  shared_drop_address: string | null;
  round_number: number;
  status: 'open' | 'locked' | 'completed' | 'archived';
  is_host: boolean;
  product_scope?: BuyingGroupProductScope;
  vendor_id?: string | null;
  vendor_slug?: string | null;
  vendor_name?: string | null;
  allowed_product_ids?: string[];
  allowed_products?: BuyingGroupAllowedProduct[];
  quantity_rule?: BuyingGroupQuantityRule;
  fixed_qty_per_member?: number;
  featured_product: BuyingGroupFeaturedProduct | null;
  members: BuyingGroupMember[];
  items: BuyingGroupItem[];
  messages: BuyingGroupMessage[];
}

export type BuyingGroupDetail = BuyingGroupRequiresJoin | BuyingGroupFullDetail;

export function useMyBuyingGroups(enabled: boolean) {
  return useQuery<BuyingGroupSummary[]>({
    queryKey: ['buying-groups', 'mine'],
    enabled: enabled && isSupabaseConfigured && Boolean(supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_my_buying_groups');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as BuyingGroupSummary[]) : [];
    },
  });
}

export function useBuyingGroupDetail(inviteCode: string | null, enabled: boolean) {
  const queryClient = useQueryClient();
  const normalized = (inviteCode || '').trim().toUpperCase();

  const query = useQuery<BuyingGroupDetail | null>({
    queryKey: ['buying-groups', 'detail', normalized],
    enabled: enabled && Boolean(normalized) && isSupabaseConfigured && Boolean(supabase),
    staleTime: 5_000,
    queryFn: async () => {
      if (!supabase || !normalized) return null;
      const { data, error } = await supabase.rpc('get_buying_group_detail', {
        p_invite_code: normalized,
      });
      if (error) throw new Error(error.message);
      return (data as BuyingGroupDetail | null) ?? null;
    },
  });

  const groupId = query.data && !query.data.requires_join ? query.data.id : null;

  useEffect(() => {
    if (!groupId || !isSupabaseConfigured || !supabase) return;

    const channel = supabase
      .channel(`buying-group-live-${groupId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'buying_group_items', filter: `group_id=eq.${groupId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['buying-groups', 'detail', normalized] });
          queryClient.invalidateQueries({ queryKey: ['buying-groups', 'mine'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'buying_group_messages', filter: `group_id=eq.${groupId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['buying-groups', 'detail', normalized] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'buying_group_members', filter: `group_id=eq.${groupId}` },
        () => {
          queryClient.invalidateQueries({ queryKey: ['buying-groups', 'detail', normalized] });
          queryClient.invalidateQueries({ queryKey: ['buying-groups', 'mine'] });
        }
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [groupId, normalized, queryClient]);

  return query;
}

export function useCreateBuyingGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      name: string;
      description?: string;
      featuredProductId?: string | null;
      billingMode: BuyingGroupBillingMode;
      sharedDropState: string;
      sharedDropCity?: string;
      sharedDropAddress?: string;
      accentHex: string;
      productScope?: BuyingGroupProductScope;
      vendorId?: string | null;
      allowedProductIds?: string[];
      quantityRule?: BuyingGroupQuantityRule;
      fixedQtyPerMember?: number;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('create_buying_group', {
        p_name: input.name,
        p_description: input.description || null,
        p_featured_product_id: input.featuredProductId || null,
        p_billing_mode: input.billingMode,
        p_shared_drop_state: input.sharedDropState,
        p_shared_drop_city: input.sharedDropCity || null,
        p_shared_drop_address: input.sharedDropAddress || null,
        p_accent_hex: input.accentHex,
        p_product_scope: input.productScope || 'any_catalog',
        p_allowed_product_ids: input.allowedProductIds?.length ? input.allowedProductIds : null,
        p_quantity_rule: input.quantityRule || 'member_choice',
        p_fixed_qty_per_member: input.fixedQtyPerMember ?? 1,
        p_vendor_id: input.vendorId || null,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; group_id: string; invite_code: string; name: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
    },
  });
}

export function useJoinBuyingGroup() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (inviteCode: string) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('join_buying_group_by_code', {
        p_invite_code: inviteCode,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; group_id: string; invite_code: string; name: string; already_member: boolean };
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
      if (res?.invite_code) {
        queryClient.invalidateQueries({ queryKey: ['buying-groups', 'detail', res.invite_code.toUpperCase()] });
      }
    },
  });
}

export function useAddBuyingGroupItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      groupId: string;
      productId: string;
      variantId: string;
      qty: number;
      note?: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('add_buying_group_item', {
        p_group_id: input.groupId,
        p_product_id: input.productId,
        p_variant_id: input.variantId,
        p_qty: input.qty,
        p_note: input.note || null,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; item_id: string; unit_price_kobo: number };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
    },
  });
}

export function useRemoveBuyingGroupItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('remove_buying_group_item', {
        p_item_id: itemId,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
    },
  });
}

export function useUpdateMyGroupDelivery() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      groupId: string;
      deliveryMode: BuyingGroupDeliveryMode;
      deliveryState?: string;
      deliveryCity?: string;
      deliveryAddress?: string;
      recipientName?: string;
      recipientPhone?: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('update_my_group_delivery', {
        p_group_id: input.groupId,
        p_delivery_mode: input.deliveryMode,
        p_delivery_state: input.deliveryState || null,
        p_delivery_city: input.deliveryCity || null,
        p_delivery_address: input.deliveryAddress || null,
        p_recipient_name: input.recipientName || null,
        p_recipient_phone: input.recipientPhone || null,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; delivery_mode: BuyingGroupDeliveryMode };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
    },
  });
}

export function useSendBuyingGroupMessage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { groupId: string; body: string }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('send_buying_group_message', {
        p_group_id: input.groupId,
        p_body: input.body,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; id: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
    },
  });
}

export function useStartNewGroupRound() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (groupId: string) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('start_new_buying_group_round', {
        p_group_id: groupId,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; round_number: number };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
    },
  });
}

export function useUpdateBuyingGroupRules() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      groupId: string;
      productScope: BuyingGroupProductScope;
      vendorId?: string | null;
      allowedProductIds?: string[];
      quantityRule: BuyingGroupQuantityRule;
      fixedQtyPerMember?: number;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('update_buying_group_rules', {
        p_group_id: input.groupId,
        p_product_scope: input.productScope,
        p_allowed_product_ids: input.allowedProductIds?.length ? input.allowedProductIds : null,
        p_quantity_rule: input.quantityRule,
        p_fixed_qty_per_member: input.fixedQtyPerMember ?? 1,
        p_vendor_id: input.vendorId || null,
      });
      if (error) throw new Error(error.message);
      return data as {
        ok: boolean;
        product_scope: BuyingGroupProductScope;
        allowed_product_ids: string[];
        quantity_rule: BuyingGroupQuantityRule;
        fixed_qty_per_member: number;
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['buying-groups'] });
    },
  });
}
