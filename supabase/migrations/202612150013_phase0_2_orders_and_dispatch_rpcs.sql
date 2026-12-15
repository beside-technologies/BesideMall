-- =============================================================================
-- BesideMall Migration 0013: Phase 0 Part 2 — Hardened Order, Quote & Dispatch RPCs
-- Covers audit items S1, S2, S9 (runs after 0012).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 7. ORDER CONSTRAINTS, SERVER-SIDE QUOTE & HARDENED ORDER CREATION (S2)
-- -----------------------------------------------------------------------------
UPDATE public.product_variants
SET price_delta_kobo = 0
WHERE price_delta_kobo < 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_variant_price_delta_non_negative'
      AND conrelid = 'public.product_variants'::regclass
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT chk_variant_price_delta_non_negative CHECK (price_delta_kobo >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_orders_positive_total'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT chk_orders_positive_total CHECK (total_kobo > 0) NOT VALID;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_status_check'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders DROP CONSTRAINT orders_status_check;
  END IF;
END $$;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_status_check CHECK (
    status IN (
      'awaiting_payment', 'awaiting_verification', 'paid', 'deposit_paid', 'pool_waiting',
      'vendor_accepted', 'preparing', 'ready_for_prep', 'ready_for_pickup',
      'rider_assigned', 'picked_up', 'in_transit', 'delivered', 'completed',
      'disputed', 'cancelled', 'vendor_rejected', 'failed_delivery', 'refunded', 'refunded_wallet'
    )
  );

CREATE OR REPLACE FUNCTION public.quote_cart(
  p_items JSONB,
  p_delivery_zone_code TEXT,
  p_delivery_state TEXT,
  p_include_gift_wrap BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_zone RECORD;
  v_plat RECORD;
  v_item JSONB;
  v_variant RECORD;
  v_qty INT;
  v_unit_price_kobo BIGINT;
  v_line_total_kobo BIGINT;
  v_subtotal_kobo BIGINT := 0;
  v_total_weight_grams BIGINT := 0;
  v_extra_grams BIGINT;
  v_delivery_fee_kobo BIGINT := 0;
  v_wrap_fee_kobo BIGINT := 0;
  v_lines JSONB := '[]'::jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart items array is required';
  END IF;

  IF p_delivery_zone_code IS NULL OR pg_catalog.btrim(p_delivery_zone_code) = '' THEN
    RAISE EXCEPTION 'Delivery zone code is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_zone FROM public.delivery_zones WHERE code = p_delivery_zone_code AND is_active = true;
  IF v_zone IS NULL THEN
    RAISE EXCEPTION 'Invalid or inactive delivery zone: %', p_delivery_zone_code;
  END IF;

  IF p_delivery_state IS NULL OR NOT (p_delivery_state = ANY(v_zone.states)) THEN
    RAISE EXCEPTION 'Delivery state % is not served by zone %', p_delivery_state, v_zone.code;
  END IF;

  FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item ->> 'qty')::INT, 0);
    IF v_qty < 1 OR v_qty > 100 THEN
      RAISE EXCEPTION 'Each line quantity must be between 1 and 100';
    END IF;

    SELECT pv.*, p.id AS p_id, p.vendor_id AS p_vendor_id, p.title AS p_title,
           p.solo_price_kobo, p.is_perishable, p.allowed_zone_codes,
           p.is_published, p.moderation_status, v.status AS vendor_status
    INTO v_variant
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    JOIN public.vendors v ON v.id = p.vendor_id
    WHERE pv.id = (v_item ->> 'variant_id')::UUID;

    IF v_variant IS NULL THEN
      RAISE EXCEPTION 'Variant not found';
    END IF;
    IF NOT v_variant.is_active OR NOT v_variant.is_published
       OR v_variant.moderation_status <> 'active' OR v_variant.vendor_status <> 'active' THEN
      RAISE EXCEPTION 'Product % is not currently available', v_variant.p_title;
    END IF;
    IF v_variant.is_perishable AND (
         NOT v_zone.supports_perishables
         OR (v_variant.allowed_zone_codes IS NOT NULL AND NOT (v_zone.code = ANY(v_variant.allowed_zone_codes)))
       ) THEN
      RAISE EXCEPTION 'Perishable item % cannot ship to zone %', v_variant.p_title, v_zone.code;
    END IF;

    v_unit_price_kobo := v_variant.solo_price_kobo + v_variant.price_delta_kobo;
    IF v_unit_price_kobo <= 0 THEN
      RAISE EXCEPTION 'Invalid unit price for product %', v_variant.p_title;
    END IF;

    v_line_total_kobo := v_unit_price_kobo * v_qty;
    v_subtotal_kobo := v_subtotal_kobo + v_line_total_kobo;
    v_total_weight_grams := v_total_weight_grams + (v_variant.weight_grams * v_qty);

    v_lines := v_lines || jsonb_build_object(
      'variant_id', v_variant.id,
      'product_id', v_variant.p_id,
      'vendor_id', v_variant.p_vendor_id,
      'title', v_variant.p_title,
      'label', v_variant.label,
      'qty', v_qty,
      'unit_price_kobo', v_unit_price_kobo,
      'line_total_kobo', v_line_total_kobo,
      'weight_grams', v_variant.weight_grams * v_qty
    );
  END LOOP;

  IF NOT (v_zone.is_hub_pickup AND v_zone.base_fee_kobo = 0 AND v_zone.per_kg_fee_kobo = 0) THEN
    v_extra_grams := GREATEST(0, v_total_weight_grams - 2000);
    v_delivery_fee_kobo := v_zone.base_fee_kobo
      + pg_catalog.round((v_extra_grams * v_zone.per_kg_fee_kobo)::NUMERIC / 1000)::BIGINT;
  END IF;

  IF p_include_gift_wrap THEN
    v_wrap_fee_kobo := COALESCE(v_plat.gift_wrap_fee_kobo, 0);
  END IF;

  RETURN jsonb_build_object(
    'zone_code', v_zone.code,
    'zone_name', v_zone.name,
    'delivery_state', p_delivery_state,
    'subtotal_kobo', v_subtotal_kobo,
    'delivery_fee_kobo', v_delivery_fee_kobo,
    'gift_wrap_fee_kobo', v_wrap_fee_kobo,
    'total_kobo', v_subtotal_kobo + v_delivery_fee_kobo + v_wrap_fee_kobo,
    'total_weight_grams', v_total_weight_grams,
    'vehicle_type', CASE
      WHEN (v_total_weight_grams::NUMERIC / 1000.0) > COALESCE(v_plat.max_bike_weight_kg, 25.00) THEN 'van'
      ELSE 'bike'
    END,
    'lines', v_lines
  );
END;
$$;

-- Drop legacy 13-arg overload so no vulnerable overload remains
DROP FUNCTION IF EXISTS public.create_order_with_stock_hold(
  UUID, UUID, TEXT, UUID, INT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN
);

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
  p_include_gift_wrap BOOLEAN DEFAULT false,
  p_pool_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_variant RECORD;
  v_zone RECORD;
  v_plat RECORD;
  v_inst RECORD;
  v_override RECORD;
  v_pool RECORD;
  v_unit_price_kobo BIGINT;
  v_subtotal_kobo BIGINT;
  v_total_weight_grams BIGINT;
  v_extra_grams BIGINT;
  v_delivery_fee_kobo BIGINT := 0;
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
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_buyer_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Unauthorized: buyer user mismatch';
  END IF;

  IF p_qty IS NULL OR p_qty < 1 OR p_qty > 100 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 100';
  END IF;

  IF p_delivery_zone_code IS NULL OR pg_catalog.btrim(p_delivery_zone_code) = '' THEN
    RAISE EXCEPTION 'Delivery zone code is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_inst FROM public.installment_settings WHERE id = 1;

  SELECT * INTO v_zone
  FROM public.delivery_zones
  WHERE code = p_delivery_zone_code AND is_active = true;

  IF v_zone IS NULL THEN
    RAISE EXCEPTION 'Delivery zone % is invalid or inactive', p_delivery_zone_code;
  END IF;

  IF p_delivery_state IS NULL OR NOT (p_delivery_state = ANY(v_zone.states)) THEN
    RAISE EXCEPTION 'Delivery state % is not supported by zone %', p_delivery_state, v_zone.code;
  END IF;

  SELECT pv.*, p.id AS p_id, p.vendor_id AS p_vendor_id, p.title AS p_title,
         p.solo_price_kobo, p.group_price_kobo, p.allow_lock_pay, p.allow_gift_drop,
         p.is_perishable, p.allowed_zone_codes, p.is_published, p.moderation_status,
         v.status AS vendor_status
  INTO v_variant
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  JOIN public.vendors v ON v.id = p.vendor_id
  WHERE pv.id = p_variant_id
  FOR UPDATE OF pv;

  IF v_variant IS NULL THEN
    RAISE EXCEPTION 'Product variant not found';
  END IF;

  -- Never trust caller-supplied vendor_id; enforce exact DB match
  IF p_vendor_id IS NOT NULL AND p_vendor_id IS DISTINCT FROM v_variant.p_vendor_id THEN
    RAISE EXCEPTION 'Vendor mismatch for selected product variant';
  END IF;

  IF NOT v_variant.is_active THEN
    RAISE EXCEPTION 'Product variant is inactive';
  END IF;

  IF NOT v_variant.is_published OR v_variant.moderation_status <> 'active' THEN
    RAISE EXCEPTION 'Product is not published and active';
  END IF;

  IF v_variant.vendor_status <> 'active' THEN
    RAISE EXCEPTION 'Vendor is not active';
  END IF;

  IF (v_variant.stock_qty - v_variant.reserved_qty) < p_qty THEN
    RAISE EXCEPTION 'Insufficient available stock';
  END IF;

  IF v_variant.is_perishable THEN
    IF NOT v_zone.supports_perishables THEN
      RAISE EXCEPTION 'Perishable item cannot ship to zone %', v_zone.code;
    END IF;
    IF v_variant.allowed_zone_codes IS NOT NULL
       AND NOT (v_zone.code = ANY(v_variant.allowed_zone_codes)) THEN
      RAISE EXCEPTION 'Perishable item restricted from zone %', v_zone.code;
    END IF;
  END IF;

  -- Validate order-mode permissions strictly from database state
  IF p_order_mode = 'group_buy' THEN
    IF v_variant.group_price_kobo IS NULL THEN
      RAISE EXCEPTION 'Product does not support group buying';
    END IF;
    IF p_pool_id IS NULL THEN
      RAISE EXCEPTION 'Valid open group pool ID is required for group_buy orders';
    END IF;

    SELECT gp.* INTO v_pool
    FROM public.group_buy_pools gp
    JOIN public.group_buy_members gm ON gm.pool_id = gp.id
    WHERE gp.id = p_pool_id
      AND gp.product_id = v_variant.p_id
      AND gp.status = 'open'
      AND gp.expires_at > now()
      AND gm.user_id = p_buyer_user_id;

    IF v_pool IS NULL THEN
      RAISE EXCEPTION 'Active membership in an open group pool for this product is required';
    END IF;
  END IF;

  IF p_order_mode = 'lock_pay' THEN
    IF v_inst IS NULL OR NOT v_inst.is_enabled THEN
      RAISE EXCEPTION 'Lock & Pay installments are currently disabled';
    END IF;
    IF NOT v_variant.allow_lock_pay THEN
      RAISE EXCEPTION 'Selected product does not permit Lock & Pay';
    END IF;
  END IF;

  IF p_order_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift') AND NOT v_variant.allow_gift_drop THEN
    RAISE EXCEPTION 'Selected product does not permit Gift Drop mode';
  END IF;

  v_unit_price_kobo := CASE
    WHEN p_order_mode = 'group_buy' THEN v_variant.group_price_kobo + v_variant.price_delta_kobo
    ELSE v_variant.solo_price_kobo + v_variant.price_delta_kobo
  END;

  IF v_unit_price_kobo <= 0 THEN
    RAISE EXCEPTION 'Invalid computed unit price';
  END IF;

  v_subtotal_kobo := v_unit_price_kobo * p_qty;
  v_total_weight_grams := v_variant.weight_grams * p_qty;

  IF NOT (v_zone.is_hub_pickup AND v_zone.base_fee_kobo = 0 AND v_zone.per_kg_fee_kobo = 0) THEN
    v_extra_grams := GREATEST(0, v_total_weight_grams - 2000);
    v_delivery_fee_kobo := v_zone.base_fee_kobo
      + pg_catalog.round((v_extra_grams * v_zone.per_kg_fee_kobo)::NUMERIC / 1000)::BIGINT;
  END IF;

  IF p_include_gift_wrap THEN
    v_wrap_fee_kobo := COALESCE(v_plat.gift_wrap_fee_kobo, 0);
  END IF;

  v_total_kobo := v_subtotal_kobo + v_delivery_fee_kobo + v_wrap_fee_kobo;
  IF v_total_kobo <= 0 THEN
    RAISE EXCEPTION 'Invalid computed order total';
  END IF;

  IF p_order_mode = 'lock_pay' AND v_total_kobo < COALESCE(v_inst.min_order_amount_kobo, 0) THEN
    RAISE EXCEPTION 'Order total is below the Lock & Pay minimum threshold';
  END IF;

  v_order_number := 'BM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8));
  v_pay_ref := 'BM-PAY-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 10));
  v_hold_expires := now() + (COALESCE(v_plat.stock_hold_minutes, 60) || ' minutes')::INTERVAL;

  INSERT INTO public.orders (
    order_number, buyer_user_id, vendor_id, order_mode, status,
    delivery_zone_code, delivery_state, delivery_city, delivery_address,
    recipient_name, recipient_phone, hide_prices_from_recipient,
    subtotal_kobo, delivery_fee_kobo, gift_wrap_fee_kobo, total_kobo,
    total_weight_grams, payment_reference
  )
  VALUES (
    v_order_number, p_buyer_user_id, v_variant.p_vendor_id, p_order_mode, 'awaiting_payment',
    v_zone.code, p_delivery_state, p_delivery_city, p_delivery_address,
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

  IF p_order_mode = 'lock_pay' THEN
    SELECT * INTO v_override FROM public.client_installment_overrides WHERE user_id = p_buyer_user_id;
    v_deposit_pct := COALESCE(v_override.custom_deposit_pct, v_inst.default_deposit_pct);
    v_window_days := COALESCE(v_override.custom_window_days, v_inst.default_window_max_days);
    v_grace_hours := COALESCE(v_override.custom_grace_hours, v_inst.default_grace_hours);

    v_deposit_kobo := pg_catalog.round((v_total_kobo * v_deposit_pct) / 100.0)::BIGINT;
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

  IF p_order_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift') THEN
    v_gift_code := 'BM-GIFT-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 12));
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

  IF p_order_mode = 'pay_for_me' THEN
    v_pfm_code := 'BM-PFM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 12));
    INSERT INTO public.pay_for_me_links (share_code, requester_user_id, order_id, expires_at)
    VALUES (v_pfm_code, p_buyer_user_id, v_order_id, v_hold_expires);
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'vendor_id', v_variant.p_vendor_id,
    'payment_reference', v_pay_ref,
    'subtotal_kobo', v_subtotal_kobo,
    'delivery_fee_kobo', v_delivery_fee_kobo,
    'gift_wrap_fee_kobo', v_wrap_fee_kobo,
    'total_kobo', v_total_kobo,
    'total_weight_grams', v_total_weight_grams,
    'gift_code', v_gift_code,
    'pay_for_me_code', v_pfm_code
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. CRYPTOGRAPHIC 6-DIGIT HANDOFF CODES, LOCKOUT & STATUS GATES (S1 & S9)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.generate_secure_6digit_code()
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bytes BYTEA;
  v_num BIGINT;
BEGIN
  v_bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
  v_num := (
    (pg_catalog.get_byte(v_bytes, 0)::BIGINT << 24)
    | (pg_catalog.get_byte(v_bytes, 1)::BIGINT << 16)
    | (pg_catalog.get_byte(v_bytes, 2)::BIGINT << 8)
    | pg_catalog.get_byte(v_bytes, 3)::BIGINT
  );
  RETURN pg_catalog.lpad(((v_num % 900000) + 100000)::TEXT, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION private.hash_handoff_code(p_assignment_id UUID, p_code TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(p_assignment_id::TEXT || ':' || pg_catalog.btrim(p_code), 'UTF8')
    ),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION private.generate_secure_6digit_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.hash_handoff_code(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- 8.1 vendor_mark_ready_for_pickup (null-safe auth, status gate, hashed 6-digit codes)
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
  v_uid UUID;
  v_order RECORD;
  v_existing_assign RECORD;
  v_plat RECORD;
  v_shortfall_pct NUMERIC(6,2);
  v_flagged BOOLEAN := false;
  v_pickup_code TEXT;
  v_delivery_pin TEXT;
  v_assignment_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_photo_path IS NULL OR pg_catalog.btrim(p_photo_path) = '' THEN
    RAISE EXCEPTION 'Pre-dispatch photo path is required';
  END IF;

  IF p_measured_weight_grams IS NULL OR p_measured_weight_grams <= 0 THEN
    RAISE EXCEPTION 'Valid positive measured weight in grams is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  SELECT o.*, v.owner_user_id
  INTO v_order
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF v_order IS NULL THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.owner_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RAISE EXCEPTION 'Only the assigned vendor or ops staff can mark this order ready';
  END IF;

  IF v_order.status NOT IN ('paid', 'ready_for_prep', 'vendor_accepted', 'preparing') THEN
    RAISE EXCEPTION 'Order status % cannot be marked ready for pickup', v_order.status;
  END IF;

  SELECT * INTO v_existing_assign
  FROM public.delivery_assignments
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF v_existing_assign IS NOT NULL
     AND v_existing_assign.status IN ('accepted', 'en_route_pickup', 'picked_up', 'in_transit', 'delivered') THEN
    RAISE EXCEPTION 'Delivery assignment is already % and cannot be reset', v_existing_assign.status;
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

  v_pickup_code := private.generate_secure_6digit_code();
  v_delivery_pin := private.generate_secure_6digit_code();

  IF v_existing_assign IS NULL THEN
    v_assignment_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.delivery_assignments (
      id, order_id, dispatch_mode, status,
      pickup_handover_code, delivery_pin,
      pickup_code_hash, delivery_pin_hash,
      pickup_attempts, delivery_pin_attempts,
      pickup_locked_at, delivery_pin_locked_at,
      wave2_starts_at, ops_escalate_at
    )
    VALUES (
      v_assignment_id, p_order_id, 'auto_wave_1', 'broadcasting',
      '****', '****',
      private.hash_handoff_code(v_assignment_id, v_pickup_code),
      private.hash_handoff_code(v_assignment_id, v_delivery_pin),
      0, 0, NULL, NULL,
      now() + (COALESCE(v_plat.wave1_duration_mins, 5) || ' minutes')::INTERVAL,
      now() + (COALESCE(v_plat.ops_escalation_timeout_mins, 15) || ' minutes')::INTERVAL
    );
  ELSE
    v_assignment_id := v_existing_assign.id;
    UPDATE public.delivery_assignments
    SET status = 'broadcasting',
        pickup_handover_code = '****',
        delivery_pin = '****',
        pickup_code_hash = private.hash_handoff_code(v_assignment_id, v_pickup_code),
        delivery_pin_hash = private.hash_handoff_code(v_assignment_id, v_delivery_pin),
        pickup_attempts = 0,
        delivery_pin_attempts = 0,
        pickup_locked_at = NULL,
        delivery_pin_locked_at = NULL,
        broadcast_started_at = now(),
        wave2_starts_at = now() + (COALESCE(v_plat.wave1_duration_mins, 5) || ' minutes')::INTERVAL,
        ops_escalate_at = now() + (COALESCE(v_plat.ops_escalation_timeout_mins, 15) || ' minutes')::INTERVAL
    WHERE id = v_assignment_id;
  END IF;

  UPDATE public.orders
  SET status = 'ready_for_pickup', updated_at = now()
  WHERE id = p_order_id;

  -- Deliver the 6-digit recipient PIN privately to the buyer only (never returned to vendor)
  INSERT INTO public.notifications (
    recipient_user_id, audience_role, channel, title, body, priority
  )
  VALUES (
    v_order.buyer_user_id,
    'direct',
    'in_app',
    'Delivery PIN for Order ' || v_order.order_number,
    'Your order is packed and awaiting rider pickup. Share your 6-digit delivery PIN (' || v_delivery_pin || ') only when your parcel arrives.',
    'high'
  );

  RETURN jsonb_build_object(
    'assignment_id', v_assignment_id,
    'pickup_handover_code', v_pickup_code,
    'weight_variance_flagged', v_flagged
  );
END;
$$;

-- 8.2 rider_accept_assignment (null-safe auth, status gate)
CREATE OR REPLACE FUNCTION public.rider_accept_assignment(p_assignment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
  v_assign RECORD;
  v_order RECORD;
  v_plat RECORD;
  v_total_kg NUMERIC(10,2);
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_agent FROM public.delivery_agents WHERE user_id = v_uid;

  IF v_agent IS NULL OR v_agent.status <> 'active' OR NOT v_agent.is_available THEN
    RAISE EXCEPTION 'Only active available Delivery Agents can accept jobs';
  END IF;

  SELECT * INTO v_assign
  FROM public.delivery_assignments
  WHERE id = p_assignment_id AND status = 'broadcasting' AND agent_id IS NULL
  FOR UPDATE SKIP LOCKED;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Job already claimed by another rider or unavailable';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_assign.order_id FOR UPDATE;
  IF v_order.status <> 'ready_for_pickup' THEN
    RAISE EXCEPTION 'Order status % is not open for rider acceptance', v_order.status;
  END IF;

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

-- 8.3 rider_confirm_pickup (null-safe auth, status gate, hashed 6-digit code, persistent 5-attempt lockout)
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
  v_uid UUID;
  v_assign RECORD;
  v_expected_hash TEXT;
  v_supplied_hash TEXT;
  v_next_attempts INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_condition NOT IN ('intact', 'minor_issue') THEN
    RAISE EXCEPTION 'Invalid pickup condition';
  END IF;

  SELECT da.* INTO v_assign
  FROM public.delivery_assignments da
  JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE da.id = p_assignment_id
    AND ag.user_id = v_uid
    AND ag.status = 'active'
  FOR UPDATE OF da;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Assigned delivery not found';
  END IF;

  IF v_assign.status NOT IN ('accepted', 'en_route_pickup') THEN
    RAISE EXCEPTION 'Pickup can only be confirmed when status is accepted or en_route_pickup (current: %)', v_assign.status;
  END IF;

  IF v_assign.pickup_locked_at IS NOT NULL OR v_assign.pickup_attempts >= 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'locked', true,
      'attempts_remaining', 0,
      'error', 'Pickup code locked after 5 failed attempts; contact Operations'
    );
  END IF;

  v_expected_hash := v_assign.pickup_code_hash;
  v_supplied_hash := private.hash_handoff_code(v_assign.id, COALESCE(p_pickup_code, ''));

  IF v_expected_hash IS NULL OR v_supplied_hash IS DISTINCT FROM v_expected_hash THEN
    v_next_attempts := v_assign.pickup_attempts + 1;
    UPDATE public.delivery_assignments
    SET pickup_attempts = v_next_attempts,
        pickup_locked_at = CASE WHEN v_next_attempts >= 5 THEN now() ELSE NULL END
    WHERE id = v_assign.id;

    RETURN jsonb_build_object(
      'ok', false,
      'locked', v_next_attempts >= 5,
      'attempts_remaining', GREATEST(0, 5 - v_next_attempts),
      'error', CASE
        WHEN v_next_attempts >= 5 THEN 'Pickup code locked after 5 failed attempts; contact Operations'
        ELSE 'Invalid 6-digit vendor pickup handover code'
      END
    );
  END IF;

  UPDATE public.delivery_assignments
  SET status = 'in_transit',
      pickup_condition = p_condition,
      picked_up_at = now()
  WHERE id = v_assign.id;

  UPDATE public.orders
  SET status = 'in_transit', updated_at = now()
  WHERE id = v_assign.order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'assignment_id', v_assign.id,
    'picked_up_at', now()
  );
END;
$$;

-- 8.4 rider_complete_delivery (null-safe auth, strict in_transit gate, hashed 6-digit PIN, persistent 5-attempt lockout)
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
  v_uid UUID;
  v_assign RECORD;
  v_plat RECORD;
  v_escrow_release TIMESTAMPTZ;
  v_expected_hash TEXT;
  v_supplied_hash TEXT;
  v_next_attempts INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_pod_photo_path IS NULL OR pg_catalog.btrim(p_pod_photo_path) = '' THEN
    RAISE EXCEPTION 'Proof-of-delivery photo path is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  SELECT da.* INTO v_assign
  FROM public.delivery_assignments da
  JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE da.id = p_assignment_id
    AND ag.user_id = v_uid
    AND ag.status = 'active'
  FOR UPDATE OF da;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Assigned delivery not found';
  END IF;

  IF v_assign.status <> 'in_transit' THEN
    RAISE EXCEPTION 'Delivery can only be completed from in_transit status (current: %)', v_assign.status;
  END IF;

  IF v_assign.delivery_pin_locked_at IS NOT NULL OR v_assign.delivery_pin_attempts >= 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'locked', true,
      'attempts_remaining', 0,
      'error', 'Delivery PIN locked after 5 failed attempts; contact Operations'
    );
  END IF;

  v_expected_hash := v_assign.delivery_pin_hash;
  v_supplied_hash := private.hash_handoff_code(v_assign.id, COALESCE(p_delivery_pin, ''));

  IF v_expected_hash IS NULL OR v_supplied_hash IS DISTINCT FROM v_expected_hash THEN
    v_next_attempts := v_assign.delivery_pin_attempts + 1;
    UPDATE public.delivery_assignments
    SET delivery_pin_attempts = v_next_attempts,
        delivery_pin_locked_at = CASE WHEN v_next_attempts >= 5 THEN now() ELSE NULL END
    WHERE id = v_assign.id;

    RETURN jsonb_build_object(
      'ok', false,
      'locked', v_next_attempts >= 5,
      'attempts_remaining', GREATEST(0, 5 - v_next_attempts),
      'error', CASE
        WHEN v_next_attempts >= 5 THEN 'Delivery PIN locked after 5 failed attempts; contact Operations'
        ELSE 'Invalid 6-digit recipient delivery PIN'
      END
    );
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

  RETURN jsonb_build_object(
    'ok', true,
    'assignment_id', v_assign.id,
    'escrow_release_at', v_escrow_release
  );
END;
$$;

-- 8.5 claim_gift_drop (authenticated, rate-limited, expiry & paid-order enforced)
CREATE TABLE IF NOT EXISTS public.gift_claim_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gift_claim_attempts_user_time
  ON public.gift_claim_attempts (user_id, attempted_at DESC);

ALTER TABLE public.gift_claim_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gift_claim_attempts_staff_read ON public.gift_claim_attempts;
CREATE POLICY gift_claim_attempts_staff_read ON public.gift_claim_attempts
  FOR SELECT TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])));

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
  v_uid UUID;
  v_recent_attempts INT;
  v_gift RECORD;
  v_order RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to claim a Gift Drop';
  END IF;

  SELECT COUNT(*) INTO v_recent_attempts
  FROM public.gift_claim_attempts
  WHERE user_id = v_uid
    AND attempted_at > now() - INTERVAL '15 minutes';

  IF v_recent_attempts >= 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Too many gift claim attempts. Please wait 15 minutes and try again.'
    );
  END IF;

  INSERT INTO public.gift_claim_attempts (user_id) VALUES (v_uid);

  SELECT * INTO v_gift
  FROM public.gift_drops
  WHERE gift_code = pg_catalog.upper(pg_catalog.btrim(COALESCE(p_gift_code, '')))
  FOR UPDATE;

  IF v_gift IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Gift code not found');
  END IF;

  IF v_gift.expires_at IS NOT NULL AND v_gift.expires_at <= now() THEN
    UPDATE public.gift_drops
    SET claim_status = 'expired'
    WHERE id = v_gift.id AND claim_status = 'unclaimed';

    RETURN jsonb_build_object('ok', false, 'error', 'Gift code has expired');
  END IF;

  IF v_gift.claim_status <> 'unclaimed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Gift has already been claimed or expired');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_gift.order_id FOR UPDATE;
  IF v_order IS NULL OR v_order.status IN ('awaiting_payment', 'awaiting_verification', 'cancelled', 'refunded', 'refunded_wallet') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Gift order is not paid and ready to claim');
  END IF;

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
    'ok', true,
    'gift_code', v_gift.gift_code,
    'claim_status', 'claimed',
    'sender_display_name', v_gift.sender_display_name,
    'gift_message', v_gift.gift_message
  );
END;
$$;
