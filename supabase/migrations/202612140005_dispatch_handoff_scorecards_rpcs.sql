-- =============================================================================
-- BesideMall Migration 0005: Automatic Smart Dispatch, Live Vendor <-> Rider
-- Handoff, Scale Weight Verification, Rider Queries & Per-Transaction Disputes
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

-- 1. VENDOR PRE-DISPATCH PHOTO + DIGITAL SCALE WEIGHT + AUTO-DISPATCH WAVE 1
CREATE OR REPLACE FUNCTION public.vendor_mark_ready_for_pickup(
  p_order_id UUID,
  p_photo_path TEXT,
  p_measured_weight_grams BIGINT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order RECORD;
  v_plat RECORD;
  v_shortfall_pct NUMERIC(6,2);
  v_flagged BOOLEAN := false;
  v_pickup_code CHAR(4);
  v_delivery_pin CHAR(4);
  v_assignment_id UUID;
BEGIN
  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  SELECT o.*, v.owner_user_id
  INTO v_order
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF v_order IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.owner_user_id <> (SELECT auth.uid()) AND NOT (SELECT private.is_staff()) THEN
    RAISE EXCEPTION 'Only the assigned vendor can mark this order ready';
  END IF;

  v_shortfall_pct := ((v_order.total_weight_grams - p_measured_weight_grams)::NUMERIC / GREATEST(1, v_order.total_weight_grams)) * 100.0;
  v_flagged := v_shortfall_pct > COALESCE(v_plat.weight_tolerance_pct, 2.00);

  INSERT INTO public.pre_dispatch_proofs (
    order_id, vendor_id, photo_path, measured_weight_grams, weight_variance_flagged, notes
  )
  VALUES (
    p_order_id, v_order.vendor_id, p_photo_path, p_measured_weight_grams, v_flagged, p_notes
  )
  ON CONFLICT (order_id) DO UPDATE
    SET photo_path = EXCLUDED.photo_path,
        measured_weight_grams = EXCLUDED.measured_weight_grams,
        weight_variance_flagged = EXCLUDED.weight_variance_flagged,
        notes = EXCLUDED.notes;

  v_pickup_code := LPAD(FLOOR(1000 + RANDOM() * 9000)::INT::TEXT, 4, '0');
  v_delivery_pin := LPAD(FLOOR(1000 + RANDOM() * 9000)::INT::TEXT, 4, '0');

  INSERT INTO public.delivery_assignments (
    order_id, dispatch_mode, status, pickup_handover_code, delivery_pin,
    wave2_starts_at, ops_escalate_at
  )
  VALUES (
    p_order_id, 'auto_wave_1', 'broadcasting', v_pickup_code, v_delivery_pin,
    now() + (COALESCE(v_plat.wave1_duration_mins, 5) || ' minutes')::INTERVAL,
    now() + (COALESCE(v_plat.ops_escalation_timeout_mins, 15) || ' minutes')::INTERVAL
  )
  ON CONFLICT (order_id) DO UPDATE
    SET status = 'broadcasting',
        broadcast_started_at = now()
  RETURNING id INTO v_assignment_id;

  UPDATE public.orders
  SET status = 'ready_for_pickup', updated_at = now()
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'assignment_id', v_assignment_id,
    'pickup_handover_code', v_pickup_code,
    'weight_variance_flagged', v_flagged
  );
END;
$$;

-- 2. ATOMIC RIDER ACCEPTANCE (FOR UPDATE SKIP LOCKED + GIFT & WEIGHT ELIGIBILITY)
CREATE OR REPLACE FUNCTION public.rider_accept_assignment(p_assignment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_agent RECORD;
  v_assign RECORD;
  v_order RECORD;
  v_plat RECORD;
  v_total_kg NUMERIC(10,2);
BEGIN
  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_agent FROM public.delivery_agents WHERE user_id = (SELECT auth.uid());

  IF v_agent IS NULL OR v_agent.status <> 'active' THEN
    RAISE EXCEPTION 'Only active verified Delivery Agents can accept jobs';
  END IF;

  SELECT * INTO v_assign
  FROM public.delivery_assignments
  WHERE id = p_assignment_id AND status = 'broadcasting'
  FOR UPDATE SKIP LOCKED;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Job already claimed by another rider or unavailable';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_assign.order_id;
  v_total_kg := v_order.total_weight_grams::NUMERIC / 1000.0;

  IF v_total_kg > COALESCE(v_plat.max_bike_weight_kg, 25.00) AND v_agent.vehicle_type = 'bike' THEN
    RAISE EXCEPTION 'Order weight (% kg) exceeds max bike limit (% kg); Car/Van required', v_total_kg, v_plat.max_bike_weight_kg;
  END IF;

  IF v_order.hide_prices_from_recipient AND NOT v_agent.is_gift_eligible THEN
    RAISE EXCEPTION 'Gift Drop orders require Gift-Eligible rider status';
  END IF;

  UPDATE public.delivery_assignments
  SET agent_id = v_agent.id,
      status = 'accepted',
      accepted_at = now()
  WHERE id = v_assign.id;

  UPDATE public.orders
  SET status = 'rider_assigned', updated_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'assignment_id', v_assign.id,
    'order_id', v_order.id,
    'agent_name', v_agent.full_name,
    'plate_number', v_agent.plate_number
  );
END;
$$;

-- 3. 2-WAY PICKUP HANDSHAKE (STOPS VENDOR PREP CLOCK, STARTS RIDER TRANSIT CLOCK)
CREATE OR REPLACE FUNCTION public.rider_confirm_pickup(
  p_assignment_id UUID,
  p_pickup_code TEXT,
  p_condition TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_assign RECORD;
BEGIN
  IF p_condition NOT IN ('intact', 'minor_issue') THEN
    RAISE EXCEPTION 'Invalid pickup condition';
  END IF;

  SELECT da.* INTO v_assign
  FROM public.delivery_assignments da
  JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE da.id = p_assignment_id AND ag.user_id = (SELECT auth.uid())
  FOR UPDATE OF da;

  IF v_assign IS NULL THEN RAISE EXCEPTION 'Assigned delivery not found'; END IF;
  IF TRIM(p_pickup_code) <> v_assign.pickup_handover_code THEN
    RAISE EXCEPTION 'Invalid 4-digit Vendor pickup handover code';
  END IF;

  UPDATE public.delivery_assignments
  SET status = 'in_transit',
      pickup_condition = p_condition,
      picked_up_at = now()
  WHERE id = v_assign.id;

  UPDATE public.orders
  SET status = 'in_transit', updated_at = now()
  WHERE id = v_assign.order_id;

  RETURN jsonb_build_object('assignment_id', v_assign.id, 'picked_up_at', now());
END;
$$;

-- 4. RECIPIENT 4-DIGIT PIN + PHOTO POD COMPLETION (STARTS ESCROW INSPECTION CLOCK)
CREATE OR REPLACE FUNCTION public.rider_complete_delivery(
  p_assignment_id UUID,
  p_delivery_pin TEXT,
  p_pod_photo_path TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_assign RECORD;
  v_plat RECORD;
  v_escrow_release TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  SELECT da.* INTO v_assign
  FROM public.delivery_assignments da
  JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE da.id = p_assignment_id AND ag.user_id = (SELECT auth.uid())
  FOR UPDATE OF da;

  IF v_assign IS NULL THEN RAISE EXCEPTION 'Assigned delivery not found'; END IF;
  IF TRIM(p_delivery_pin) <> v_assign.delivery_pin THEN
    RAISE EXCEPTION 'Invalid 4-digit recipient delivery PIN';
  END IF;

  v_escrow_release := now() + (COALESCE(v_plat.escrow_inspection_hours, 24) || ' hours')::INTERVAL;

  UPDATE public.delivery_assignments
  SET status = 'delivered',
      pod_photo_path = p_pod_photo_path,
      delivered_at = now()
  WHERE id = v_assign.id;

  UPDATE public.orders
  SET status = 'delivered',
      escrow_release_at = v_escrow_release,
      updated_at = now()
  WHERE id = v_assign.order_id;

  RETURN jsonb_build_object('assignment_id', v_assign.id, 'escrow_release_at', v_escrow_release);
END;
$$;

-- 5. FORMAL RIDER QUERY ADJUDICATION & DYNAMIC N-STRIKE AUTO-PAUSE
CREATE OR REPLACE FUNCTION public.adjudicate_rider_query(
  p_query_id UUID,
  p_verdict TEXT,
  p_fine_kobo BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_query RECORD;
  v_plat RECORD;
  v_strikes INT;
  v_new_status TEXT;
BEGIN
  IF NOT ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('ops_manager'))) THEN
    RAISE EXCEPTION 'Only Owner or Ops Manager can adjudicate rider queries';
  END IF;

  IF p_verdict NOT IN ('cleared', 'warning_strike', 'fine_deducted', 'suspended', 'blacklisted') THEN
    RAISE EXCEPTION 'Invalid query verdict';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_query FROM public.delivery_agent_queries WHERE id = p_query_id FOR UPDATE;
  IF v_query IS NULL THEN RAISE EXCEPTION 'Query not found'; END IF;

  UPDATE public.delivery_agent_queries
  SET status = 'resolved',
      verdict = p_verdict,
      fine_kobo = GREATEST(0, p_fine_kobo),
      adjudicated_by = (SELECT auth.uid()),
      resolved_at = now()
  WHERE id = p_query_id;

  IF p_verdict IN ('warning_strike', 'fine_deducted', 'suspended', 'blacklisted') THEN
    UPDATE public.delivery_agents
    SET active_strikes = active_strikes + 1,
        updated_at = now()
    WHERE id = v_query.agent_id
    RETURNING active_strikes INTO v_strikes;

    v_new_status := CASE
      WHEN p_verdict = 'blacklisted' THEN 'blacklisted'
      WHEN p_verdict = 'suspended' THEN 'suspended'
      WHEN v_strikes >= COALESCE(v_plat.rider_strike_limit, 3) THEN 'paused_strikes'
      ELSE 'active'
    END;

    UPDATE public.delivery_agents SET status = v_new_status WHERE id = v_query.agent_id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES ((SELECT auth.uid()), 'adjudicate_rider_query_' || p_verdict, 'delivery_agent_query', p_query_id::TEXT, 'Fine: ' || p_fine_kobo);

  RETURN jsonb_build_object('query_id', p_query_id, 'verdict', p_verdict, 'agent_status', COALESCE(v_new_status, 'active'));
END;
$$;

-- 6. PER-TRANSACTION DISPUTE & RETURN SHIPPING ATTRIBUTION
CREATE OR REPLACE FUNCTION public.resolve_order_dispute(
  p_dispute_id UUID,
  p_fault_party TEXT,
  p_return_shipping_payer TEXT,
  p_return_shipping_kobo BIGINT,
  p_refund_kobo BIGINT,
  p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_dispute RECORD;
  v_order RECORD;
BEGIN
  IF NOT ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('ops_manager')) OR (SELECT private.has_staff_role('finance_controller'))) THEN
    RAISE EXCEPTION 'Insufficient permission to resolve dispute';
  END IF;

  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF v_dispute IS NULL THEN RAISE EXCEPTION 'Dispute not found'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_dispute.order_id FOR UPDATE;

  UPDATE public.disputes
  SET fault_party = p_fault_party,
      return_shipping_payer = p_return_shipping_payer,
      return_shipping_kobo = GREATEST(0, p_return_shipping_kobo),
      refund_kobo = GREATEST(0, p_refund_kobo),
      status = CASE WHEN p_refund_kobo > 0 THEN 'resolved_refund' ELSE 'resolved_released' END,
      resolution_note = p_note,
      resolved_by = (SELECT auth.uid()),
      resolved_at = now()
  WHERE id = p_dispute_id;

  IF p_refund_kobo > 0 THEN
    PERFORM public.credit_wallet_ledger(
      v_order.buyer_user_id,
      'dispute-refund-' || p_dispute_id::TEXT,
      'dispute_refund',
      p_refund_kobo,
      v_order.order_number,
      'Dispute refund (' || p_return_shipping_payer || ' pays return shipping)'
    );
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES ((SELECT auth.uid()), 'resolve_dispute', 'dispute', p_dispute_id::TEXT, p_note);

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'return_shipping_payer', p_return_shipping_payer);
END;
$$;
