import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';
import type { PaymentMethodOption } from '../lib/settings.ts';

export interface CheckoutSessionItemInput {
  variant_id: string;
  qty: number;
  mode: string;
  include_gift_wrap?: boolean;
  pool_id?: string | null;
}

export interface CheckoutSessionOrderSummary {
  order_id: string;
  order_number: string;
  payment_reference: string;
  vendor_id: string;
  order_mode: string;
  total_kobo: number;
  due_now_kobo: number;
}

export interface CheckoutSessionResponse {
  ok: boolean;
  checkout_session_id: string;
  session_reference: string;
  payment_provider: PaymentMethodOption;
  subtotal_kobo: number;
  delivery_fee_kobo: number;
  gift_wrap_fee_kobo: number;
  total_kobo: number;
  due_now_kobo: number;
  total_weight_grams: number;
  hold_expires_at: string;
  orders: CheckoutSessionOrderSummary[];
}

export interface CartQuoteResponse {
  zone_code: string;
  zone_name: string;
  delivery_state: string;
  subtotal_kobo: number;
  delivery_fee_kobo: number;
  gift_wrap_fee_kobo: number;
  total_kobo: number;
  total_weight_grams: number;
  vehicle_type: 'bike' | 'van';
}

export interface BuyerOrderItemRow {
  id: string;
  title: string;
  variant_label: string;
  qty: number;
  weight_grams: number;
  unit_price_kobo: number;
  line_total_kobo: number;
}

export interface BuyerPaymentProofRow {
  id: string;
  amount_kobo: number;
  payment_stage: string;
  sender_name: string;
  sender_bank: string;
  bank_session_id: string;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  created_at: string;
}

export interface BuyerOrderRow {
  id: string;
  order_number: string;
  payment_reference: string;
  checkout_session_id: string | null;
  order_mode: string;
  status: string;
  payment_provider: string;
  delivery_zone_code: string | null;
  delivery_state: string | null;
  delivery_city: string | null;
  delivery_address: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  subtotal_kobo: number;
  delivery_fee_kobo: number;
  gift_wrap_fee_kobo: number;
  total_kobo: number;
  paid_kobo: number;
  total_weight_grams: number;
  created_at: string;
  vendor_name: string;
  vendor_slug: string;
  items: BuyerOrderItemRow[];
  proofs: BuyerPaymentProofRow[];
  installment: {
    deposit_kobo: number;
    balance_kobo: number;
    balance_due_at: string;
    status: string;
  } | null;
}

export interface VendorOrderRow {
  id: string;
  order_number: string;
  order_mode: string;
  status: string;
  delivery_state: string | null;
  delivery_city: string | null;
  subtotal_kobo: number;
  total_kobo: number;
  paid_kobo: number;
  total_weight_grams: number;
  created_at: string;
  items: Array<{
    id: string;
    title: string;
    variant_label: string;
    qty: number;
    weight_grams: number;
    line_total_kobo: number;
  }>;
}

export interface AdminPaymentProofRow {
  id: string;
  order_id: string;
  order_number: string;
  payment_reference: string;
  order_mode: string;
  order_status: string;
  order_total_kobo: number;
  payment_stage: string;
  amount_kobo: number;
  sender_name: string;
  sender_bank: string;
  bank_session_id: string;
  receipt_path: string;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  buyer_email: string;
  vendor_name: string;
  created_at: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(val: string): boolean {
  return UUID_REGEX.test(val);
}

export function useOrdersRealtimeSync(enabled = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || !isSupabaseConfigured || !supabase) return;

    const channel = supabase
      .channel('besidemall-orders-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        queryClient.invalidateQueries({ queryKey: ['my-orders'] });
        queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });
        queryClient.invalidateQueries({ queryKey: ['admin-payment-proofs'] });
        queryClient.invalidateQueries({ queryKey: ['catalog'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_proofs' }, () => {
        queryClient.invalidateQueries({ queryKey: ['my-orders'] });
        queryClient.invalidateQueries({ queryKey: ['admin-payment-proofs'] });
      })
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [enabled, queryClient]);
}

export function useQuoteCart(params: {
  items: Array<{ variant_id: string; qty: number }>;
  deliveryZoneCode: string;
  deliveryState: string;
  includeGiftWrap?: boolean;
  enabled: boolean;
}) {
  const allValidUuids =
    params.items.length > 0 && params.items.every((i) => isUuid(i.variant_id) && i.qty > 0);

  return useQuery<CartQuoteResponse | null>({
    queryKey: [
      'cart-quote',
      params.deliveryZoneCode,
      params.deliveryState,
      Boolean(params.includeGiftWrap),
      params.items,
    ],
    enabled: Boolean(params.enabled && allValidUuids && isSupabaseConfigured && supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase) return null;
      const { data, error } = await supabase.rpc('quote_cart', {
        p_items: params.items,
        p_delivery_zone_code: params.deliveryZoneCode,
        p_delivery_state: params.deliveryState,
        p_include_gift_wrap: Boolean(params.includeGiftWrap),
      });
      if (error) throw new Error(error.message);
      return data as CartQuoteResponse;
    },
  });
}

export function useCreateCheckoutSession() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      idempotencyKey?: string;
      items: CheckoutSessionItemInput[];
      paymentProvider: PaymentMethodOption;
      deliveryZoneCode: string;
      deliveryState: string;
      deliveryCity: string;
      deliveryAddress: string;
      recipientName: string;
      recipientPhone: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');

      const { data, error } = await supabase.rpc('create_checkout_session_orders_idempotent', {
        p_idempotency_key: input.idempotencyKey ?? null,
        p_items: input.items,
        p_payment_provider: input.paymentProvider,
        p_delivery_zone_code: input.deliveryZoneCode,
        p_delivery_state: input.deliveryState,
        p_delivery_city: input.deliveryCity,
        p_delivery_address: input.deliveryAddress,
        p_recipient_name: input.recipientName,
        p_recipient_phone: input.recipientPhone,
      });

      if (error) throw new Error(error.message);
      return data as CheckoutSessionResponse;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
      queryClient.invalidateQueries({ queryKey: ['vendor-catalog'] });
    },
  });
}

export function useSubmitBankTransferProof() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      orderId?: string | null;
      checkoutSessionId?: string | null;
      bankAccountId?: string | null;
      senderName: string;
      senderBank: string;
      bankSessionId: string;
      receiptPath: string;
      paymentStage?: 'full' | 'deposit' | 'balance' | 'pool_topup';
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');

      const { data, error } = await supabase.rpc('submit_bank_transfer_proof', {
        p_order_id: input.orderId ?? null,
        p_checkout_session_id: input.checkoutSessionId ?? null,
        p_bank_account_id: input.bankAccountId ?? null,
        p_sender_name: input.senderName,
        p_sender_bank: input.senderBank,
        p_bank_session_id: input.bankSessionId,
        p_receipt_path: input.receiptPath,
        p_payment_stage: input.paymentStage ?? 'full',
      });

      if (error) throw new Error(error.message);
      return data as { ok: boolean; proof_count: number; bank_session_id: string };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['admin-payment-proofs'] });
    },
  });
}

export function useBuyerCancelUnpaidOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (orderId: string) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('buyer_cancel_unpaid_order', {
        p_order_id: orderId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
  });
}

export function useMyOrders(enabled = true) {
  return useQuery<BuyerOrderRow[]>({
    queryKey: ['my-orders'],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_my_orders');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as BuyerOrderRow[]) : [];
    },
  });
}

export function useVendorOrders(enabled = true) {
  return useQuery<VendorOrderRow[]>({
    queryKey: ['vendor-orders'],
    enabled: Boolean(enabled && isSupabaseConfigured && supabase),
    staleTime: 10_000,
    queryFn: async () => {
      if (!supabase) return [];
      const { data, error } = await supabase.rpc('get_vendor_orders');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as VendorOrderRow[]) : [];
    },
  });
}

export function useVendorDecideOrder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      orderId: string;
      decision: 'accept' | 'reject';
      reason?: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('vendor_decide_order', {
        p_order_id: input.orderId,
        p_decision: input.decision,
        p_reason: input.reason ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
  });
}

export function useVendorStartPreparing() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (orderId: string) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('vendor_start_preparing', {
        p_order_id: orderId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
    },
  });
}

export function useAdminPaymentProofs() {
  return useQuery<AdminPaymentProofRow[]>({
    queryKey: ['admin-payment-proofs'],
    staleTime: 10_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) return [];
      const { data, error } = await supabase.rpc('get_admin_payment_proofs');
      if (error) throw new Error(error.message);
      return Array.isArray(data) ? (data as AdminPaymentProofRow[]) : [];
    },
  });
}

export function useVerifyPaymentProof() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: {
      proofId: string;
      decision: 'approved' | 'rejected';
      note?: string;
    }) => {
      if (!isSupabaseConfigured || !supabase) throw new Error('Supabase is not configured');
      const { data, error } = await supabase.rpc('verify_payment_proof', {
        p_proof_id: input.proofId,
        p_decision: input.decision,
        p_note: input.note ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-payment-proofs'] });
      queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });
      queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      queryClient.invalidateQueries({ queryKey: ['catalog'] });
    },
  });
}
