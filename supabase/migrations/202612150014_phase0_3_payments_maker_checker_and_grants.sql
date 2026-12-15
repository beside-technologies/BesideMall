-- =============================================================================
-- BesideMall Migration 0014: Phase 0 Part 3 — Maker-Checker, Payments, Webhook & Grants
-- Covers audit items S1, S3, S11, S12 (runs after 0012 and 0013).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 9. ENFORCEABLE MAKER-CHECKER, HARDENED PAYMENT PROOF & TRANSACTIONAL WEBHOOK (S3, S11, S12)
-- -----------------------------------------------------------------------------
ALTER TABLE public.maker_checker_approvals
  ADD COLUMN IF NOT EXISTS executed_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "Staff manage maker checker queue" ON public.maker_checker_approvals;
DROP POLICY IF EXISTS maker_checker_scoped_select ON public.maker_checker_approvals;
CREATE POLICY maker_checker_scoped_select ON public.maker_checker_approvals
  FOR SELECT TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin'])));

CREATE OR REPLACE FUNCTION public.request_maker_checker_approval(
  p_action_type TEXT,
  p_entity_id TEXT,
  p_summary TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: authorized finance/ops staff required to initiate maker-checker request';
  END IF;

  INSERT INTO public.maker_checker_approvals (
    action_type, entity_id, summary, payload, maker_user_id, status
  )
  VALUES (
    p_action_type, p_entity_id, p_summary, COALESCE(p_payload, '{}'::jsonb), v_uid, 'pending_second_approval'
  )
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'maker_checker_requested_' || p_action_type, 'maker_checker_approval', v_id::TEXT, p_summary);

  RETURN jsonb_build_object('approval_id', v_id, 'status', 'pending_second_approval', 'maker_user_id', v_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_maker_checker_approval(
  p_approval_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_row RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner or Finance role required to approve maker-checker requests';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision: must be approved or rejected';
  END IF;

  SELECT * INTO v_row
  FROM public.maker_checker_approvals
  WHERE id = p_approval_id
  FOR UPDATE;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Maker-checker approval request not found';
  END IF;

  IF v_row.status <> 'pending_second_approval' THEN
    RAISE EXCEPTION 'Request is already %', v_row.status;
  END IF;

  IF v_row.maker_user_id IS NOT DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Dual-control violation: maker cannot approve or reject their own request';
  END IF;

  UPDATE public.maker_checker_approvals
  SET checker_user_id = v_uid,
      status = p_decision,
      checker_note = p_note,
      decided_at = now()
  WHERE id = p_approval_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'maker_checker_' || p_decision, 'maker_checker_approval', p_approval_id::TEXT, p_note);

  RETURN jsonb_build_object(
    'approval_id', p_approval_id,
    'status', p_decision,
    'checker_user_id', v_uid
  );
END;
$$;

CREATE OR REPLACE FUNCTION private.consume_maker_checker_approval(
  p_approval_id UUID,
  p_expected_action TEXT,
  p_expected_entity_id TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF p_approval_id IS NULL THEN
    RAISE EXCEPTION 'Maker-checker approval_id is required for action %', p_expected_action;
  END IF;

  SELECT * INTO v_row
  FROM public.maker_checker_approvals
  WHERE id = p_approval_id
  FOR UPDATE;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Maker-checker approval % not found', p_approval_id;
  END IF;

  IF v_row.status <> 'approved' OR v_row.checker_user_id IS NULL OR v_row.checker_user_id IS NOT DISTINCT FROM v_row.maker_user_id THEN
    RAISE EXCEPTION 'Maker-checker approval % is not validly approved by a distinct checker', p_approval_id;
  END IF;

  IF v_row.executed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Maker-checker approval % has already been consumed', p_approval_id;
  END IF;

  IF v_row.action_type IS DISTINCT FROM p_expected_action OR v_row.entity_id IS DISTINCT FROM p_expected_entity_id THEN
    RAISE EXCEPTION 'Maker-checker approval % does not match expected action/entity', p_approval_id;
  END IF;

  UPDATE public.maker_checker_approvals
  SET executed_at = now()
  WHERE id = p_approval_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION private.consume_maker_checker_approval(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.execute_manual_ledger_credit(
  p_approval_id UUID,
  p_user_id UUID,
  p_delta_kobo BIGINT,
  p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_new_balance BIGINT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner or Finance role required';
  END IF;

  PERFORM private.consume_maker_checker_approval(p_approval_id, 'manual_ledger_credit', p_user_id::TEXT);

  v_new_balance := public.credit_wallet_ledger(
    p_user_id,
    'mc-credit-' || p_approval_id::TEXT,
    'admin_adjustment',
    p_delta_kobo,
    p_approval_id::TEXT,
    COALESCE(p_note, 'Maker-checker approved wallet adjustment')
  );

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'execute_manual_ledger_credit', 'wallet_ledger', p_user_id::TEXT, 'Approval ' || p_approval_id::TEXT);

  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id, 'balance_after_kobo', v_new_balance);
END;
$$;

-- Drop legacy 6-arg resolve_order_dispute and replace with maker-checker gated version
DROP FUNCTION IF EXISTS public.resolve_order_dispute(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT);

CREATE OR REPLACE FUNCTION public.resolve_order_dispute(
  p_dispute_id UUID,
  p_fault_party TEXT,
  p_return_shipping_payer TEXT,
  p_return_shipping_kobo BIGINT,
  p_refund_kobo BIGINT,
  p_note TEXT,
  p_approval_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_dispute RECORD;
  v_order RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Insufficient permission to resolve dispute';
  END IF;

  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF v_dispute IS NULL THEN RAISE EXCEPTION 'Dispute not found'; END IF;
  IF v_dispute.status NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'Dispute is already resolved (%)', v_dispute.status;
  END IF;

  -- High-value refunds (>= NGN 50,000 = 5,000,000 kobo) require distinct maker-checker approval
  IF GREATEST(0, COALESCE(p_refund_kobo, 0)) >= 5000000 THEN
    PERFORM private.consume_maker_checker_approval(p_approval_id, 'high_value_refund', p_dispute_id::TEXT);
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_dispute.order_id FOR UPDATE;

  UPDATE public.disputes
  SET fault_party = p_fault_party,
      return_shipping_payer = p_return_shipping_payer,
      return_shipping_kobo = GREATEST(0, COALESCE(p_return_shipping_kobo, 0)),
      refund_kobo = GREATEST(0, COALESCE(p_refund_kobo, 0)),
      status = CASE WHEN COALESCE(p_refund_kobo, 0) > 0 THEN 'resolved_refund' ELSE 'resolved_released' END,
      resolution_note = p_note,
      resolved_by = v_uid,
      resolved_at = now()
  WHERE id = p_dispute_id;

  IF COALESCE(p_refund_kobo, 0) > 0 THEN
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
  VALUES (v_uid, 'resolve_dispute', 'dispute', p_dispute_id::TEXT, p_note);

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'return_shipping_payer', p_return_shipping_payer);
END;
$$;

-- Harden adjudicate_rider_query with null-safe auth & narrow roles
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
  v_uid UUID;
  v_query RECORD;
  v_plat RECORD;
  v_strikes INT;
  v_new_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RAISE EXCEPTION 'Only Owner, Ops Manager, or Logistics Lead can adjudicate rider queries';
  END IF;

  IF p_verdict NOT IN ('cleared', 'warning_strike', 'fine_deducted', 'suspended', 'blacklisted') THEN
    RAISE EXCEPTION 'Invalid query verdict';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_query FROM public.delivery_agent_queries WHERE id = p_query_id FOR UPDATE;
  IF v_query IS NULL THEN RAISE EXCEPTION 'Query not found'; END IF;
  IF v_query.status = 'resolved' THEN RAISE EXCEPTION 'Query already resolved'; END IF;

  UPDATE public.delivery_agent_queries
  SET status = 'resolved',
      verdict = p_verdict,
      fine_kobo = GREATEST(0, COALESCE(p_fine_kobo, 0)),
      adjudicated_by = v_uid,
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
  VALUES (v_uid, 'adjudicate_rider_query_' || p_verdict, 'delivery_agent_query', p_query_id::TEXT, 'Fine: ' || COALESCE(p_fine_kobo, 0));

  RETURN jsonb_build_object('query_id', p_query_id, 'verdict', p_verdict, 'agent_status', COALESCE(v_new_status, 'active'));
END;
$$;

-- Helper: consume active stock holds cleanly (decrements both stock_qty and reserved_qty)
CREATE OR REPLACE FUNCTION private.consume_order_stock_holds(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hold RECORD;
BEGIN
  FOR v_hold IN
    SELECT * FROM public.stock_holds
    WHERE order_id = p_order_id AND status = 'active'
    FOR UPDATE
  LOOP
    UPDATE public.product_variants
    SET stock_qty = GREATEST(0, stock_qty - v_hold.qty),
        reserved_qty = GREATEST(0, reserved_qty - v_hold.qty)
    WHERE id = v_hold.variant_id;

    UPDATE public.stock_holds
    SET status = 'consumed'
    WHERE id = v_hold.id;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.consume_order_stock_holds(UUID) FROM PUBLIC, anon, authenticated;

-- Harden verify_payment_proof (S12: check order state, cumulative paid >= total, consume stock)
CREATE OR REPLACE FUNCTION public.verify_payment_proof(
  p_proof_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_proof RECORD;
  v_order RECORD;
  v_plan RECORD;
  v_new_paid BIGINT;
  v_next_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Only Owner or Finance role can verify payment proofs';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT * INTO v_proof FROM public.payment_proofs WHERE id = p_proof_id FOR UPDATE;
  IF v_proof IS NULL THEN RAISE EXCEPTION 'Payment proof not found'; END IF;
  IF v_proof.status <> 'pending' THEN RAISE EXCEPTION 'Payment proof already reviewed'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_proof.order_id FOR UPDATE;
  IF v_order IS NULL THEN RAISE EXCEPTION 'Associated order not found'; END IF;

  IF p_decision = 'approved'
     AND v_order.status NOT IN ('awaiting_payment', 'awaiting_verification', 'deposit_paid') THEN
    RAISE EXCEPTION 'Order status % cannot accept payment approval', v_order.status;
  END IF;

  UPDATE public.payment_proofs
  SET status = p_decision,
      reviewed_by = v_uid,
      review_note = p_note,
      reviewed_at = now()
  WHERE id = p_proof_id;

  IF p_decision = 'approved' THEN
    v_new_paid := v_order.paid_kobo + v_proof.amount_kobo;

    IF v_order.order_mode = 'lock_pay' THEN
      SELECT * INTO v_plan FROM public.installment_plans WHERE order_id = v_order.id FOR UPDATE;
      IF v_new_paid >= v_order.total_kobo THEN
        UPDATE public.installment_plans
        SET status = 'completed', balance_paid_at = now(), updated_at = now()
        WHERE id = v_plan.id;
        PERFORM private.consume_order_stock_holds(v_order.id);
        v_next_status := 'ready_for_prep';
      ELSIF v_plan IS NOT NULL AND v_new_paid >= v_plan.deposit_kobo THEN
        UPDATE public.installment_plans
        SET status = 'deposit_paid', deposit_verified_at = now(), updated_at = now()
        WHERE id = v_plan.id;
        UPDATE public.stock_holds
        SET hold_type = 'installment_reserved', expires_at = v_plan.grace_expires_at
        WHERE order_id = v_order.id AND status = 'active';
        v_next_status := 'deposit_paid';
      ELSE
        v_next_status := 'awaiting_payment';
      END IF;
    ELSE
      IF v_new_paid >= v_order.total_kobo THEN
        PERFORM private.consume_order_stock_holds(v_order.id);
        v_next_status := CASE WHEN v_order.order_mode = 'group_buy' THEN 'pool_waiting' ELSE 'ready_for_prep' END;
      ELSE
        -- Never advance underpaid non-installment orders to prep
        v_next_status := 'awaiting_payment';
      END IF;
    END IF;

    UPDATE public.orders
    SET paid_kobo = v_new_paid,
        status = v_next_status,
        updated_at = now()
    WHERE id = v_order.id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'verify_payment_proof_' || p_decision, 'payment_proof', p_proof_id::TEXT, p_note);

  RETURN jsonb_build_object(
    'proof_id', p_proof_id,
    'decision', p_decision,
    'order_id', v_order.id,
    'order_status', COALESCE(v_next_status, v_order.status)
  );
END;
$$;

-- S3: Transactional, idempotent payment webhook RPC (service_role ONLY)
CREATE OR REPLACE FUNCTION public.apply_payment_webhook(
  p_provider TEXT,
  p_event_id TEXT,
  p_event_type TEXT,
  p_reference TEXT,
  p_amount_kobo BIGINT,
  p_currency TEXT,
  p_gateway_status TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_row_id UUID;
  v_order RECORD;
  v_plan RECORD;
  v_new_paid BIGINT;
  v_next_status TEXT;
BEGIN
  IF NOT (SELECT private.is_privileged_db_role()) THEN
    RAISE EXCEPTION 'Forbidden: apply_payment_webhook is restricted to service_role';
  END IF;

  -- Atomic idempotency guard backed by UNIQUE(event_id)
  INSERT INTO public.payment_webhook_events (
    provider, event_id, event_type, reference, amount_kobo, status, payload
  )
  VALUES (
    p_provider, p_event_id, p_event_type, p_reference, p_amount_kobo, 'received', COALESCE(p_payload, '{}'::jsonb)
  )
  ON CONFLICT (event_id) DO NOTHING
  RETURNING id INTO v_event_row_id;

  IF v_event_row_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'deduplicated', true, 'event_id', p_event_id);
  END IF;

  IF p_event_type <> 'charge.success' THEN
    UPDATE public.payment_webhook_events SET status = 'ignored' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'ignored_event_type');
  END IF;

  IF pg_catalog.upper(COALESCE(p_currency, '')) <> 'NGN'
     OR pg_catalog.lower(COALESCE(p_gateway_status, '')) <> 'success'
     OR COALESCE(p_amount_kobo, 0) <= 0
     OR p_reference IS NULL OR pg_catalog.btrim(p_reference) = '' THEN
    UPDATE public.payment_webhook_events SET status = 'rejected_validation' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', false, 'event_id', p_event_id, 'error', 'Invalid currency, gateway status, amount, or reference');
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE payment_reference = p_reference
  FOR UPDATE;

  IF v_order IS NULL THEN
    UPDATE public.payment_webhook_events SET status = 'order_not_found' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'order_not_found');
  END IF;

  -- Late payment on expired/cancelled order: credit wallet instead of reviving dead order
  IF v_order.status IN ('cancelled', 'refunded', 'refunded_wallet', 'vendor_rejected') THEN
    PERFORM public.credit_wallet_ledger(
      v_order.buyer_user_id,
      'late-pay-' || p_event_id,
      'admin_adjustment',
      p_amount_kobo,
      v_order.order_number,
      'Late payment received after order cancellation; credited to wallet'
    );

    UPDATE public.payment_webhook_events SET status = 'late_credited_wallet' WHERE id = v_event_row_id;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
    VALUES (NULL, 'late_payment_wallet_credit', 'orders', v_order.id::TEXT, 'Event ' || p_event_id || ' (+' || p_amount_kobo || ' kobo)');

    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'late_credited_wallet', 'order_id', v_order.id);
  END IF;

  -- Only advance from payment-eligible states
  IF v_order.status NOT IN ('awaiting_payment', 'awaiting_verification', 'deposit_paid') THEN
    UPDATE public.payment_webhook_events SET status = 'ignored_order_state' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'ignored_order_state', 'order_status', v_order.status);
  END IF;

  v_new_paid := v_order.paid_kobo + p_amount_kobo;

  IF v_order.order_mode = 'lock_pay' THEN
    SELECT * INTO v_plan FROM public.installment_plans WHERE order_id = v_order.id FOR UPDATE;
    IF v_new_paid >= v_order.total_kobo THEN
      IF v_plan IS NOT NULL THEN
        UPDATE public.installment_plans
        SET status = 'completed', balance_paid_at = now(), updated_at = now()
        WHERE id = v_plan.id;
      END IF;
      PERFORM private.consume_order_stock_holds(v_order.id);
      v_next_status := 'ready_for_prep';
    ELSIF v_plan IS NOT NULL AND v_new_paid >= v_plan.deposit_kobo THEN
      UPDATE public.installment_plans
      SET status = 'deposit_paid', deposit_verified_at = now(), updated_at = now()
      WHERE id = v_plan.id;
      UPDATE public.stock_holds
      SET hold_type = 'installment_reserved', expires_at = v_plan.grace_expires_at
      WHERE order_id = v_order.id AND status = 'active';
      v_next_status := 'deposit_paid';
    ELSE
      v_next_status := 'awaiting_payment';
    END IF;
  ELSE
    IF v_new_paid >= v_order.total_kobo THEN
      PERFORM private.consume_order_stock_holds(v_order.id);
      v_next_status := CASE WHEN v_order.order_mode = 'group_buy' THEN 'pool_waiting' ELSE 'ready_for_prep' END;
    ELSE
      -- Partial payment on a standard order does NOT become deposit_paid
      v_next_status := 'awaiting_payment';
    END IF;
  END IF;

  UPDATE public.orders
  SET paid_kobo = v_new_paid,
      status = v_next_status,
      payment_provider = CASE WHEN p_provider = 'paystack' THEN 'paystack' ELSE payment_provider END,
      updated_at = now()
  WHERE id = v_order.id;

  UPDATE public.payment_webhook_events SET status = 'processed' WHERE id = v_event_row_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (
    NULL,
    'payment_webhook_settled',
    'orders',
    v_order.id::TEXT,
    'Verified ' || p_provider || ' ' || p_event_id || ' ref=' || p_reference || ' (+' || p_amount_kobo || ' kobo -> ' || v_next_status || ')'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'event_id', p_event_id,
    'order_id', v_order.id,
    'paid_kobo', v_new_paid,
    'order_status', v_next_status
  );
END;
$$;

-- Harden get_wallet_balance_kobo with null-safe auth
CREATE OR REPLACE FUNCTION public.get_wallet_balance_kobo(p_user_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Unauthorized wallet balance lookup';
  END IF;

  RETURN (
    SELECT COALESCE(SUM(delta_kobo), 0)::BIGINT
    FROM public.wallet_ledger_entries
    WHERE user_id = p_user_id
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 11. EXPLICIT LEAST-PRIVILEGE FUNCTION EXECUTION RE-GRANTS (S1)
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Authenticated user/vendor/rider/staff RPCs (all self-verify auth.uid() & role)
GRANT EXECUTE ON FUNCTION public.get_my_portal_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_vendor_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_vendor_private_details(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_wallet_balance_kobo(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quote_cart(JSONB, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_stock_hold(
  UUID, UUID, TEXT, UUID, INT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_payment_proof(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_gift_drop(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_mark_ready_for_pickup(UUID, TEXT, BIGINT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_accept_assignment(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_confirm_pickup(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_complete_delivery(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjudicate_rider_query(UUID, TEXT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_order_dispute(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_maker_checker_approval(TEXT, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_maker_checker_approval(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_manual_ledger_credit(UUID, UUID, BIGINT, TEXT) TO authenticated;

-- Service-role ONLY RPCs (never executable by anon or authenticated)
GRANT EXECUTE ON FUNCTION public.credit_wallet_ledger(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_expired_holds_and_plans() TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_payment_webhook(TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, JSONB) TO service_role;
