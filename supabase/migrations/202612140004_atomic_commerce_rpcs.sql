-- =============================================================================
-- BesideMall Migration 0004: Atomic SECURITY DEFINER Commerce & Wallet RPCs
-- Zero-hardcode dynamic policy reads, integer kobo BIGINT, atomic stock holds,
-- 3-axis group pools, Lock & Pay plans, price-hidden Gift Drops & Cron cleanup.
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

-- 1. WALLET BALANCE & APPEND-ONLY LEDGER RPCs
CREATE OR REPLACE FUNCTION public.get_wallet_balance_kobo(p_user_id UUID)
RETURNS BIGINT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(SUM(delta_kobo), 0)::BIGINT
  FROM public.wallet_ledger_entries
  WHERE user_id = p_user_id;
$$;

CREATE OR REPLACE FUNCTION public.credit_wallet_ledger(
  p_user_id UUID,
  p_idempotency_key TEXT,
  p_entry_type TEXT,
  p_delta_kobo BIGINT,
  p_reference_id TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_existing BIGINT;
  v_current_balance BIGINT;
  v_new_balance BIGINT;
BEGIN
  IF p_delta_kobo = 0 THEN
    RAISE EXCEPTION 'delta_kobo must be non-zero';
  END IF;

  SELECT balance_after_kobo INTO v_existing
  FROM public.wallet_ledger_entries
  WHERE idempotency_key = p_idempotency_key;

  IF v_existing IS NOT NULL THEN
    RETURN v_existing;
  END IF;

  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR UPDATE;

  SELECT COALESCE(SUM(delta_kobo), 0)::BIGINT INTO v_current_balance
  FROM public.wallet_ledger_entries
  WHERE user_id = p_user_id;

  v_new_balance := v_current_balance + p_delta_kobo;
  IF v_new_balance < 0 THEN
    RAISE EXCEPTION 'Insufficient BesideMall Wallet balance';
  END IF;

  INSERT INTO public.wallet_ledger_entries (
    user_id, idempotency_key, entry_type, delta_kobo, balance_after_kobo, reference_id, note
  )
  VALUES (
    p_user_id, p_idempotency_key, p_entry_type, p_delta_kobo, v_new_balance, p_reference_id, p_note
  );

  RETURN v_new_balance;
END;
$$;

-- 2. ATOMIC ORDER CREATION WITH SOFT STOCK HOLD & DYNAMIC INSTALLMENT / GIFT SETUP
CREATE OR REPLACE FUNCTION public.create_order_with_stock_hold(
  p_buyer_user_id UUID,
  p_vendor_id UUID,
  p_order_mode TEXT,
  p_variant_id UUID,
  p_qty INT,
  p_delivery_zone_code TEXT,
  p_delivery_state TEXT,
  p_delivery_city TEXT,
  p_delivery_address TEXT,
  p_recipient_name TEXT DEFAULT NULL,
  p_recipient_phone TEXT DEFAULT NULL,
  p_gift_message TEXT DEFAULT NULL,
  p_include_gift_wrap BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_variant RECORD;
  v_product RECORD;
  v_zone RECORD;
  v_plat RECORD;
  v_inst RECORD;
  v_override RECORD;
  v_unit_price_kobo BIGINT;
  v_subtotal_kobo BIGINT;
  v_total_weight_grams BIGINT;
  v_extra_grams BIGINT;
  v_delivery_fee_kobo BIGINT;
  v_wrap_fee_kobo BIGINT := 0;
  v_total_kobo BIGINT;
  v_order_id UUID;
  v_order_number TEXT;
  v_pay_ref TEXT;
  v_hold_expires TIMESTAMPTZ;
  v_deposit_pct NUMERIC(5,2);
  v_window_days INT;
  v_grace_hours INT;
  v_deposit_kobo BIGINT;
  v_balance_kobo BIGINT;
  v_gift_code TEXT;
  v_pfm_code TEXT;
BEGIN
  IF p_qty < 1 THEN
    RAISE EXCEPTION 'Quantity must be at least 1';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_inst FROM public.installment_settings WHERE id = 1;
  SELECT * INTO v_zone FROM public.delivery_zones WHERE code = p_delivery_zone_code;

  SELECT pv.*, p.id AS p_id, p.title AS p_title, p.solo_price_kobo, p.group_price_kobo,
         p.is_perishable, p.allowed_zone_codes
  INTO v_variant
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = p_variant_id
  FOR UPDATE OF pv;

  IF v_variant IS NULL THEN
    RAISE EXCEPTION 'Product variant not found';
  END IF;

  IF (v_variant.stock_qty - v_variant.reserved_qty) < p_qty THEN
    RAISE EXCEPTION 'Insufficient available stock';
  END IF;

  IF v_variant.is_perishable AND v_variant.allowed_zone_codes IS NOT NULL
     AND NOT (p_delivery_zone_code = ANY(v_variant.allowed_zone_codes)) THEN
    RAISE EXCEPTION 'Perishable item cannot ship to selected zone %', p_delivery_zone_code;
  END IF;

  v_unit_price_kobo := CASE
    WHEN p_order_mode = 'group_buy' AND v_variant.group_price_kobo IS NOT NULL
      THEN v_variant.group_price_kobo + v_variant.price_delta_kobo
    ELSE v_variant.solo_price_kobo + v_variant.price_delta_kobo
  END;

  v_subtotal_kobo := v_unit_price_kobo * p_qty;
  v_total_weight_grams := v_variant.weight_grams * p_qty;

  IF v_zone IS NULL OR (v_zone.base_fee_kobo = 0 AND v_zone.per_kg_fee_kobo = 0) THEN
    v_delivery_fee_kobo := 0;
  ELSE
    v_extra_grams := GREATEST(0, v_total_weight_grams - 2000);
    v_delivery_fee_kobo := v_zone.base_fee_kobo + ROUND((v_extra_grams * v_zone.per_kg_fee_kobo)::NUMERIC / 1000)::BIGINT;
  END IF;

  IF p_include_gift_wrap THEN
    v_wrap_fee_kobo := COALESCE(v_plat.gift_wrap_fee_kobo, 0);
  END IF;

  v_total_kobo := v_subtotal_kobo + v_delivery_fee_kobo + v_wrap_fee_kobo;
  v_order_number := 'BM-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8));
  v_pay_ref := 'BM-PAY-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));
  v_hold_expires := now() + (COALESCE(v_plat.stock_hold_minutes, 60) || ' minutes')::INTERVAL;

  INSERT INTO public.orders (
    order_number, buyer_user_id, vendor_id, order_mode, status,
    delivery_zone_code, delivery_state, delivery_city, delivery_address,
    recipient_name, recipient_phone, hide_prices_from_recipient,
    subtotal_kobo, delivery_fee_kobo, gift_wrap_fee_kobo, total_kobo,
    total_weight_grams, payment_reference
  )
  VALUES (
    v_order_number, p_buyer_user_id, p_vendor_id, p_order_mode, 'awaiting_payment',
    p_delivery_zone_code, p_delivery_state, p_delivery_city, p_delivery_address,
    p_recipient_name, p_recipient_phone,
    (p_order_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift')),
    v_subtotal_kobo, v_delivery_fee_kobo, v_wrap_fee_kobo, v_total_kobo,
    v_total_weight_grams, v_pay_ref
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.order_items (
    order_id, product_id, variant_id, title_snapshot, variant_label_snapshot,
    qty, weight_grams, unit_price_kobo, line_total_kobo
  )
  VALUES (
    v_order_id, v_variant.p_id, p_variant_id, v_variant.p_title, v_variant.label,
    p_qty, v_variant.weight_grams, v_unit_price_kobo, v_subtotal_kobo
  );

  UPDATE public.product_variants
  SET reserved_qty = reserved_qty + p_qty
  WHERE id = p_variant_id;

  INSERT INTO public.stock_holds (order_id, variant_id, qty, hold_type, status, expires_at)
  VALUES (v_order_id, p_variant_id, p_qty, 'checkout_soft', 'active', v_hold_expires);

  -- Dynamic Lock & Pay initialization (zero hardcoded percentages or window days)
  IF p_order_mode = 'lock_pay' THEN
    SELECT * INTO v_override FROM public.client_installment_overrides WHERE user_id = p_buyer_user_id;
    v_deposit_pct := COALESCE(v_override.custom_deposit_pct, v_inst.default_deposit_pct);
    v_window_days := COALESCE(v_override.custom_window_days, v_inst.default_window_max_days);
    v_grace_hours := COALESCE(v_override.custom_grace_hours, v_inst.default_grace_hours);

    v_deposit_kobo := ROUND((v_total_kobo * v_deposit_pct) / 100.0)::BIGINT;
    v_balance_kobo := v_total_kobo - v_deposit_kobo;

    INSERT INTO public.installment_plans (
      order_id, user_id, deposit_pct_applied, window_days_applied, grace_hours_applied,
      deposit_kobo, balance_kobo, balance_due_at, grace_expires_at
    )
    VALUES (
      v_order_id, p_buyer_user_id, v_deposit_pct, v_window_days, v_grace_hours,
      v_deposit_kobo, v_balance_kobo,
      now() + (v_window_days || ' days')::INTERVAL,
      now() + (v_window_days || ' days')::INTERVAL + (v_grace_hours || ' hours')::INTERVAL
    );
  END IF;

  -- Gift Drop initialization (strictly hides prices)
  IF p_order_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift') THEN
    v_gift_code := 'BM-GIFT-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));
    INSERT INTO public.gift_drops (
      gift_code, order_id, sender_user_id, mode, sender_display_name,
      recipient_name, recipient_phone, gift_message, hide_prices,
      claim_status, expires_at
    )
    VALUES (
      v_gift_code, v_order_id, p_buyer_user_id,
      CASE WHEN p_order_mode = 'gift_direct' THEN 'direct'
           WHEN p_order_mode = 'chip_in_gift' THEN 'chip_in'
           ELSE 'surprise_claim' END,
      COALESCE((SELECT full_name FROM public.profiles WHERE id = p_buyer_user_id), 'A Friend'),
      p_recipient_name, p_recipient_phone, p_gift_message, true,
      CASE WHEN p_order_mode = 'gift_direct' THEN 'direct_ready' ELSE 'unclaimed' END,
      now() + (COALESCE(v_plat.gift_claim_expiry_days, 14) || ' days')::INTERVAL
    );
  END IF;

  -- Pay For Me link
  IF p_order_mode = 'pay_for_me' THEN
    v_pfm_code := 'BM-PFM-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));
    INSERT INTO public.pay_for_me_links (share_code, requester_user_id, order_id, expires_at)
    VALUES (v_pfm_code, p_buyer_user_id, v_order_id, v_hold_expires);
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_reference', v_pay_ref,
    'total_kobo', v_total_kobo,
    'total_weight_grams', v_total_weight_grams,
    'gift_code', v_gift_code,
    'pay_for_me_code', v_pfm_code
  );
END;
$$;

-- 3. FINANCE PAYMENT VERIFICATION RPC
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
  v_proof RECORD;
  v_order RECORD;
  v_plan RECORD;
  v_new_paid BIGINT;
  v_next_status TEXT;
BEGIN
  IF NOT ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('finance_controller'))) THEN
    RAISE EXCEPTION 'Only Owner or Finance Controller can verify payment proofs';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT * INTO v_proof FROM public.payment_proofs WHERE id = p_proof_id FOR UPDATE;
  IF v_proof IS NULL THEN RAISE EXCEPTION 'Payment proof not found'; END IF;
  IF v_proof.status <> 'pending' THEN RAISE EXCEPTION 'Payment proof already reviewed'; END IF;

  UPDATE public.payment_proofs
  SET status = p_decision,
      reviewed_by = (SELECT auth.uid()),
      review_note = p_note,
      reviewed_at = now()
  WHERE id = p_proof_id;

  SELECT * INTO v_order FROM public.orders WHERE id = v_proof.order_id FOR UPDATE;

  IF p_decision = 'approved' THEN
    v_new_paid := v_order.paid_kobo + v_proof.amount_kobo;

    IF v_order.order_mode = 'lock_pay' THEN
      SELECT * INTO v_plan FROM public.installment_plans WHERE order_id = v_order.id FOR UPDATE;
      IF v_new_paid >= v_order.total_kobo THEN
        UPDATE public.installment_plans SET status = 'completed', balance_paid_at = now(), updated_at = now() WHERE id = v_plan.id;
        UPDATE public.stock_holds SET status = 'consumed' WHERE order_id = v_order.id AND status = 'active';
        v_next_status := 'ready_for_prep';
      ELSE
        UPDATE public.installment_plans SET status = 'deposit_paid', deposit_verified_at = now(), updated_at = now() WHERE id = v_plan.id;
        UPDATE public.stock_holds SET hold_type = 'installment_reserved', expires_at = v_plan.grace_expires_at WHERE order_id = v_order.id AND status = 'active';
        v_next_status := 'deposit_paid';
      END IF;
    ELSE
      UPDATE public.stock_holds SET status = 'consumed' WHERE order_id = v_order.id AND status = 'active';
      v_next_status := CASE WHEN v_order.order_mode = 'group_buy' THEN 'pool_waiting' ELSE 'ready_for_prep' END;
    END IF;

    UPDATE public.orders
    SET paid_kobo = v_new_paid,
        status = v_next_status,
        updated_at = now()
    WHERE id = v_order.id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES ((SELECT auth.uid()), 'verify_payment_proof_' || p_decision, 'payment_proof', p_proof_id::TEXT, p_note);

  RETURN jsonb_build_object('proof_id', p_proof_id, 'decision', p_decision, 'order_id', v_order.id);
END;
$$;

-- 4. PRICE-HIDDEN GIFT DROP CLAIM RPC (Never returns prices)
CREATE OR REPLACE FUNCTION public.claim_gift_drop(
  p_gift_code TEXT,
  p_recipient_name TEXT,
  p_recipient_phone TEXT,
  p_state TEXT,
  p_city TEXT,
  p_address TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_gift RECORD;
BEGIN
  SELECT * INTO v_gift
  FROM public.gift_drops
  WHERE gift_code = UPPER(TRIM(p_gift_code))
  FOR UPDATE;

  IF v_gift IS NULL THEN RAISE EXCEPTION 'Gift code not found'; END IF;
  IF v_gift.claim_status <> 'unclaimed' THEN RAISE EXCEPTION 'Gift has already been claimed or expired'; END IF;

  UPDATE public.gift_drops
  SET recipient_name = p_recipient_name,
      recipient_phone = p_recipient_phone,
      claim_status = 'claimed',
      claimed_at = now()
  WHERE id = v_gift.id;

  UPDATE public.orders
  SET recipient_name = p_recipient_name,
      recipient_phone = p_recipient_phone,
      delivery_state = p_state,
      delivery_city = p_city,
      delivery_address = p_address,
      updated_at = now()
  WHERE id = v_gift.order_id;

  RETURN jsonb_build_object(
    'gift_code', v_gift.gift_code,
    'claim_status', 'claimed',
    'sender_display_name', v_gift.sender_display_name,
    'gift_message', v_gift.gift_message
  );
END;
$$;

-- 5. CRON MAINTENANCE: RELEASE EXPIRED HOLDS & CONVERT MISSED LOCK & PAY DEPOSITS TO WALLET
CREATE OR REPLACE FUNCTION public.release_expired_holds_and_plans()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hold RECORD;
  v_plan RECORD;
  v_released_holds INT := 0;
  v_converted_plans INT := 0;
BEGIN
  FOR v_hold IN
    SELECT * FROM public.stock_holds
    WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= now()
    FOR UPDATE
  LOOP
    UPDATE public.product_variants
    SET reserved_qty = GREATEST(0, reserved_qty - v_hold.qty)
    WHERE id = v_hold.variant_id;

    UPDATE public.stock_holds SET status = 'expired' WHERE id = v_hold.id;

    UPDATE public.orders
    SET status = 'cancelled', updated_at = now()
    WHERE id = v_hold.order_id AND status = 'awaiting_payment';

    v_released_holds := v_released_holds + 1;
  END LOOP;

  FOR v_plan IN
    SELECT ip.*, o.paid_kobo, o.order_number
    FROM public.installment_plans ip
    JOIN public.orders o ON o.id = ip.order_id
    WHERE ip.status = 'deposit_paid' AND ip.grace_expires_at <= now()
    FOR UPDATE OF ip
  LOOP
    IF v_plan.paid_kobo > 0 THEN
      PERFORM public.credit_wallet_ledger(
        v_plan.user_id,
        'lock-conv-' || v_plan.id::TEXT,
        'lock_pay_conversion',
        v_plan.paid_kobo,
        v_plan.order_number,
        'Auto-converted missed Lock & Pay deposit to BesideMall Wallet'
      );
    END IF;

    UPDATE public.installment_plans SET status = 'converted_wallet', updated_at = now() WHERE id = v_plan.id;
    UPDATE public.orders SET status = 'refunded_wallet', escrow_status = 'refunded', updated_at = now() WHERE id = v_plan.order_id;
    v_converted_plans := v_converted_plans + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'released_holds', v_released_holds,
    'converted_lock_pay_plans', v_converted_plans
  );
END;
$$;
