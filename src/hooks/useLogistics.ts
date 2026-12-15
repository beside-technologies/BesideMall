import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase.ts';

export interface RiderProfile {
  id: string;
  full_name: string;
  phone: string;
  agent_type: string;
  vehicle_type: 'bike' | 'car' | 'van' | 'interstate_bus';
  plate_number: string | null;
  assigned_zone_codes: string[];
  status: 'pending_review' | 'active' | 'paused_strikes' | 'suspended' | 'blacklisted';
  is_available: boolean;
  is_gift_eligible: boolean;
  overall_score: number;
  on_time_rate_pct: number;
  pod_compliance_pct: number;
  active_strikes: number;
  rating_count: number;
}

export interface RiderDispatchOffer {
  offer_id: string;
  assignment_id: string;
  order_id: string;
  order_number: string;
  vendor_name: string;
  pickup_city: string;
  pickup_state: string;
  delivery_city: string;
  delivery_state: string;
  total_weight_grams: number;
  is_gift_drop: boolean;
  offered_pay_kobo: number;
  wave: number;
  expires_at: string;
}

export interface RiderActiveJob {
  assignment_id: string;
  order_id: string;
  order_number: string;
  status: string;
  order_status: string;
  vendor_name: string;
  pickup_address: string;
  delivery_address: string;
  delivery_city: string;
  delivery_state: string;
  recipient_name: string | null;
  recipient_phone: string | null;
  total_weight_grams: number;
  is_gift_drop: boolean;
  trip_pay_kobo: number;
  messages: Array<{ id: string; sender_role: string; body: string; created_at: string }>;
}

export interface RiderQueryRow {
  id: string;
  category: string;
  summary: string;
  status: string;
  agent_response: string | null;
  verdict: string | null;
  fine_kobo: number;
  created_at: string;
}

export interface RiderPayoutRow {
  id: string;
  gross_kobo: number;
  fines_deducted_kobo: number;
  net_kobo: number;
  status: string;
  payout_reference: string | null;
  created_at: string;
}

export interface RiderDashboardData {
  agent: RiderProfile | null;
  offers: RiderDispatchOffer[];
  active_jobs: RiderActiveJob[];
  queries: RiderQueryRow[];
  payouts: RiderPayoutRow[];
}

export interface AdminLogisticsData {
  agents: Array<{
    id: string;
    full_name: string;
    phone: string;
    agent_type: string;
    vehicle_type: 'bike' | 'car' | 'van' | 'interstate_bus';
    plate_number: string | null;
    assigned_zone_codes: string[];
    status: 'pending_review' | 'active' | 'paused_strikes' | 'suspended' | 'blacklisted';
    is_available: boolean;
    is_gift_eligible: boolean;
    overall_score: number;
    active_strikes: number;
    created_at: string;
  }>;
  assignments: Array<{
    assignment_id: string;
    order_id: string;
    order_number: string;
    order_status: string;
    assignment_status: string;
    dispatch_mode: string;
    vendor_name: string;
    delivery_city: string | null;
    delivery_state: string | null;
    total_weight_grams: number;
    trip_pay_kobo: number;
    agent_id: string | null;
    agent_name: string | null;
    created_at: string;
  }>;
  queries: Array<{
    id: string;
    agent_id: string;
    agent_name: string;
    order_id: string | null;
    category: string;
    summary: string;
    status: string;
    agent_response: string | null;
    verdict: string | null;
    fine_kobo: number;
    created_at: string;
  }>;
  disputes: Array<{
    id: string;
    order_id: string;
    order_number: string;
    reason: string;
    status: string;
    fault_party: string | null;
    return_shipping_payer: string;
    return_shipping_kobo: number;
    refund_kobo: number;
    created_at: string;
  }>;
  vendor_payouts: Array<{
    id: string;
    vendor_id: string;
    vendor_name: string;
    gross_kobo: number;
    commission_kobo: number;
    net_kobo: number;
    status: string;
    payout_reference: string | null;
    created_at: string;
  }>;
  rider_payouts: Array<{
    id: string;
    agent_id: string;
    agent_name: string;
    gross_kobo: number;
    fines_deducted_kobo: number;
    net_kobo: number;
    status: string;
    payout_reference: string | null;
    created_at: string;
  }>;
}

export interface TrialBalanceData {
  accounts: Array<{
    code: string;
    name: string;
    account_type: string;
    debit_kobo: number;
    credit_kobo: number;
    net_kobo: number;
  }>;
  total_debit_kobo: number;
  total_credit_kobo: number;
  imbalance_kobo: number;
}

export function useLogisticsRealtimeSync(enabled = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || !isSupabaseConfigured || !supabase) return;

    const channel = supabase
      .channel('besidemall-logistics-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'delivery_assignments' }, () => {
        queryClient.invalidateQueries({ queryKey: ['rider-dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['admin-logistics'] });
        queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });
        queryClient.invalidateQueries({ queryKey: ['my-orders'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'dispatch_offers' }, () => {
        queryClient.invalidateQueries({ queryKey: ['rider-dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['admin-logistics'] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_handoff_messages' }, () => {
        queryClient.invalidateQueries({ queryKey: ['rider-dashboard'] });
        queryClient.invalidateQueries({ queryKey: ['vendor-orders'] });
      })
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [enabled, queryClient]);
}

// ---------------------------------------------------------------------------
// Rider Portal Hooks
// ---------------------------------------------------------------------------
export function useRiderDashboard() {
  return useQuery<RiderDashboardData>({
    queryKey: ['rider-dashboard'],
    staleTime: 10_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) {
        return { agent: null, offers: [], active_jobs: [], queries: [], payouts: [] };
      }
      const { data, error } = await supabase.rpc('get_rider_dashboard');
      if (error) throw new Error(error.message);
      const d = (data ?? {}) as Partial<RiderDashboardData>;
      return {
        agent: d.agent ?? null,
        offers: Array.isArray(d.offers) ? d.offers : [],
        active_jobs: Array.isArray(d.active_jobs) ? d.active_jobs : [],
        queries: Array.isArray(d.queries) ? d.queries : [],
        payouts: Array.isArray(d.payouts) ? d.payouts : [],
      };
    },
  });
}

export function useRiderToggleAvailability() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (isAvailable: boolean) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('rider_toggle_availability', {
        p_is_available: isAvailable,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['rider-dashboard'] }),
  });
}

export function useRiderRespondOffer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { offerId: string; action: 'accept' | 'decline' }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('rider_respond_dispatch_offer', {
        p_offer_id: input.offerId,
        p_action: input.action,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
      qc.invalidateQueries({ queryKey: ['admin-logistics'] });
    },
  });
}

export function useRiderConfirmPickup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      assignmentId: string;
      pickupCode: string;
      condition: 'intact' | 'minor_issue';
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('rider_confirm_pickup', {
        p_assignment_id: input.assignmentId,
        p_pickup_code: input.pickupCode,
        p_condition: input.condition,
      });
      if (error) throw new Error(error.message);
      const res = data as { ok: boolean; error?: string; attempts_remaining?: number };
      if (!res.ok) throw new Error(res.error || 'Pickup verification failed');
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
      qc.invalidateQueries({ queryKey: ['admin-logistics'] });
    },
  });
}

export function useRiderCompleteDelivery() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { assignmentId: string; deliveryPin: string; podPhotoPath: string }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('rider_complete_delivery', {
        p_assignment_id: input.assignmentId,
        p_delivery_pin: input.deliveryPin,
        p_pod_photo_path: input.podPhotoPath,
      });
      if (error) throw new Error(error.message);
      const res = data as { ok: boolean; error?: string };
      if (!res.ok) throw new Error(res.error || 'Delivery verification failed');
      return res;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
      qc.invalidateQueries({ queryKey: ['admin-logistics'] });
      qc.invalidateQueries({ queryKey: ['my-orders'] });
    },
  });
}

export function useRiderPingLocation() {
  return useMutation({
    mutationFn: async (input: {
      assignmentId: string;
      lat: number;
      lng: number;
      accuracyM?: number;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('rider_ping_location', {
        p_assignment_id: input.assignmentId,
        p_lat: input.lat,
        p_lng: input.lng,
        p_accuracy_m: input.accuracyM ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
  });
}

export function useSendHandoffMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { orderId: string; body: string }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('send_handoff_message', {
        p_order_id: input.orderId,
        p_body: input.body,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
      qc.invalidateQueries({ queryKey: ['vendor-orders'] });
    },
  });
}

export function useVendorMarkReadyForPickup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      orderId: string;
      photoPath: string;
      measuredWeightGrams: number;
      notes?: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('vendor_mark_ready_for_pickup', {
        p_order_id: input.orderId,
        p_photo_path: input.photoPath,
        p_measured_weight_grams: input.measuredWeightGrams,
        p_notes: input.notes ?? null,
      });
      if (error) throw new Error(error.message);
      return data as {
        assignment_id: string;
        pickup_handover_code: string;
        weight_variance_flagged: boolean;
        offers_created: number;
      };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vendor-orders'] });
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
      qc.invalidateQueries({ queryKey: ['admin-logistics'] });
    },
  });
}

// ---------------------------------------------------------------------------
// Admin Logistics, Agent Creation & Ledger / Payout Hooks
// ---------------------------------------------------------------------------
export function useAdminLogisticsConsole() {
  return useQuery<AdminLogisticsData>({
    queryKey: ['admin-logistics'],
    staleTime: 10_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) {
        return {
          agents: [],
          assignments: [],
          queries: [],
          disputes: [],
          vendor_payouts: [],
          rider_payouts: [],
        };
      }
      const { data, error } = await supabase.rpc('get_admin_logistics_console');
      if (error) throw new Error(error.message);
      const d = (data ?? {}) as Partial<AdminLogisticsData>;
      return {
        agents: Array.isArray(d.agents) ? d.agents : [],
        assignments: Array.isArray(d.assignments) ? d.assignments : [],
        queries: Array.isArray(d.queries) ? d.queries : [],
        disputes: Array.isArray(d.disputes) ? d.disputes : [],
        vendor_payouts: Array.isArray(d.vendor_payouts) ? d.vendor_payouts : [],
        rider_payouts: Array.isArray(d.rider_payouts) ? d.rider_payouts : [],
      };
    },
  });
}

export function useLedgerTrialBalance() {
  return useQuery<TrialBalanceData>({
    queryKey: ['ledger-trial-balance'],
    staleTime: 15_000,
    queryFn: async () => {
      if (!isSupabaseConfigured || !supabase) {
        return { accounts: [], total_debit_kobo: 0, total_credit_kobo: 0, imbalance_kobo: 0 };
      }
      const { data, error } = await supabase.rpc('get_ledger_trial_balance');
      if (error) throw new Error(error.message);
      return data as TrialBalanceData;
    },
  });
}

export function useAdminCreateAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      email: string;
      fullName: string;
      phone: string;
      agentType: 'in_house_rider' | 'freelance_rider' | 'courier_partner';
      vehicleType: 'bike' | 'car' | 'van' | 'interstate_bus';
      plateNumber?: string;
      assignedZoneCodes?: string[];
      guarantorName?: string;
      guarantorPhone?: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.functions.invoke('admin-create-agent', {
        body: input,
      });
      if (error) throw new Error(error.message);
      const res = data as { ok?: boolean; error?: string; invited?: boolean };
      if (!res?.ok) throw new Error(res?.error || 'Could not create delivery agent');
      return res;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-logistics'] }),
  });
}

export function useAdminManageDeliveryAgent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      agentId: string;
      status?: 'pending_review' | 'active' | 'paused_strikes' | 'suspended' | 'blacklisted';
      vehicleType?: 'bike' | 'car' | 'van' | 'interstate_bus';
      assignedZoneCodes?: string[];
      isGiftEligible?: boolean;
      note?: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('admin_manage_delivery_agent', {
        p_agent_id: input.agentId,
        p_status: input.status ?? null,
        p_vehicle_type: input.vehicleType ?? null,
        p_assigned_zone_codes: input.assignedZoneCodes ?? null,
        p_is_gift_eligible: input.isGiftEligible ?? null,
        p_note: input.note ?? null,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-logistics'] }),
  });
}

export function useAdminManualAssignRider() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { orderId: string; agentId: string }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('admin_manual_assign_rider', {
        p_order_id: input.orderId,
        p_agent_id: input.agentId,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-logistics'] });
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
    },
  });
}

export function useAdjudicateRiderQuery() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      queryId: string;
      verdict: 'cleared' | 'warning_strike' | 'fine_deducted' | 'suspended' | 'blacklisted';
      fineKobo?: number;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('adjudicate_rider_query', {
        p_query_id: input.queryId,
        p_verdict: input.verdict,
        p_fine_kobo: input.fineKobo ?? 0,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-logistics'] }),
  });
}

export function useReleaseEscrowAndPayouts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input?: { orderId?: string | null; forceImmediate?: boolean }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('release_escrow_and_generate_payouts', {
        p_order_id: input?.orderId ?? null,
        p_force_immediate: input?.forceImmediate ?? false,
      });
      if (error) throw new Error(error.message);
      return data as { ok: boolean; orders_released: number };
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-logistics'] });
      qc.invalidateQueries({ queryKey: ['ledger-trial-balance'] });
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
    },
  });
}

export function useMarkPayoutPaid() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      payoutType: 'vendor' | 'rider';
      payoutId: string;
      payoutReference: string;
    }) => {
      if (!supabase) throw new Error('Supabase not configured');
      const { data, error } = await supabase.rpc('mark_payout_paid', {
        p_payout_type: input.payoutType,
        p_payout_id: input.payoutId,
        p_payout_reference: input.payoutReference,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-logistics'] });
      qc.invalidateQueries({ queryKey: ['ledger-trial-balance'] });
      qc.invalidateQueries({ queryKey: ['rider-dashboard'] });
    },
  });
}
