-- =============================================================================
-- BesideMall Migration 0016: Phase 2 — Configurable Payment Rails, Multi-Vendor
-- Checkout Sessions, Bank Transfer Proof RPC, Stock Movements, Order State
-- Machine (Accept/Reject/Cancel/Expire) & Buy Together Pool RPCs
-- Idempotent migration (runs cleanly on top of migrations 0001-0015).
-- =============================================================================

-- 1. OWNER-CONFIGURABLE PAYMENT METHOD FLAGS (Bank Transfer ON by default; Gateways OFF until API keys ready)
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS enable_bank_transfer BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS enable_paystack BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS enable_flutterwave BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS default_payment_method TEXT NOT NULL DEFAULT 'bank_transfer';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_platform_default_payment_method'
      AND conrelid = 'public.platform_settings'::regclass
  ) THEN
    ALTER TABLE public.platform_settings
      ADD CONSTRAINT chk_platform_default_payment_method
      CHECK (default_payment_method IN ('bank_transfer', 'paystack', 'flutterwave'));
  END IF;
END $$;

-- 2. MULTI-VENDOR CHECKOUT SESSIONS & STOCK MOVEMENTS TABLES
CREATE TABLE IF NOT EXISTS public.checkout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_reference TEXT NOT NULL UNIQUE,
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  payment_provider TEXT NOT NULL DEFAULT 'bank_transfer'
    CHECK (payment_provider IN ('bank_transfer', 'paystack', 'flutterwave')),
  delivery_zone_code TEXT REFERENCES public.delivery_zones(code),
  delivery_state TEXT NOT NULL,
  delivery_city TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  subtotal_kobo BIGINT NOT NULL CHECK (subtotal_kobo >= 0),
  delivery_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (delivery_fee_kobo >= 0),
  gift_wrap_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (gift_wrap_fee_kobo >= 0),
  total_kobo BIGINT NOT NULL CHECK (total_kobo > 0),
  due_now_kobo BIGINT NOT NULL CHECK (due_now_kobo > 0),
  total_weight_grams BIGINT NOT NULL DEFAULT 0 CHECK (total_weight_grams >= 0),
  status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment', 'awaiting_verification', 'partially_paid', 'paid', 'cancelled', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_checkout_sessions_buyer ON public.checkout_sessions (buyer_user_id, created_at DESC);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS checkout_session_id UUID REFERENCES public.checkout_sessions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_orders_checkout_session ON public.orders (checkout_session_id) WHERE checkout_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_vendor_created ON public.orders (vendor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status_created ON public.orders (status, created_at DESC);

ALTER TABLE public.payment_proofs
  ADD COLUMN IF NOT EXISTS checkout_session_id UUID REFERENCES public.checkout_sessions(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  delta_qty INT NOT NULL CHECK (delta_qty <> 0),
  reason TEXT NOT NULL CHECK (reason IN ('hold', 'release', 'consume', 'restock', 'vendor_reject')),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_variant ON public.stock_movements (variant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_order ON public.stock_movements (order_id) WHERE order_id IS NOT NULL;

ALTER TABLE public.checkout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS checkout_sessions_select_scoped ON public.checkout_sessions;
CREATE POLICY checkout_sessions_select_scoped ON public.checkout_sessions
  FOR SELECT TO authenticated
  USING (buyer_user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS stock_movements_select_scoped ON public.stock_movements;
CREATE POLICY stock_movements_select_scoped ON public.stock_movements
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.product_variants pv
      JOIN public.products p ON p.id = pv.product_id
      JOIN public.vendors v ON v.id = p.vendor_id
      WHERE pv.id = stock_movements.variant_id AND v.owner_user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_staff())
  );

-- Ensure safe authenticated reads on corporate bank accounts + Owner write RPCs
GRANT SELECT ON public.bank_accounts, public.checkout_sessions, public.stock_movements TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_corporate_bank_account(
  p_account_id UUID DEFAULT NULL,
  p_bank_name TEXT DEFAULT '',
  p_account_name TEXT DEFAULT '',
  p_account_number TEXT DEFAULT '',
  p_instructions TEXT DEFAULT 'Use your BM-PAY reference in transfer narration.',
  p_is_active BOOLEAN DEFAULT true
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
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.is_owner()) THEN
    RAISE EXCEPTION 'Forbidden: only Owner with MFA (aal2) can manage corporate bank accounts';
  END IF;

  IF pg_catalog.btrim(COALESCE(p_bank_name, '')) = ''
     OR pg_catalog.btrim(COALESCE(p_account_name, '')) = ''
     OR pg_catalog.btrim(COALESCE(p_account_number, '')) = '' THEN
    RAISE EXCEPTION 'Bank name, account name, and account number are required';
  END IF;

  IF p_account_id IS NOT NULL THEN
    UPDATE public.bank_accounts
    SET bank_name = pg_catalog.btrim(p_bank_name),
        account_name = pg_catalog.btrim(p_account_name),
        account_number = pg_catalog.btrim(p_account_number),
        instructions = COALESCE(NULLIF(pg_catalog.btrim(p_instructions), ''), instructions),
        is_active = COALESCE(p_is_active, true),
        updated_at = now()
    WHERE id = p_account_id
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN RAISE EXCEPTION 'Bank account not found'; END IF;
  ELSE
    INSERT INTO public.bank_accounts (bank_name, account_name, account_number, instructions, is_active, created_by)
    VALUES (
      pg_catalog.btrim(p_bank_name),
      pg_catalog.btrim(p_account_name),
      pg_catalog.btrim(p_account_number),
      COALESCE(NULLIF(pg_catalog.btrim(p_instructions), ''), 'Use your BM-PAY reference in transfer narration.'),
      COALESCE(p_is_active, true),
      v_uid
    )
    RETURNING id INTO v_id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'upsert_corporate_bank_account', 'bank_accounts', v_id::TEXT, pg_catalog.btrim(p_bank_name));

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_corporate_bank_account(
  p_account_id UUID,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.is_owner()) THEN
    RAISE EXCEPTION 'Forbidden: only Owner with MFA (aal2) can toggle bank accounts';
  END IF;

  UPDATE public.bank_accounts
  SET is_active = p_is_active, updated_at = now()
  WHERE id = p_account_id;

  IF NOT FOUND THEN RAISE EXCEPTION 'Bank account not found'; END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'toggle_corporate_bank_account', 'bank_accounts', p_account_id::TEXT, 'is_active=' || p_is_active::TEXT);

  RETURN jsonb_build_object('ok', true, 'id', p_account_id, 'is_active', p_is_active);
END;
$$;

-- 3. UPGRADE consume_order_stock_holds TO LOG STOCK MOVEMENTS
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

    INSERT INTO public.stock_movements (variant_id, order_id, delta_qty, reason)
    VALUES (v_hold.variant_id, p_order_id, -v_hold.qty, 'consume');
  END LOOP;
END;
$$;

-- 4. MULTI-VENDOR SERVER-AUTHORITATIVE CHECKOUT RPC
CREATE OR REPLACE FUNCTION public.create_checkout_session_orders(
  p_items JSONB,
  p_payment_provider TEXT,
  p_delivery_zone_code TEXT,
  p_delivery_state TEXT,
  p_delivery_city TEXT,
  p_delivery_address TEXT,
  p_recipient_name TEXT,
  p_recipient_phone TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_plat RECORD;
  v_inst RECORD;
  v_zone RECORD;
  v_provider TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_payment_provider, 'bank_transfer')));
  v_session_id UUID;
  v_session_ref TEXT;
  v_hold_expires TIMESTAMPTZ;
  v_vendor_rec RECORD;
  v_line RECORD;
  v_order_id UUID;
  v_order_number TEXT;
  v_pay_ref TEXT;
  v_vendor_subtotal BIGINT;
  v_vendor_weight BIGINT;
  v_vendor_delivery BIGINT;
  v_vendor_wrap BIGINT;
  v_vendor_total BIGINT;
  v_vendor_mode TEXT;
  v_vendor_due_now BIGINT;
  v_override RECORD;
  v_deposit_pct NUMERIC(5,2);
  v_window_days INT;
  v_grace_hours INT;
  v_deposit_kobo BIGINT;
  v_balance_kobo BIGINT;
  v_grand_subtotal BIGINT := 0;
  v_grand_delivery BIGINT := 0;
  v_grand_wrap BIGINT := 0;
  v_grand_total BIGINT := 0;
  v_grand_due_now BIGINT := 0;
  v_grand_weight BIGINT := 0;
  v_orders_json JSONB := '[]'::jsonb;
  v_extra_grams BIGINT;
  v_item_count INT;
  v_distinct_requested INT;
  v_var RECORD;
  v_pool RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Please sign in to place an order';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Your basket is empty';
  END IF;

  IF pg_catalog.btrim(COALESCE(p_delivery_city, '')) = ''
     OR pg_catalog.btrim(COALESCE(p_delivery_address, '')) = ''
     OR pg_catalog.btrim(COALESCE(p_recipient_name, '')) = ''
     OR pg_catalog.btrim(COALESCE(p_recipient_phone, '')) = '' THEN
    RAISE EXCEPTION 'Recipient name, phone, city/LGA, and street address are required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_inst FROM public.installment_settings WHERE id = 1;

  -- Enforce Owner payment method kill switches server-side
  IF v_provider NOT IN ('bank_transfer', 'paystack', 'flutterwave') THEN
    RAISE EXCEPTION 'Unsupported payment method: %', v_provider;
  END IF;
  IF v_provider = 'bank_transfer' AND NOT COALESCE(v_plat.enable_bank_transfer, true) THEN
    RAISE EXCEPTION 'Bank transfer checkout is currently disabled by platform settings';
  END IF;
  IF v_provider = 'paystack' AND NOT COALESCE(v_plat.enable_paystack, false) THEN
    RAISE EXCEPTION 'Paystack checkout is not enabled yet. Use an active payment option.';
  END IF;
  IF v_provider = 'flutterwave' AND NOT COALESCE(v_plat.enable_flutterwave, false) THEN
    RAISE EXCEPTION 'Flutterwave checkout is not enabled yet. Use an active payment option.';
  END IF;

  SELECT * INTO v_zone FROM public.delivery_zones WHERE code = p_delivery_zone_code AND is_active = true;
  IF v_zone IS NULL THEN
    RAISE EXCEPTION 'Invalid or inactive delivery zone: %', p_delivery_zone_code;
  END IF;
  IF p_delivery_state IS NULL OR NOT (p_delivery_state = ANY(v_zone.states)) THEN
    RAISE EXCEPTION 'Delivery state % is not served by zone %', p_delivery_state, v_zone.code;
  END IF;

  -- Lock all distinct variants in deterministic UUID order to eliminate concurrent deadlocks
  SELECT COUNT(DISTINCT (elem ->> 'variant_id')::UUID)::INT
  INTO v_distinct_requested
  FROM pg_catalog.jsonb_array_elements(p_items) AS elem;

  v_item_count := 0;
  FOR v_var IN
    WITH req AS (
      SELECT
        (elem ->> 'variant_id')::UUID AS variant_id,
        SUM(COALESCE((elem ->> 'qty')::INT, 0))::INT AS total_qty
      FROM pg_catalog.jsonb_array_elements(p_items) AS elem
      GROUP BY (elem ->> 'variant_id')::UUID
    )
    SELECT
      pv.id, pv.product_id, pv.label, pv.price_delta_kobo, pv.weight_grams,
      pv.stock_qty, pv.reserved_qty, pv.is_active,
      p.vendor_id, p.title, p.solo_price_kobo, p.group_price_kobo,
      p.allow_lock_pay, p.allow_gift_drop, p.is_perishable, p.allowed_zone_codes,
      p.is_published, p.moderation_status,
      v.status AS vendor_status,
      req.total_qty
    FROM req
    JOIN public.product_variants pv ON pv.id = req.variant_id
    JOIN public.products p ON p.id = pv.product_id
    JOIN public.vendors v ON v.id = p.vendor_id
    ORDER BY pv.id ASC
    FOR UPDATE OF pv
  LOOP
    v_item_count := v_item_count + 1;
    IF v_var.total_qty < 1 OR v_var.total_qty > 100 THEN RAISE EXCEPTION 'Item quantity must be between 1 and 100'; END IF;
    IF NOT v_var.is_active OR NOT v_var.is_published OR v_var.moderation_status <> 'active' OR v_var.vendor_status <> 'active' THEN
      RAISE EXCEPTION 'Item "%" is currently unavailable', v_var.title;
    END IF;
    IF (v_var.stock_qty - v_var.reserved_qty) < v_var.total_qty THEN
      RAISE EXCEPTION 'Insufficient stock for "%" (% available)', v_var.title, GREATEST(0, v_var.stock_qty - v_var.reserved_qty);
    END IF;
    IF v_var.is_perishable AND (
      NOT v_zone.supports_perishables
      OR (v_var.allowed_zone_codes IS NOT NULL AND NOT (v_zone.code = ANY(v_var.allowed_zone_codes)))
    ) THEN
      RAISE EXCEPTION 'Fresh produce item "%" cannot ship to %', v_var.title, p_delivery_state;
    END IF;
  END LOOP;

  IF v_item_count = 0 OR v_item_count <> v_distinct_requested THEN
    RAISE EXCEPTION 'One or more basket items no longer exist';
  END IF;

  v_session_ref := 'BM-CHK-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 10));
  v_hold_expires := now() + (COALESCE(v_plat.stock_hold_minutes, 60) || ' minutes')::INTERVAL;

  -- Create parent checkout session placeholder (totals updated right after splitting orders)
  INSERT INTO public.checkout_sessions (
    session_reference, buyer_user_id, payment_provider,
    delivery_zone_code, delivery_state, delivery_city, delivery_address,
    recipient_name, recipient_phone,
    subtotal_kobo, delivery_fee_kobo, gift_wrap_fee_kobo, total_kobo, due_now_kobo, total_weight_grams
  )
  VALUES (
    v_session_ref, v_uid, v_provider,
    v_zone.code, p_delivery_state, pg_catalog.btrim(p_delivery_city), pg_catalog.btrim(p_delivery_address),
    pg_catalog.btrim(p_recipient_name), pg_catalog.btrim(p_recipient_phone),
    0, 0, 0, 1, 1, 0
  )
  RETURNING id INTO v_session_id;

  -- Split basket cleanly by vendor_id (1 order per vendor)
  FOR v_vendor_rec IN
    SELECT DISTINCT p.vendor_id
    FROM pg_catalog.jsonb_array_elements(p_items) AS elem
    JOIN public.product_variants pv ON pv.id = (elem ->> 'variant_id')::UUID
    JOIN public.products p ON p.id = pv.product_id
    ORDER BY p.vendor_id ASC
  LOOP
    v_vendor_subtotal := 0;
    v_vendor_weight := 0;
    v_vendor_wrap := 0;
    v_vendor_mode := 'solo';

    -- Compute totals & validate modes for this vendor's lines
    FOR v_line IN
      SELECT
        (elem ->> 'variant_id')::UUID AS variant_id,
        COALESCE((elem ->> 'qty')::INT, 1) AS qty,
        COALESCE(NULLIF(elem ->> 'mode', ''), 'solo') AS mode,
        COALESCE((elem ->> 'include_gift_wrap')::BOOLEAN, false) AS include_gift_wrap,
        NULLIF(pg_catalog.btrim(COALESCE(elem ->> 'pool_id', '')), '')::UUID AS pool_id,
        pv.label, pv.price_delta_kobo, pv.weight_grams,
        p.id AS product_id, p.title, p.solo_price_kobo, p.group_price_kobo,
        p.allow_lock_pay, p.allow_gift_drop
      FROM pg_catalog.jsonb_array_elements(p_items) AS elem
      JOIN public.product_variants pv ON pv.id = (elem ->> 'variant_id')::UUID
      JOIN public.products p ON p.id = pv.product_id
      WHERE p.vendor_id = v_vendor_rec.vendor_id
    LOOP
      IF v_line.mode NOT IN ('solo', 'group_buy', 'lock_pay', 'gift_direct', 'gift_claim', 'chip_in_gift') THEN
        RAISE EXCEPTION 'Invalid order mode: %', v_line.mode;
      END IF;
      IF v_line.mode = 'lock_pay' THEN
        IF v_inst IS NULL OR NOT v_inst.is_enabled OR NOT v_line.allow_lock_pay THEN
          RAISE EXCEPTION 'Lock & Pay is not available for "%"', v_line.title;
        END IF;
        v_vendor_mode := 'lock_pay';
      ELSIF v_line.mode = 'group_buy' THEN
        IF v_line.group_price_kobo IS NULL OR v_line.pool_id IS NULL THEN
          RAISE EXCEPTION 'Group Buy requires an active open pool for "%"', v_line.title;
        END IF;
        SELECT gp.* INTO v_pool
        FROM public.group_buy_pools gp
        JOIN public.group_buy_members gm ON gm.pool_id = gp.id
        WHERE gp.id = v_line.pool_id AND gp.product_id = v_line.product_id
          AND gp.status = 'open' AND gp.expires_at > now() AND gm.user_id = v_uid;
        IF v_pool IS NULL THEN
          RAISE EXCEPTION 'Active membership in an open group pool is required for "%"', v_line.title;
        END IF;
        v_vendor_mode := 'group_buy';
      ELSIF v_line.mode IN ('gift_direct', 'gift_claim', 'chip_in_gift') THEN
        IF NOT v_line.allow_gift_drop THEN
          RAISE EXCEPTION 'Gift Drop is not enabled for "%"', v_line.title;
        END IF;
        v_vendor_mode := v_line.mode;
      END IF;

      v_vendor_subtotal := v_vendor_subtotal + (
        (CASE WHEN v_line.mode = 'group_buy' THEN v_line.group_price_kobo ELSE v_line.solo_price_kobo END + v_line.price_delta_kobo)
        * v_line.qty
      );
      v_vendor_weight := v_vendor_weight + (v_line.weight_grams * v_line.qty);
      IF v_line.include_gift_wrap THEN
        v_vendor_wrap := v_vendor_wrap + COALESCE(v_plat.gift_wrap_fee_kobo, 0);
      END IF;
    END LOOP;

    v_vendor_delivery := 0;
    IF NOT (v_zone.is_hub_pickup AND v_zone.base_fee_kobo = 0 AND v_zone.per_kg_fee_kobo = 0) THEN
      v_extra_grams := GREATEST(0, v_vendor_weight - 2000);
      v_vendor_delivery := v_zone.base_fee_kobo
        + pg_catalog.round((v_extra_grams * v_zone.per_kg_fee_kobo)::NUMERIC / 1000)::BIGINT;
    END IF;

    v_vendor_total := v_vendor_subtotal + v_vendor_delivery + v_vendor_wrap;
    IF v_vendor_total <= 0 THEN RAISE EXCEPTION 'Invalid order total'; END IF;

    IF v_vendor_mode = 'lock_pay' AND v_vendor_total < COALESCE(v_inst.min_order_amount_kobo, 0) THEN
      RAISE EXCEPTION 'Lock & Pay requires a minimum order of % kobo', v_inst.min_order_amount_kobo;
    END IF;

    v_order_number := 'BM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8));
    v_pay_ref := 'BM-PAY-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 10));

    INSERT INTO public.orders (
      checkout_session_id, order_number, buyer_user_id, vendor_id, order_mode, status,
      delivery_zone_code, delivery_state, delivery_city, delivery_address,
      recipient_name, recipient_phone, hide_prices_from_recipient,
      subtotal_kobo, delivery_fee_kobo, gift_wrap_fee_kobo, total_kobo,
      total_weight_grams, payment_provider, payment_reference
    )
    VALUES (
      v_session_id, v_order_number, v_uid, v_vendor_rec.vendor_id, v_vendor_mode, 'awaiting_payment',
      v_zone.code, p_delivery_state, pg_catalog.btrim(p_delivery_city), pg_catalog.btrim(p_delivery_address),
      pg_catalog.btrim(p_recipient_name), pg_catalog.btrim(p_recipient_phone),
      (v_vendor_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift')),
      v_vendor_subtotal, v_vendor_delivery, v_vendor_wrap, v_vendor_total,
      v_vendor_weight, v_provider, v_pay_ref
    )
    RETURNING id INTO v_order_id;

    -- Insert order_items, reserve variant stock, create stock_holds & log stock_movements
    FOR v_line IN
      SELECT
        (elem ->> 'variant_id')::UUID AS variant_id,
        COALESCE((elem ->> 'qty')::INT, 1) AS qty,
        COALESCE(NULLIF(elem ->> 'mode', ''), 'solo') AS mode,
        NULLIF(pg_catalog.btrim(COALESCE(elem ->> 'pool_id', '')), '')::UUID AS pool_id,
        pv.label, pv.price_delta_kobo, pv.weight_grams,
        p.id AS product_id, p.title, p.solo_price_kobo, p.group_price_kobo
      FROM pg_catalog.jsonb_array_elements(p_items) AS elem
      JOIN public.product_variants pv ON pv.id = (elem ->> 'variant_id')::UUID
      JOIN public.products p ON p.id = pv.product_id
      WHERE p.vendor_id = v_vendor_rec.vendor_id
    LOOP
      INSERT INTO public.order_items (
        order_id, product_id, variant_id, title_snapshot, variant_label_snapshot,
        qty, weight_grams, unit_price_kobo, line_total_kobo
      )
      VALUES (
        v_order_id, v_line.product_id, v_line.variant_id, v_line.title, v_line.label,
        v_line.qty, v_line.weight_grams,
        (CASE WHEN v_line.mode = 'group_buy' THEN v_line.group_price_kobo ELSE v_line.solo_price_kobo END + v_line.price_delta_kobo),
        (CASE WHEN v_line.mode = 'group_buy' THEN v_line.group_price_kobo ELSE v_line.solo_price_kobo END + v_line.price_delta_kobo) * v_line.qty
      );

      UPDATE public.product_variants
      SET reserved_qty = reserved_qty + v_line.qty
      WHERE id = v_line.variant_id;

      INSERT INTO public.stock_holds (order_id, variant_id, qty, hold_type, status, expires_at)
      VALUES (v_order_id, v_line.variant_id, v_line.qty, 'checkout_soft', 'active', v_hold_expires);

      INSERT INTO public.stock_movements (variant_id, order_id, delta_qty, reason, actor_user_id)
      VALUES (v_line.variant_id, v_order_id, -v_line.qty, 'hold', v_uid);

      IF v_line.mode = 'group_buy' AND v_line.pool_id IS NOT NULL THEN
        UPDATE public.group_buy_members
        SET order_id = v_order_id
        WHERE pool_id = v_line.pool_id AND user_id = v_uid AND order_id IS NULL;
      END IF;
    END LOOP;

    v_vendor_due_now := v_vendor_total;
    IF v_vendor_mode = 'lock_pay' THEN
      SELECT * INTO v_override FROM public.client_installment_overrides WHERE user_id = v_uid;
      v_deposit_pct := COALESCE(v_override.custom_deposit_pct, v_inst.default_deposit_pct);
      v_window_days := COALESCE(v_override.custom_window_days, v_inst.default_window_max_days);
      v_grace_hours := COALESCE(v_override.custom_grace_hours, v_inst.default_grace_hours);
      v_deposit_kobo := pg_catalog.round((v_vendor_total * v_deposit_pct) / 100.0)::BIGINT;
      v_balance_kobo := v_vendor_total - v_deposit_kobo;
      v_vendor_due_now := v_deposit_kobo;

      INSERT INTO public.installment_plans (
        order_id, user_id, deposit_pct_applied, window_days_applied, grace_hours_applied,
        deposit_kobo, balance_kobo, balance_due_at, grace_expires_at
      )
      VALUES (
        v_order_id, v_uid, v_deposit_pct, v_window_days, v_grace_hours,
        v_deposit_kobo, v_balance_kobo,
        now() + (v_window_days || ' days')::INTERVAL,
        now() + (v_window_days || ' days')::INTERVAL + (v_grace_hours || ' hours')::INTERVAL
      );
    END IF;

    v_grand_subtotal := v_grand_subtotal + v_vendor_subtotal;
    v_grand_delivery := v_grand_delivery + v_vendor_delivery;
    v_grand_wrap := v_grand_wrap + v_vendor_wrap;
    v_grand_total := v_grand_total + v_vendor_total;
    v_grand_due_now := v_grand_due_now + v_vendor_due_now;
    v_grand_weight := v_grand_weight + v_vendor_weight;

    v_orders_json := v_orders_json || jsonb_build_object(
      'order_id', v_order_id,
      'order_number', v_order_number,
      'payment_reference', v_pay_ref,
      'vendor_id', v_vendor_rec.vendor_id,
      'order_mode', v_vendor_mode,
      'total_kobo', v_vendor_total,
      'due_now_kobo', v_vendor_due_now
    );
  END LOOP;

  UPDATE public.checkout_sessions
  SET subtotal_kobo = v_grand_subtotal,
      delivery_fee_kobo = v_grand_delivery,
      gift_wrap_fee_kobo = v_grand_wrap,
      total_kobo = v_grand_total,
      due_now_kobo = v_grand_due_now,
      total_weight_grams = v_grand_weight,
      updated_at = now()
  WHERE id = v_session_id;

  RETURN jsonb_build_object(
    'ok', true,
    'checkout_session_id', v_session_id,
    'session_reference', v_session_ref,
    'payment_provider', v_provider,
    'subtotal_kobo', v_grand_subtotal,
    'delivery_fee_kobo', v_grand_delivery,
    'gift_wrap_fee_kobo', v_grand_wrap,
    'total_kobo', v_grand_total,
    'due_now_kobo', v_grand_due_now,
    'total_weight_grams', v_grand_weight,
    'hold_expires_at', v_hold_expires,
    'orders', v_orders_json
  );
END;
$$;

-- 5. SUBMIT BANK TRANSFER PROOF RPC (Single order OR full multi-vendor checkout session)
CREATE OR REPLACE FUNCTION public.submit_bank_transfer_proof(
  p_order_id UUID DEFAULT NULL,
  p_checkout_session_id UUID DEFAULT NULL,
  p_bank_account_id UUID DEFAULT NULL,
  p_sender_name TEXT DEFAULT '',
  p_sender_bank TEXT DEFAULT '',
  p_bank_session_id TEXT DEFAULT '',
  p_receipt_path TEXT DEFAULT '',
  p_payment_stage TEXT DEFAULT 'full'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_plat RECORD;
  v_nip TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_bank_session_id, '')));
  v_ord RECORD;
  v_plan RECORD;
  v_stage TEXT;
  v_expected_kobo BIGINT;
  v_idx INT := 0;
  v_proof_nip TEXT;
  v_proof_id UUID;
  v_proof_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  IF NOT COALESCE(v_plat.enable_bank_transfer, true) THEN
    RAISE EXCEPTION 'Bank transfer submission is currently disabled';
  END IF;

  IF p_order_id IS NULL AND p_checkout_session_id IS NULL THEN
    RAISE EXCEPTION 'Provide either order_id or checkout_session_id';
  END IF;

  IF pg_catalog.btrim(COALESCE(p_sender_name, '')) = ''
     OR pg_catalog.btrim(COALESCE(p_sender_bank, '')) = '' THEN
    RAISE EXCEPTION 'Sender account name and sender bank are required';
  END IF;

  IF pg_catalog.length(v_nip) < 6 THEN
    RAISE EXCEPTION 'Valid NIP / bank transfer reference (at least 6 characters) is required';
  END IF;

  IF pg_catalog.btrim(COALESCE(p_receipt_path, '')) = '' THEN
    RAISE EXCEPTION 'Receipt upload is required';
  END IF;

  IF p_bank_account_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.bank_accounts WHERE id = p_bank_account_id AND is_active = true) THEN
      RAISE EXCEPTION 'Selected corporate bank account is not active';
    END IF;
  END IF;

  -- Prevent duplicate NIP session replay across unrelated orders/sessions
  IF EXISTS (
    SELECT 1 FROM public.payment_proofs pp
    WHERE pg_catalog.upper(pg_catalog.btrim(COALESCE(pp.bank_session_id, ''))) = v_nip
      AND pp.status <> 'rejected'
  ) THEN
    RAISE EXCEPTION 'This bank transfer reference / NIP Session ID has already been submitted';
  END IF;

  FOR v_ord IN
    SELECT * FROM public.orders
    WHERE buyer_user_id = v_uid
      AND (
        (p_order_id IS NOT NULL AND id = p_order_id)
        OR (p_order_id IS NULL AND checkout_session_id = p_checkout_session_id)
      )
      AND status IN ('awaiting_payment', 'deposit_paid')
    ORDER BY created_at ASC
    FOR UPDATE
  LOOP
    v_idx := v_idx + 1;

    -- Derive exact amount server-side from order & installment plan
    IF v_ord.order_mode = 'lock_pay' THEN
      SELECT * INTO v_plan FROM public.installment_plans WHERE order_id = v_ord.id;
      IF v_ord.status = 'awaiting_payment' AND v_plan IS NOT NULL THEN
        v_stage := 'deposit';
        v_expected_kobo := v_plan.deposit_kobo;
      ELSE
        v_stage := 'balance';
        v_expected_kobo := GREATEST(1, v_ord.total_kobo - v_ord.paid_kobo);
      END IF;
    ELSE
      v_stage := CASE WHEN p_payment_stage IN ('full', 'deposit', 'balance', 'pool_topup') THEN p_payment_stage ELSE 'full' END;
      v_expected_kobo := GREATEST(1, v_ord.total_kobo - v_ord.paid_kobo);
    END IF;

    v_proof_nip := CASE WHEN v_idx = 1 THEN v_nip ELSE v_nip || '-S' || v_idx::TEXT END;

    INSERT INTO public.payment_proofs (
      order_id, checkout_session_id, payer_user_id, bank_account_id,
      payment_stage, amount_kobo, sender_name, sender_bank,
      bank_session_id, receipt_path, status
    )
    VALUES (
      v_ord.id, v_ord.checkout_session_id, v_uid, p_bank_account_id,
      v_stage, v_expected_kobo, pg_catalog.btrim(p_sender_name), pg_catalog.btrim(p_sender_bank),
      v_proof_nip, pg_catalog.btrim(p_receipt_path), 'pending'
    )
    RETURNING id INTO v_proof_id;

    UPDATE public.orders
    SET status = 'awaiting_verification',
        payment_provider = 'bank_transfer',
        updated_at = now()
    WHERE id = v_ord.id;

    v_proof_ids := v_proof_ids || v_proof_id;
  END LOOP;

  IF v_idx = 0 THEN
    RAISE EXCEPTION 'No eligible unpaid orders found for your account';
  END IF;

  IF p_checkout_session_id IS NOT NULL THEN
    UPDATE public.checkout_sessions
    SET status = 'awaiting_verification', updated_at = now()
    WHERE id = p_checkout_session_id AND buyer_user_id = v_uid;
  END IF;

  INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
  VALUES (
    v_uid, 'direct', 'in_app',
    'Transfer Proof Received',
    'Your bank transfer proof (' || v_nip || ') is queued for Finance verification.',
    '/account', 'normal'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'proof_count', v_idx,
    'proof_ids', to_jsonb(v_proof_ids),
    'bank_session_id', v_nip
  );
END;
$$;

-- 6. UPGRADE verify_payment_proof TO ADVANCE GROUP POOLS, CHECKOUT SESSIONS & NOTIFY BUYER/VENDOR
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
  v_vendor_owner UUID;
  v_plan RECORD;
  v_pool_member RECORD;
  v_pool RECORD;
  v_new_paid BIGINT;
  v_next_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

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

  IF p_decision = 'rejected' THEN
    v_next_status := CASE WHEN v_order.paid_kobo > 0 AND v_order.order_mode = 'lock_pay' THEN 'deposit_paid' ELSE 'awaiting_payment' END;
    UPDATE public.orders
    SET status = v_next_status, updated_at = now()
    WHERE id = v_order.id;

    INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
    VALUES (
      v_order.buyer_user_id, 'direct', 'in_app',
      'Transfer Proof Rejected: ' || v_order.order_number,
      COALESCE(p_note, 'We could not match your bank transfer. Please re-submit a clear receipt with exact NIP reference.'),
      '/account', 'high'
    );
  ELSE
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
        v_next_status := 'awaiting_payment';
      END IF;
    END IF;

    UPDATE public.orders
    SET paid_kobo = v_new_paid,
        status = v_next_status,
        updated_at = now()
    WHERE id = v_order.id;

    -- Advance Buy Together pool if this was a group_buy order
    IF v_order.order_mode = 'group_buy' AND v_next_status = 'pool_waiting' THEN
      SELECT * INTO v_pool_member FROM public.group_buy_members WHERE order_id = v_order.id FOR UPDATE;
      IF v_pool_member IS NOT NULL AND v_pool_member.payment_status <> 'paid' THEN
        UPDATE public.group_buy_members SET payment_status = 'paid' WHERE id = v_pool_member.id;
        UPDATE public.group_buy_pools
        SET filled_slots = LEAST(target_slots, filled_slots + 1)
        WHERE id = v_pool_member.pool_id
        RETURNING * INTO v_pool;

        IF v_pool.filled_slots >= v_pool.target_slots AND v_pool.status = 'open' THEN
          UPDATE public.group_buy_pools
          SET status = 'completed', completed_at = now()
          WHERE id = v_pool.id;

          UPDATE public.orders
          SET status = 'ready_for_prep', updated_at = now()
          WHERE id IN (SELECT order_id FROM public.group_buy_members WHERE pool_id = v_pool.id AND order_id IS NOT NULL)
            AND status = 'pool_waiting';

          v_next_status := 'ready_for_prep';
        END IF;
      END IF;
    END IF;

    IF v_order.checkout_session_id IS NOT NULL THEN
      UPDATE public.checkout_sessions cs
      SET status = CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM public.orders o
              WHERE o.checkout_session_id = cs.id AND o.status IN ('awaiting_payment', 'awaiting_verification')
            ) THEN 'paid'
            ELSE 'partially_paid'
          END,
          updated_at = now()
      WHERE cs.id = v_order.checkout_session_id;
    END IF;

    INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
    VALUES (
      v_order.buyer_user_id, 'direct', 'in_app',
      'Payment Verified: ' || v_order.order_number,
      'Your bank transfer was verified. Order status is now ' || pg_catalog.replace(v_next_status, '_', ' ') || '.',
      '/account', 'normal'
    );

    IF v_next_status = 'ready_for_prep' THEN
      SELECT owner_user_id INTO v_vendor_owner FROM public.vendors WHERE id = v_order.vendor_id;
      IF v_vendor_owner IS NOT NULL THEN
        INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
        VALUES (
          v_vendor_owner, 'direct', 'in_app',
          'New Paid Order Ready: ' || v_order.order_number,
          'Payment verified for order ' || v_order.order_number || '. Open your Vendor Portal to accept and prepare.',
          '/vendor', 'high'
        );
      END IF;
    END IF;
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

-- 7. ORDER STATE MACHINE RPCs (Vendor Accept/Reject/Prep, Buyer Cancel, Expire Soft Holds)
CREATE OR REPLACE FUNCTION public.vendor_decide_order(
  p_order_id UUID,
  p_decision TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_order RECORD;
  v_item RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  IF p_decision NOT IN ('accept', 'reject') THEN
    RAISE EXCEPTION 'Decision must be accept or reject';
  END IF;

  SELECT o.*, v.owner_user_id AS vendor_owner_id
  INTO v_order
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF v_order IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;

  IF v_order.vendor_owner_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: you do not own this order vendor store';
  END IF;

  IF v_order.status NOT IN ('paid', 'ready_for_prep') THEN
    RAISE EXCEPTION 'Order in status "%" cannot be accepted or rejected', v_order.status;
  END IF;

  IF p_decision = 'accept' THEN
    UPDATE public.orders
    SET status = 'vendor_accepted', updated_at = now()
    WHERE id = p_order_id;

    INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
    VALUES (
      v_order.buyer_user_id, 'direct', 'in_app',
      'Order Accepted: ' || v_order.order_number,
      'Your vendor has accepted order ' || v_order.order_number || ' and is preparing your foodstuff pack.',
      '/account', 'normal'
    );
  ELSE
    UPDATE public.orders
    SET status = 'vendor_rejected', escrow_status = 'refunded', updated_at = now()
    WHERE id = p_order_id;

    -- Restore consumed stock cleanly & record stock_movements
    FOR v_item IN SELECT * FROM public.order_items WHERE order_id = p_order_id
    LOOP
      UPDATE public.product_variants
      SET stock_qty = stock_qty + v_item.qty
      WHERE id = v_item.variant_id;

      INSERT INTO public.stock_movements (variant_id, order_id, delta_qty, reason, actor_user_id)
      VALUES (v_item.variant_id, p_order_id, v_item.qty, 'vendor_reject', v_uid);
    END LOOP;

    -- Refund any verified paid_kobo into buyer wallet ledger cleanly
    IF v_order.paid_kobo > 0 THEN
      PERFORM public.credit_wallet_ledger(
        v_order.buyer_user_id,
        'vendor-reject-' || p_order_id::TEXT,
        'admin_adjustment',
        v_order.paid_kobo,
        v_order.order_number,
        'Refund for vendor-rejected order ' || v_order.order_number
      );
    END IF;

    INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
    VALUES (
      v_order.buyer_user_id, 'direct', 'in_app',
      'Order Cancelled by Vendor: ' || v_order.order_number,
      'Order ' || v_order.order_number || ' could not be fulfilled (' || COALESCE(p_reason, 'stock unavailable') || '). Paid amount credited to your BesideMall balance.',
      '/account', 'high'
    );
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'vendor_order_' || p_decision, 'orders', p_order_id::TEXT, p_reason);

  RETURN jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'status', CASE WHEN p_decision = 'accept' THEN 'vendor_accepted' ELSE 'vendor_rejected' END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.vendor_start_preparing(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_order RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT o.*, v.owner_user_id AS vendor_owner_id
  INTO v_order
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF v_order IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.vendor_owner_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: not order vendor';
  END IF;
  IF v_order.status <> 'vendor_accepted' THEN
    RAISE EXCEPTION 'Order must be accepted before marking as preparing (current: %)', v_order.status;
  END IF;

  UPDATE public.orders SET status = 'preparing', updated_at = now() WHERE id = p_order_id;
  RETURN jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'preparing');
END;
$$;

CREATE OR REPLACE FUNCTION public.buyer_cancel_unpaid_order(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_order RECORD;
  v_hold RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.buyer_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: you do not own this order';
  END IF;
  IF v_order.status <> 'awaiting_payment' OR v_order.paid_kobo > 0 THEN
    RAISE EXCEPTION 'Only unpaid orders awaiting payment can be cancelled directly';
  END IF;

  FOR v_hold IN
    SELECT * FROM public.stock_holds WHERE order_id = p_order_id AND status = 'active' FOR UPDATE
  LOOP
    UPDATE public.product_variants
    SET reserved_qty = GREATEST(0, reserved_qty - v_hold.qty)
    WHERE id = v_hold.variant_id;

    UPDATE public.stock_holds SET status = 'released' WHERE id = v_hold.id;

    INSERT INTO public.stock_movements (variant_id, order_id, delta_qty, reason, actor_user_id)
    VALUES (v_hold.variant_id, p_order_id, v_hold.qty, 'release', v_uid);
  END LOOP;

  UPDATE public.orders
  SET status = 'cancelled', escrow_status = 'none', updated_at = now()
  WHERE id = p_order_id;

  RETURN jsonb_build_object('ok', true, 'order_id', p_order_id, 'status', 'cancelled');
END;
$$;

CREATE OR REPLACE FUNCTION public.release_expired_stock_holds()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hold RECORD;
  v_count INT := 0;
BEGIN
  IF NOT (SELECT private.is_privileged_db_role())
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: staff or service_role required';
  END IF;

  FOR v_hold IN
    SELECT sh.*
    FROM public.stock_holds sh
    JOIN public.orders o ON o.id = sh.order_id
    WHERE sh.status = 'active'
      AND sh.hold_type = 'checkout_soft'
      AND sh.expires_at < now()
      AND o.status = 'awaiting_payment'
    FOR UPDATE OF sh
  LOOP
    UPDATE public.product_variants
    SET reserved_qty = GREATEST(0, reserved_qty - v_hold.qty)
    WHERE id = v_hold.variant_id;

    UPDATE public.stock_holds SET status = 'expired' WHERE id = v_hold.id;

    UPDATE public.orders
    SET status = 'cancelled', escrow_status = 'none', updated_at = now()
    WHERE id = v_hold.order_id AND status = 'awaiting_payment';

    INSERT INTO public.stock_movements (variant_id, order_id, delta_qty, reason)
    VALUES (v_hold.variant_id, v_hold.order_id, v_hold.qty, 'release');

    v_count := v_count + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'released_holds', v_count);
END;
$$;

-- 8. BUY TOGETHER GROUP POOL RPCs (Create & Join)
CREATE OR REPLACE FUNCTION public.create_group_pool(
  p_product_id UUID,
  p_variant_id UUID,
  p_billing_mode TEXT DEFAULT 'split_pay',
  p_selection_mode TEXT DEFAULT 'member_choice',
  p_delivery_mode TEXT DEFAULT 'single_drop',
  p_delivery_zone_code TEXT DEFAULT 'ZONE_1_METRO',
  p_delivery_address TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_prod RECORD;
  v_var RECORD;
  v_pool_id UUID;
  v_pool_code TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT p.*, v.status AS vendor_status
  INTO v_prod
  FROM public.products p
  JOIN public.vendors v ON v.id = p.vendor_id
  WHERE p.id = p_product_id AND p.is_published = true AND p.moderation_status = 'active' AND v.status = 'active';

  IF v_prod IS NULL OR v_prod.group_price_kobo IS NULL THEN
    RAISE EXCEPTION 'Product is not eligible for Buy Together pools';
  END IF;

  SELECT * INTO v_var FROM public.product_variants WHERE id = p_variant_id AND product_id = p_product_id AND is_active = true;
  IF v_var IS NULL THEN RAISE EXCEPTION 'Invalid product variant'; END IF;

  v_pool_code := 'BM-POOL-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  INSERT INTO public.group_buy_pools (
    pool_code, product_id, creator_user_id, pool_type,
    billing_mode, selection_mode, delivery_mode, locked_variant_id,
    shared_drop_zone_code, shared_drop_address,
    target_slots, filled_slots, unit_price_snapshot_kobo,
    is_public, status, expires_at
  )
  VALUES (
    v_pool_code, p_product_id, v_uid, 'standard',
    CASE WHEN p_billing_mode IN ('split_pay', 'creator_pays_all') THEN p_billing_mode ELSE 'split_pay' END,
    CASE WHEN p_selection_mode IN ('creator_locked', 'member_choice') THEN p_selection_mode ELSE 'member_choice' END,
    CASE WHEN p_delivery_mode IN ('single_drop', 'individual_addresses') THEN p_delivery_mode ELSE 'single_drop' END,
    CASE WHEN p_selection_mode = 'creator_locked' THEN p_variant_id ELSE NULL END,
    p_delivery_zone_code, NULLIF(pg_catalog.btrim(COALESCE(p_delivery_address, '')), ''),
    v_prod.group_target_slots, 0, v_prod.group_price_kobo + v_var.price_delta_kobo,
    true, 'open', now() + (COALESCE(v_prod.pool_duration_hours, 48) || ' hours')::INTERVAL
  )
  RETURNING id INTO v_pool_id;

  INSERT INTO public.group_buy_members (pool_id, user_id, chosen_variant_id, delivery_zone_code, delivery_address, payment_status)
  VALUES (v_pool_id, v_uid, p_variant_id, p_delivery_zone_code, NULLIF(pg_catalog.btrim(COALESCE(p_delivery_address, '')), ''), 'pending');

  RETURN jsonb_build_object('ok', true, 'pool_id', v_pool_id, 'pool_code', v_pool_code, 'target_slots', v_prod.group_target_slots);
END;
$$;

CREATE OR REPLACE FUNCTION public.join_group_pool(
  p_pool_code TEXT,
  p_variant_id UUID,
  p_delivery_zone_code TEXT DEFAULT 'ZONE_1_METRO',
  p_delivery_address TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_pool RECORD;
  v_member_count INT;
  v_effective_variant UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_pool
  FROM public.group_buy_pools
  WHERE pool_code = pg_catalog.upper(pg_catalog.btrim(p_pool_code))
  FOR UPDATE;

  IF v_pool IS NULL OR v_pool.status <> 'open' OR v_pool.expires_at <= now() THEN
    RAISE EXCEPTION 'Group pool is closed or expired';
  END IF;

  SELECT COUNT(*)::INT INTO v_member_count
  FROM public.group_buy_members
  WHERE pool_id = v_pool.id;

  IF v_member_count >= v_pool.target_slots THEN
    RAISE EXCEPTION 'This Buy Together pool is already full';
  END IF;

  IF EXISTS (SELECT 1 FROM public.group_buy_members WHERE pool_id = v_pool.id AND user_id = v_uid) THEN
    RETURN jsonb_build_object('ok', true, 'pool_id', v_pool.id, 'pool_code', v_pool.pool_code, 'already_member', true);
  END IF;

  v_effective_variant := COALESCE(v_pool.locked_variant_id, p_variant_id);
  IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE id = v_effective_variant AND product_id = v_pool.product_id AND is_active = true) THEN
    RAISE EXCEPTION 'Selected pack variant does not belong to this pool product';
  END IF;

  INSERT INTO public.group_buy_members (pool_id, user_id, chosen_variant_id, delivery_zone_code, delivery_address, payment_status)
  VALUES (v_pool.id, v_uid, v_effective_variant, p_delivery_zone_code, NULLIF(pg_catalog.btrim(COALESCE(p_delivery_address, '')), ''), 'pending');

  RETURN jsonb_build_object('ok', true, 'pool_id', v_pool.id, 'pool_code', v_pool.pool_code, 'already_member', false);
END;
$$;

-- 9. SCOPED READ RPCs (Buyer Orders, Vendor Incoming Orders, Admin Payment Verification Queue)
CREATE OR REPLACE FUNCTION public.get_my_orders()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'order_number', o.order_number,
        'payment_reference', o.payment_reference,
        'checkout_session_id', o.checkout_session_id,
        'order_mode', o.order_mode,
        'status', o.status,
        'payment_provider', o.payment_provider,
        'delivery_zone_code', o.delivery_zone_code,
        'delivery_state', o.delivery_state,
        'delivery_city', o.delivery_city,
        'delivery_address', o.delivery_address,
        'recipient_name', o.recipient_name,
        'recipient_phone', o.recipient_phone,
        'subtotal_kobo', o.subtotal_kobo,
        'delivery_fee_kobo', o.delivery_fee_kobo,
        'gift_wrap_fee_kobo', o.gift_wrap_fee_kobo,
        'total_kobo', o.total_kobo,
        'paid_kobo', o.paid_kobo,
        'total_weight_grams', o.total_weight_grams,
        'created_at', o.created_at,
        'vendor_name', v.business_name,
        'vendor_slug', v.slug,
        'items', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            jsonb_build_object(
              'id', oi.id,
              'title', oi.title_snapshot,
              'variant_label', oi.variant_label_snapshot,
              'qty', oi.qty,
              'weight_grams', oi.weight_grams,
              'unit_price_kobo', oi.unit_price_kobo,
              'line_total_kobo', oi.line_total_kobo
            )
          )
          FROM public.order_items oi WHERE oi.order_id = o.id
        ), '[]'::jsonb),
        'proofs', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            jsonb_build_object(
              'id', pp.id,
              'amount_kobo', pp.amount_kobo,
              'payment_stage', pp.payment_stage,
              'sender_name', pp.sender_name,
              'sender_bank', pp.sender_bank,
              'bank_session_id', pp.bank_session_id,
              'status', pp.status,
              'review_note', pp.review_note,
              'created_at', pp.created_at
            )
            ORDER BY pp.created_at DESC
          )
          FROM public.payment_proofs pp WHERE pp.order_id = o.id
        ), '[]'::jsonb),
        'installment', (
          SELECT jsonb_build_object(
            'deposit_kobo', ip.deposit_kobo,
            'balance_kobo', ip.balance_kobo,
            'balance_due_at', ip.balance_due_at,
            'status', ip.status
          )
          FROM public.installment_plans ip WHERE ip.order_id = o.id
        )
      )
      ORDER BY o.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_rows
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE o.buyer_user_id = v_uid;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_vendor_orders()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_vendor_id UUID;
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT id INTO v_vendor_id FROM public.vendors WHERE owner_user_id = v_uid;
  IF v_vendor_id IS NULL THEN RETURN '[]'::jsonb; END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'order_number', o.order_number,
        'order_mode', o.order_mode,
        'status', o.status,
        'delivery_state', o.delivery_state,
        'delivery_city', o.delivery_city,
        'subtotal_kobo', o.subtotal_kobo,
        'total_kobo', o.total_kobo,
        'paid_kobo', o.paid_kobo,
        'total_weight_grams', o.total_weight_grams,
        'created_at', o.created_at,
        'items', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            jsonb_build_object(
              'id', oi.id,
              'title', oi.title_snapshot,
              'variant_label', oi.variant_label_snapshot,
              'qty', oi.qty,
              'weight_grams', oi.weight_grams,
              'line_total_kobo', oi.line_total_kobo
            )
          )
          FROM public.order_items oi WHERE oi.order_id = o.id
        ), '[]'::jsonb)
      )
      ORDER BY (CASE WHEN o.status IN ('ready_for_prep', 'paid') THEN 0 WHEN o.status IN ('vendor_accepted', 'preparing') THEN 1 ELSE 2 END) ASC, o.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_rows
  FROM public.orders o
  WHERE o.vendor_id = v_vendor_id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_payment_proofs()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Finance or Owner clearance required';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', pp.id,
        'order_id', pp.order_id,
        'order_number', o.order_number,
        'payment_reference', o.payment_reference,
        'order_mode', o.order_mode,
        'order_status', o.status,
        'order_total_kobo', o.total_kobo,
        'payment_stage', pp.payment_stage,
        'amount_kobo', pp.amount_kobo,
        'sender_name', pp.sender_name,
        'sender_bank', pp.sender_bank,
        'bank_session_id', COALESCE(pp.bank_session_id, ''),
        'receipt_path', pp.receipt_path,
        'status', pp.status,
        'review_note', pp.review_note,
        'buyer_email', pr.email,
        'vendor_name', v.business_name,
        'created_at', pp.created_at
      )
      ORDER BY (CASE WHEN pp.status = 'pending' THEN 0 ELSE 1 END) ASC, pp.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_rows
  FROM public.payment_proofs pp
  JOIN public.orders o ON o.id = pp.order_id
  JOIN public.profiles pr ON pr.id = pp.payer_user_id
  JOIN public.vendors v ON v.id = o.vendor_id;

  RETURN v_rows;
END;
$$;

-- 10. ENABLE REALTIME PUBLICATION ON ORDERS, PAYMENT PROOFS & GROUP POOLS
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'orders') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'payment_proofs') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.payment_proofs;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'group_buy_pools') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.group_buy_pools;
    END IF;
  END IF;
END $$;

-- 11. EXPLICIT FUNCTION GRANTS (Least Privilege)
REVOKE ALL ON FUNCTION public.upsert_corporate_bank_account(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.toggle_corporate_bank_account(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_checkout_session_orders(JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_bank_transfer_proof(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vendor_decide_order(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.vendor_start_preparing(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.buyer_cancel_unpaid_order(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_expired_stock_holds() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_group_pool(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.join_group_pool(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_my_orders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_vendor_orders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_admin_payment_proofs() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.upsert_corporate_bank_account(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_corporate_bank_account(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_checkout_session_orders(JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_bank_transfer_proof(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_decide_order(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_start_preparing(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.buyer_cancel_unpaid_order(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_stock_holds() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_group_pool(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_group_pool(TEXT, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_orders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_vendor_orders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_payment_proofs() TO authenticated;
