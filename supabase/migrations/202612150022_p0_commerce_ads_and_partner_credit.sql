-- =============================================================================
-- BesideMall Migration 0022: Guide P0 Integrity, Real Platform Ads Engine &
-- Partner-Driven Business Finance / Credit Module
-- Covers Guide 2.1 (Pay-for-Me), 2.2 (Group Pools), 2.3 (Gifting), 2.4
-- (Checkout Idempotency), Real Platform Ads, and 3.1-3.6 (Partner Offers,
-- Closed Credit RLS Hole, Sequence Refs, Maker-Checker Disbursement/Repayment).
-- Idempotent migration (runs cleanly on top of migrations 0001-0021).
-- =============================================================================

-- =============================================================================
-- 1. PAY-FOR-ME (Guide 2.1): High-Entropy Token, Privacy-Safe Read & Real Proof
-- =============================================================================
ALTER TABLE public.pay_for_me_links
  ADD COLUMN IF NOT EXISTS payment_reference TEXT,
  ADD COLUMN IF NOT EXISTS payer_name TEXT,
  ADD COLUMN IF NOT EXISTS payer_bank TEXT,
  ADD COLUMN IF NOT EXISTS bank_session_id TEXT,
  ADD COLUMN IF NOT EXISTS receipt_path TEXT,
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pfm_payment_ref
  ON public.pay_for_me_links (payment_reference)
  WHERE payment_reference IS NOT NULL;

CREATE OR REPLACE FUNCTION public.create_pay_for_me_request(
  p_order_id UUID,
  p_requester_note TEXT DEFAULT NULL,
  p_expires_hours INT DEFAULT 48
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_ord RECORD;
  v_existing RECORD;
  v_token TEXT;
  v_ref TEXT;
  v_hours INT := LEAST(GREATEST(COALESCE(p_expires_hours, 48), 1), 168);
  v_exp TIMESTAMPTZ;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_ord
  FROM public.orders
  WHERE id = p_order_id AND buyer_user_id = v_uid;

  IF v_ord IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_ord.status NOT IN ('awaiting_payment', 'awaiting_verification') THEN
    RAISE EXCEPTION 'Pay-for-Me links can only be created for unpaid orders';
  END IF;

  SELECT * INTO v_existing
  FROM public.pay_for_me_links
  WHERE order_id = p_order_id;

  IF v_existing IS NOT NULL AND v_existing.status = 'open' AND v_existing.expires_at > now() THEN
    RETURN jsonb_build_object(
      'ok', true,
      'token', v_existing.share_code,
      'payment_reference', v_existing.payment_reference,
      'expires_at', v_existing.expires_at,
      'share_url', 'https://besidemall.com/pay-for-me/' || v_existing.share_code
    );
  END IF;

  -- High-entropy 128-bit CSPRNG token (unguessable)
  v_token := 'pfm_' || pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '');
  v_ref := 'BM-PFM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 10));
  v_exp := now() + make_interval(hours => v_hours);

  INSERT INTO public.pay_for_me_links (
    share_code, requester_user_id, order_id, requester_note,
    payment_reference, status, expires_at
  )
  VALUES (
    v_token, v_uid, p_order_id, LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_requester_note, '')), ''), 240),
    v_ref, 'open', v_exp
  )
  ON CONFLICT (order_id) DO UPDATE SET
    share_code = EXCLUDED.share_code,
    requester_note = EXCLUDED.requester_note,
    payment_reference = EXCLUDED.payment_reference,
    status = 'open',
    expires_at = EXCLUDED.expires_at;

  RETURN jsonb_build_object(
    'ok', true,
    'token', v_token,
    'payment_reference', v_ref,
    'expires_at', v_exp,
    'share_url', 'https://besidemall.com/pay-for-me/' || v_token
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_pay_for_me_request(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm TEXT := pg_catalog.btrim(COALESCE(p_token, ''));
  v_link RECORD;
  v_ord RECORD;
  v_first_name TEXT;
  v_items JSONB;
  v_banks JSONB;
  v_eff_status TEXT;
BEGIN
  IF pg_catalog.length(v_norm) < 8 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_link
  FROM public.pay_for_me_links
  WHERE share_code = v_norm
  LIMIT 1;

  IF v_link IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT id, order_number, delivery_city, delivery_state,
         subtotal_kobo, delivery_fee_kobo, total_kobo, status
  INTO v_ord
  FROM public.orders
  WHERE id = v_link.order_id;

  IF v_ord IS NULL THEN
    RETURN NULL;
  END IF;

  v_eff_status := v_link.status;
  IF v_ord.status IN ('paid', 'ready_for_prep', 'vendor_accepted', 'preparing', 'in_transit', 'delivered', 'completed') THEN
    v_eff_status := 'paid';
  ELSIF v_link.status = 'open' AND v_link.expires_at <= now() THEN
    v_eff_status := 'expired';
  END IF;

  -- Privacy: ONLY expose requester's first name (never street address, phone, or email)
  SELECT COALESCE(NULLIF(pg_catalog.split_part(pg_catalog.btrim(full_name), ' ', 1), ''), 'A BesideMall Shopper')
  INTO v_first_name
  FROM public.profiles
  WHERE id = v_link.requester_user_id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'title', oi.title_snapshot,
        'variant_label', oi.variant_label_snapshot,
        'qty', oi.qty,
        'line_total_kobo', oi.line_total_kobo
      )
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.order_items oi
  WHERE oi.order_id = v_ord.id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', b.id,
        'bank_name', b.bank_name,
        'account_name', b.account_name,
        'account_number', b.account_number,
        'instructions', b.instructions
      )
    ),
    '[]'::jsonb
  )
  INTO v_banks
  FROM public.bank_accounts b
  WHERE b.is_active = true;

  RETURN jsonb_build_object(
    'token', v_link.share_code,
    'payment_reference', COALESCE(v_link.payment_reference, v_ord.order_number),
    'status', v_eff_status,
    'order_status', v_ord.status,
    'expires_at', v_link.expires_at,
    'requester_first_name', v_first_name,
    'requester_note', v_link.requester_note,
    'destination_summary', v_ord.delivery_city || ', ' || v_ord.delivery_state,
    'order_number', v_ord.order_number,
    'subtotal_kobo', v_ord.subtotal_kobo,
    'delivery_fee_kobo', v_ord.delivery_fee_kobo,
    'total_kobo', v_ord.total_kobo,
    'items', v_items,
    'bank_accounts', v_banks,
    'submitted_at', v_link.submitted_at
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_pay_for_me_payment(
  p_token TEXT,
  p_bank_account_id UUID,
  p_payer_name TEXT,
  p_payer_bank TEXT,
  p_bank_session_id TEXT,
  p_receipt_path TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm TEXT := pg_catalog.btrim(COALESCE(p_token, ''));
  v_sess TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_bank_session_id, '')));
  v_receipt TEXT := pg_catalog.btrim(COALESCE(p_receipt_path, ''));
  v_link RECORD;
  v_ord RECORD;
  v_proof_id UUID;
BEGIN
  IF pg_catalog.length(v_norm) < 8 THEN RAISE EXCEPTION 'Invalid Pay-for-Me token'; END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_payer_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Enter the sender account name';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_payer_bank, ''))) < 2 THEN
    RAISE EXCEPTION 'Enter the sender bank name';
  END IF;
  IF pg_catalog.length(v_sess) < 6 THEN
    RAISE EXCEPTION 'Enter a valid NIP session ID or transfer reference';
  END IF;
  IF pg_catalog.length(v_receipt) < 4 THEN
    RAISE EXCEPTION 'Upload a bank transfer receipt before submitting';
  END IF;

  SELECT * INTO v_link
  FROM public.pay_for_me_links
  WHERE share_code = v_norm
  FOR UPDATE;

  IF v_link IS NULL THEN RAISE EXCEPTION 'Pay-for-Me link not found'; END IF;
  IF v_link.status <> 'open' THEN RAISE EXCEPTION 'This Pay-for-Me link is already %', v_link.status; END IF;
  IF v_link.expires_at <= now() THEN
    UPDATE public.pay_for_me_links SET status = 'expired' WHERE id = v_link.id;
    RAISE EXCEPTION 'This Pay-for-Me link has expired';
  END IF;

  SELECT * INTO v_ord FROM public.orders WHERE id = v_link.order_id FOR UPDATE;
  IF v_ord IS NULL THEN RAISE EXCEPTION 'Linked order not found'; END IF;
  IF v_ord.status NOT IN ('awaiting_payment', 'awaiting_verification') THEN
    RAISE EXCEPTION 'Order is no longer awaiting payment';
  END IF;

  -- Replay protection across payment_proofs
  IF EXISTS (
    SELECT 1 FROM public.payment_proofs
    WHERE pg_catalog.upper(bank_session_id) = v_sess
      AND status <> 'rejected'
  ) THEN
    RAISE EXCEPTION 'This transfer reference has already been submitted';
  END IF;

  INSERT INTO public.payment_proofs (
    order_id,
    payer_user_id,
    bank_account_id,
    payment_stage,
    amount_kobo,
    sender_name,
    sender_bank,
    bank_session_id,
    receipt_path,
    status
  )
  VALUES (
    v_ord.id,
    COALESCE((SELECT auth.uid()), v_link.requester_user_id),
    p_bank_account_id,
    'full',
    v_ord.total_kobo,
    pg_catalog.btrim(p_payer_name),
    pg_catalog.btrim(p_payer_bank),
    v_sess,
    v_receipt,
    'pending'
  )
  RETURNING id INTO v_proof_id;

  UPDATE public.orders
  SET status = 'awaiting_verification',
      updated_at = now()
  WHERE id = v_ord.id
    AND status = 'awaiting_payment';

  UPDATE public.pay_for_me_links
  SET paid_by_user_id = COALESCE((SELECT auth.uid()), paid_by_user_id),
      payer_name = pg_catalog.btrim(p_payer_name),
      payer_bank = pg_catalog.btrim(p_payer_bank),
      bank_session_id = v_sess,
      receipt_path = v_receipt,
      submitted_at = now()
  WHERE id = v_link.id;

  RETURN jsonb_build_object(
    'ok', true,
    'proof_id', v_proof_id,
    'order_number', v_ord.order_number,
    'status', 'awaiting_verification'
  );
END;
$$;

-- =============================================================================
-- 2. BUY TOGETHER POOLS (Guide 2.2): Real Read, Multi-Slot Join & Expiry Choice
-- =============================================================================
ALTER TABLE public.group_buy_members
  ADD COLUMN IF NOT EXISTS slot_count INT NOT NULL DEFAULT 1 CHECK (slot_count >= 1);

CREATE OR REPLACE FUNCTION public.get_group_pool_by_code(p_pool_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_pool_code, '')));
  v_uid UUID := (SELECT auth.uid());
  v_pool RECORD;
  v_prod RECORD;
  v_members JSONB;
  v_my_member RECORD;
  v_eff_status TEXT;
BEGIN
  IF pg_catalog.length(v_norm) < 4 THEN RETURN NULL; END IF;

  SELECT * INTO v_pool
  FROM public.group_buy_pools
  WHERE pg_catalog.upper(pool_code) = v_norm
  LIMIT 1;

  IF v_pool IS NULL THEN RETURN NULL; END IF;

  SELECT p.id, p.slug, p.title, p.unit_label, p.solo_price_kobo, p.group_price_kobo,
         p.image_urls, p.weight_grams,
         v.business_name AS vendor_name, v.slug AS vendor_slug,
         (
           SELECT COALESCE(pg_catalog.jsonb_agg(jsonb_build_object(
             'id', pv.id, 'label', pv.label, 'weight_grams', pv.weight_grams,
             'price_delta_kobo', pv.price_delta_kobo,
             'stock_qty', GREATEST(0, pv.stock_qty - pv.reserved_qty)
           ) ORDER BY pv.price_delta_kobo ASC), '[]'::jsonb)
           FROM public.product_variants pv
           WHERE pv.product_id = p.id AND pv.is_active = true
         ) AS variants
  INTO v_prod
  FROM public.products p
  JOIN public.vendors v ON v.id = p.vendor_id
  WHERE p.id = v_pool.product_id;

  v_eff_status := v_pool.status;
  IF v_pool.status = 'open' AND v_pool.expires_at <= now() THEN
    v_eff_status := 'expired';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'initials', pg_catalog.upper(SUBSTRING(COALESCE(NULLIF(pr.full_name, ''), 'BM') FROM 1 FOR 2)),
        'slot_count', m.slot_count,
        'payment_status', m.payment_status,
        'is_creator', (m.user_id = v_pool.creator_user_id),
        'is_me', (v_uid IS NOT NULL AND m.user_id = v_uid),
        'joined_at', m.created_at
      )
      ORDER BY m.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_members
  FROM public.group_buy_members m
  LEFT JOIN public.profiles pr ON pr.id = m.user_id
  WHERE m.pool_id = v_pool.id;

  IF v_uid IS NOT NULL THEN
    SELECT id, slot_count, payment_status, expiry_choice
    INTO v_my_member
    FROM public.group_buy_members
    WHERE pool_id = v_pool.id AND user_id = v_uid
    LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'id', v_pool.id,
    'pool_code', v_pool.pool_code,
    'pool_type', v_pool.pool_type,
    'billing_mode', v_pool.billing_mode,
    'selection_mode', v_pool.selection_mode,
    'delivery_mode', v_pool.delivery_mode,
    'locked_variant_id', v_pool.locked_variant_id,
    'target_slots', v_pool.target_slots,
    'filled_slots', v_pool.filled_slots,
    'slots_remaining', GREATEST(0, v_pool.target_slots - v_pool.filled_slots),
    'unit_price_snapshot_kobo', v_pool.unit_price_snapshot_kobo,
    'status', v_eff_status,
    'expires_at', v_pool.expires_at,
    'completed_at', v_pool.completed_at,
    'created_at', v_pool.created_at,
    'product', to_jsonb(v_prod),
    'members', v_members,
    'my_membership', CASE WHEN v_my_member IS NOT NULL THEN to_jsonb(v_my_member) ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_open_group_pools(p_limit INT DEFAULT 12)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  SELECT COALESCE(
    pg_catalog.jsonb_agg(row_obj),
    '[]'::jsonb
  )
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', g.id,
      'pool_code', g.pool_code,
      'pool_type', g.pool_type,
      'billing_mode', g.billing_mode,
      'delivery_mode', g.delivery_mode,
      'target_slots', g.target_slots,
      'filled_slots', g.filled_slots,
      'slots_remaining', GREATEST(0, g.target_slots - g.filled_slots),
      'unit_price_snapshot_kobo', g.unit_price_snapshot_kobo,
      'expires_at', g.expires_at,
      'product_title', p.title,
      'product_slug', p.slug,
      'image_urls', p.image_urls,
      'vendor_name', v.business_name
    ) AS row_obj
    FROM public.group_buy_pools g
    JOIN public.products p ON p.id = g.product_id
    JOIN public.vendors v ON v.id = p.vendor_id
    WHERE g.is_public = true
      AND g.status = 'open'
      AND g.expires_at > now()
    ORDER BY (g.target_slots - g.filled_slots) ASC, g.expires_at ASC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 40)
  ) sub;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_group_pool_slots(
  p_pool_code TEXT,
  p_variant_id UUID,
  p_slot_count INT DEFAULT 1,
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
  v_slots INT := GREATEST(1, COALESCE(p_slot_count, 1));
  v_effective_variant UUID;
  v_new_filled INT;
  v_new_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_pool
  FROM public.group_buy_pools
  WHERE pg_catalog.upper(pool_code) = pg_catalog.upper(pg_catalog.btrim(p_pool_code))
  FOR UPDATE;

  IF v_pool IS NULL THEN RAISE EXCEPTION 'Pool not found'; END IF;
  IF v_pool.status <> 'open' OR v_pool.expires_at <= now() THEN
    RAISE EXCEPTION 'This pool is no longer open for joining';
  END IF;
  IF (SELECT COALESCE(SUM(slot_count), 0) FROM public.group_buy_members WHERE pool_id = v_pool.id) + v_slots > v_pool.target_slots THEN
    RAISE EXCEPTION 'Not enough slots remaining in this pool';
  END IF;

  IF EXISTS (SELECT 1 FROM public.group_buy_members WHERE pool_id = v_pool.id AND user_id = v_uid) THEN
    RAISE EXCEPTION 'You have already joined this pool';
  END IF;

  v_effective_variant := CASE
    WHEN v_pool.selection_mode = 'creator_locked' AND v_pool.locked_variant_id IS NOT NULL
      THEN v_pool.locked_variant_id
    ELSE p_variant_id
  END;

  INSERT INTO public.group_buy_members (
    pool_id, user_id, chosen_variant_id, slot_count,
    delivery_zone_code, delivery_address, payment_status
  )
  VALUES (
    v_pool.id, v_uid, v_effective_variant, v_slots,
    p_delivery_zone_code, NULLIF(pg_catalog.btrim(COALESCE(p_delivery_address, '')), ''),
    'pending'
  );

  SELECT COALESCE(SUM(slot_count), 0)::INT INTO v_new_filled
  FROM public.group_buy_members
  WHERE pool_id = v_pool.id;
  v_new_status := CASE WHEN v_new_filled >= v_pool.target_slots THEN 'completed' ELSE 'open' END;

  UPDATE public.group_buy_pools
  SET filled_slots = v_new_filled,
      status = v_new_status,
      completed_at = CASE WHEN v_new_status = 'completed' THEN now() ELSE completed_at END
  WHERE id = v_pool.id;

  RETURN jsonb_build_object(
    'ok', true,
    'pool_id', v_pool.id,
    'pool_code', v_pool.pool_code,
    'slots_claimed', v_slots,
    'filled_slots', v_new_filled,
    'target_slots', v_pool.target_slots,
    'status', v_new_status,
    'unit_price_snapshot_kobo', v_pool.unit_price_snapshot_kobo
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_pool_expiry_preference(
  p_pool_id UUID,
  p_choice TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_updated INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  IF p_choice NOT IN ('wallet_credit', 'topup_solo', 'admin_fulfilled') THEN
    RAISE EXCEPTION 'Invalid expiry choice';
  END IF;

  UPDATE public.group_buy_members
  SET expiry_choice = p_choice
  WHERE pool_id = p_pool_id AND user_id = v_uid;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Pool membership not found';
  END IF;

  RETURN jsonb_build_object('ok', true, 'expiry_choice', p_choice);
END;
$$;

-- =============================================================================
-- 3. GIFTING (Guide 2.3): Privacy-Safe Gift Lookup RPC
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_gift_drop_by_code(p_gift_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_gift_code, '')));
  v_gift RECORD;
  v_items JSONB;
  v_eff_status TEXT;
BEGIN
  IF pg_catalog.length(v_norm) < 4 THEN RETURN NULL; END IF;

  SELECT * INTO v_gift
  FROM public.gift_drops
  WHERE pg_catalog.upper(gift_code) = v_norm
  LIMIT 1;

  IF v_gift IS NULL THEN RETURN NULL; END IF;

  v_eff_status := v_gift.claim_status;
  IF v_gift.claim_status = 'unclaimed' AND v_gift.expires_at IS NOT NULL AND v_gift.expires_at <= now() THEN
    v_eff_status := 'expired';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'title', oi.title_snapshot,
        'variant_label', oi.variant_label_snapshot,
        'qty', oi.qty,
        'image_urls', p.image_urls
      )
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.order_items oi
  LEFT JOIN public.products p ON p.id = oi.product_id
  WHERE oi.order_id = v_gift.order_id;

  -- Strictly omit prices when hide_prices = true
  RETURN jsonb_build_object(
    'gift_code', v_gift.gift_code,
    'mode', v_gift.mode,
    'sender_display_name', CASE WHEN v_gift.is_anonymous THEN 'A Secret Admirer' ELSE v_gift.sender_display_name END,
    'is_anonymous', v_gift.is_anonymous,
    'gift_message', v_gift.gift_message,
    'hide_prices', v_gift.hide_prices,
    'claim_status', v_eff_status,
    'claimed_at', v_gift.claimed_at,
    'expires_at', v_gift.expires_at,
    'items', v_items
  );
END;
$$;

-- =============================================================================
-- 4. CHECKOUT IDEMPOTENCY KEY (Guide 2.4): Prevent Double-Tap Duplicate Orders
-- =============================================================================
ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_checkout_sessions_buyer_idem
  ON public.checkout_sessions (buyer_user_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE OR REPLACE FUNCTION public.create_checkout_session_orders_idempotent(
  p_idempotency_key TEXT,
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
  v_key TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_idempotency_key, '')), '');
  v_existing RECORD;
  v_orders JSONB;
  v_result JSONB;
  v_sess_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  IF v_key IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.checkout_sessions
    WHERE buyer_user_id = v_uid AND idempotency_key = v_key
    LIMIT 1;

    IF FOUND THEN
      SELECT COALESCE(
        pg_catalog.jsonb_agg(
          jsonb_build_object(
            'order_id', o.id,
            'order_number', o.order_number,
            'vendor_id', o.vendor_id,
            'total_kobo', o.total_kobo,
            'status', o.status
          )
        ),
        '[]'::jsonb
      )
      INTO v_orders
      FROM public.orders o
      WHERE o.checkout_session_id = v_existing.id;

      RETURN jsonb_build_object(
        'ok', true,
        'idempotent_replay', true,
        'checkout_session_id', v_existing.id,
        'session_reference', v_existing.session_reference,
        'payment_provider', v_existing.payment_provider,
        'subtotal_kobo', v_existing.subtotal_kobo,
        'delivery_fee_kobo', v_existing.delivery_fee_kobo,
        'gift_wrap_fee_kobo', v_existing.gift_wrap_fee_kobo,
        'total_kobo', v_existing.total_kobo,
        'due_now_kobo', v_existing.due_now_kobo,
        'total_weight_grams', v_existing.total_weight_grams,
        'orders', v_orders
      );
    END IF;
  END IF;

  SELECT public.create_checkout_session_orders(
    p_items, p_payment_provider, p_delivery_zone_code,
    p_delivery_state, p_delivery_city, p_delivery_address,
    p_recipient_name, p_recipient_phone
  ) INTO v_result;

  IF v_key IS NOT NULL AND v_result ? 'checkout_session_id' THEN
    v_sess_id := (v_result ->> 'checkout_session_id')::UUID;
    UPDATE public.checkout_sessions
    SET idempotency_key = v_key
    WHERE id = v_sess_id AND buyer_user_id = v_uid;
  END IF;

  RETURN v_result;
END;
$$;

-- =============================================================================
-- 5. REAL PLATFORM ADVERTISING ENGINE (Persisted DB Ads + Click/Impression Tracking)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.get_active_ads(
  p_placement TEXT DEFAULT NULL,
  p_state TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'vendor_id', a.vendor_id,
        'placement', a.placement,
        'title', a.title,
        'subtitle', a.subtitle,
        'cta_label', a.cta_label,
        'target_url', a.target_url,
        'media_url', a.media_url,
        'target_states', a.target_states,
        'status', a.status,
        'starts_at', a.starts_at,
        'ends_at', a.ends_at
      )
      ORDER BY a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.ad_campaigns a
  WHERE a.status = 'active'
    AND a.starts_at <= now()
    AND a.ends_at >= now()
    AND (p_placement IS NULL OR a.placement = p_placement)
    AND (p_state IS NULL OR a.target_states IS NULL OR p_state = ANY(a.target_states));

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.track_ad_event(
  p_ad_id UUID,
  p_event_type TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_event_type = 'impression' THEN
    UPDATE public.ad_campaigns
    SET impressions_count = impressions_count + 1
    WHERE id = p_ad_id AND status = 'active';
  ELSIF p_event_type = 'click' THEN
    UPDATE public.ad_campaigns
    SET clicks_count = clicks_count + 1
    WHERE id = p_ad_id AND status = 'active';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_ad_campaign(
  p_ad_id UUID DEFAULT NULL,
  p_placement TEXT DEFAULT 'home_banner',
  p_title TEXT DEFAULT '',
  p_subtitle TEXT DEFAULT '',
  p_cta_label TEXT DEFAULT 'Shop Offer',
  p_target_url TEXT DEFAULT '/catalog',
  p_media_url TEXT DEFAULT NULL,
  p_target_states TEXT[] DEFAULT NULL,
  p_fee_kobo BIGINT DEFAULT 0,
  p_status TEXT DEFAULT 'active',
  p_duration_days INT DEFAULT 14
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
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Owner or Ops Manager MFA role required';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_title, ''))) < 3 THEN
    RAISE EXCEPTION 'Campaign title is required';
  END IF;
  IF p_placement NOT IN ('home_banner', 'category_top', 'search_boost') THEN
    RAISE EXCEPTION 'Invalid ad placement';
  END IF;
  IF p_status NOT IN ('pending_approval', 'active', 'paused', 'ended', 'rejected') THEN
    RAISE EXCEPTION 'Invalid ad status';
  END IF;

  IF p_ad_id IS NOT NULL THEN
    UPDATE public.ad_campaigns
    SET placement = p_placement,
        title = LEFT(pg_catalog.btrim(p_title), 140),
        subtitle = LEFT(pg_catalog.btrim(COALESCE(p_subtitle, '')), 260),
        cta_label = LEFT(COALESCE(NULLIF(pg_catalog.btrim(p_cta_label), ''), 'Shop Offer'), 40),
        target_url = COALESCE(NULLIF(pg_catalog.btrim(p_target_url), ''), '/catalog'),
        media_url = NULLIF(pg_catalog.btrim(COALESCE(p_media_url, '')), ''),
        target_states = p_target_states,
        fee_kobo = GREATEST(0, COALESCE(p_fee_kobo, 0)),
        status = p_status,
        approved_by = v_uid
    WHERE id = p_ad_id
    RETURNING id INTO v_id;
  ELSE
    INSERT INTO public.ad_campaigns (
      placement, title, subtitle, cta_label, target_url, media_url,
      target_states, fee_kobo, status, starts_at, ends_at, approved_by
    )
    VALUES (
      p_placement,
      LEFT(pg_catalog.btrim(p_title), 140),
      LEFT(pg_catalog.btrim(COALESCE(p_subtitle, '')), 260),
      LEFT(COALESCE(NULLIF(pg_catalog.btrim(p_cta_label), ''), 'Shop Offer'), 40),
      COALESCE(NULLIF(pg_catalog.btrim(p_target_url), ''), '/catalog'),
      NULLIF(pg_catalog.btrim(COALESCE(p_media_url, '')), ''),
      p_target_states,
      GREATEST(0, COALESCE(p_fee_kobo, 0)),
      p_status,
      now(),
      now() + make_interval(days => GREATEST(1, LEAST(COALESCE(p_duration_days, 14), 365))),
      v_uid
    )
    RETURNING id INTO v_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'status', p_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_ad_status(
  p_ad_id UUID,
  p_status TEXT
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
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Owner or Ops Manager MFA role required';
  END IF;
  IF p_status NOT IN ('pending_approval', 'active', 'paused', 'ended', 'rejected') THEN
    RAISE EXCEPTION 'Invalid ad status';
  END IF;

  UPDATE public.ad_campaigns
  SET status = p_status, approved_by = v_uid
  WHERE id = p_ad_id;

  RETURN jsonb_build_object('ok', true, 'id', p_ad_id, 'status', p_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_ad_campaigns()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  IF NOT (SELECT private.is_staff()) THEN
    RAISE EXCEPTION 'Staff MFA clearance required';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'vendor_id', a.vendor_id,
        'placement', a.placement,
        'title', a.title,
        'subtitle', a.subtitle,
        'cta_label', a.cta_label,
        'target_url', a.target_url,
        'media_url', a.media_url,
        'target_states', a.target_states,
        'fee_kobo', a.fee_kobo,
        'status', a.status,
        'starts_at', a.starts_at,
        'ends_at', a.ends_at,
        'impressions_count', a.impressions_count,
        'clicks_count', a.clicks_count,
        'created_at', a.created_at
      )
      ORDER BY a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.ad_campaigns a;

  RETURN v_rows;
END;
$$;

-- =============================================================================
-- 6. PARTNER-DRIVEN BUSINESS CREDIT / FINANCE (Guide 3.1-3.6)
-- =============================================================================
CREATE SEQUENCE IF NOT EXISTS public.credit_application_ref_seq START 1001;

ALTER TABLE public.business_credit_applications
  ADD COLUMN IF NOT EXISTS ndpa_partner_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS offer_recorded_by UUID REFERENCES public.profiles(id);

-- Close the RLS hole (Guide 3.3): ZERO direct applicant INSERT or UPDATE!
DROP POLICY IF EXISTS "Applicants submit business credit apps" ON public.business_credit_applications;
DROP POLICY IF EXISTS "Staff manage all business credit apps" ON public.business_credit_applications;
DROP POLICY IF EXISTS "Applicants view own business credit apps" ON public.business_credit_applications;
DROP POLICY IF EXISTS credit_apps_select_scoped ON public.business_credit_applications;

CREATE POLICY credit_apps_select_scoped ON public.business_credit_applications
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

-- Partner Offers Table (Guide 3.1): Partner sets all real loan terms
CREATE TABLE IF NOT EXISTS public.business_credit_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES public.business_credit_applications(id) ON DELETE CASCADE,
  partner_name TEXT NOT NULL,
  partner_reference TEXT NOT NULL,
  principal_kobo BIGINT NOT NULL CHECK (principal_kobo > 0),
  interest_basis TEXT NOT NULL DEFAULT 'flat' CHECK (interest_basis IN ('flat', 'reducing')),
  monthly_rate_pct NUMERIC(6,3) NOT NULL CHECK (monthly_rate_pct >= 0),
  origination_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (origination_fee_kobo >= 0),
  net_disbursement_kobo BIGINT NOT NULL CHECK (net_disbursement_kobo > 0),
  total_repayable_kobo BIGINT NOT NULL CHECK (total_repayable_kobo >= principal_kobo),
  effective_apr_pct NUMERIC(7,2),
  tenure_days INT NOT NULL CHECK (tenure_days IN (30, 60, 90, 120, 180)),
  late_penalty_terms TEXT NOT NULL DEFAULT 'Set by financing partner.',
  installment_schedule_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  raw_partner_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  offer_status TEXT NOT NULL DEFAULT 'offered' CHECK (offer_status IN ('offered', 'accepted', 'declined', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '7 days'),
  accepted_at TIMESTAMPTZ,
  consent_user_agent TEXT,
  recorded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_credit_offers_app ON public.business_credit_offers (application_id, created_at DESC);

ALTER TABLE public.business_credit_offers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS credit_offers_select_scoped ON public.business_credit_offers;
CREATE POLICY credit_offers_select_scoped ON public.business_credit_offers
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.business_credit_applications a
      WHERE a.id = business_credit_offers.application_id
        AND a.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_staff())
  );

GRANT SELECT ON public.business_credit_offers TO authenticated;

-- Server-side credit application submission (forces status='submitted', nulls staff fields, sequence ref)
CREATE OR REPLACE FUNCTION public.submit_credit_application(
  p_business_type TEXT,
  p_business_name TEXT,
  p_applicant_name TEXT,
  p_email TEXT,
  p_phone TEXT,
  p_state TEXT,
  p_cac_or_nin_ref TEXT,
  p_bvn_last4 TEXT,
  p_monthly_revenue_kobo BIGINT,
  p_purpose TEXT,
  p_guarantor_name TEXT,
  p_guarantor_phone TEXT,
  p_bank_name TEXT,
  p_account_name TEXT,
  p_account_number TEXT,
  p_requested_amount_kobo BIGINT,
  p_tenure_days INT,
  p_ndpa_consent BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_settings RECORD;
  v_ref TEXT;
  v_app_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT COALESCE(p_ndpa_consent, false) THEN
    RAISE EXCEPTION 'NDPA data-sharing consent with our financing partner is required';
  END IF;

  SELECT * INTO v_settings FROM public.credit_settings WHERE id = true LIMIT 1;
  IF v_settings IS NULL OR NOT v_settings.is_enabled THEN
    RAISE EXCEPTION 'BesideMall Finance applications are currently paused';
  END IF;

  IF p_business_type NOT IN ('restaurant', 'trader', 'farmer') THEN
    RAISE EXCEPTION 'Invalid business type';
  END IF;
  IF p_tenure_days NOT IN (30, 60, 90) THEN
    RAISE EXCEPTION 'Tenure must be 30, 60, or 90 days';
  END IF;
  IF p_requested_amount_kobo < v_settings.min_loan_kobo THEN
    RAISE EXCEPTION 'Requested amount is below minimum allowed';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_bvn_last4, ''))) <> 4 THEN
    RAISE EXCEPTION 'BVN last 4 digits must be exactly 4 digits';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_account_number, ''))) <> 10 THEN
    RAISE EXCEPTION 'Settlement NUBAN must be 10 digits';
  END IF;

  v_ref := 'BM-FIN-' || pg_catalog.lpad(nextval('public.credit_application_ref_seq')::TEXT, 5, '0');

  INSERT INTO public.business_credit_applications (
    user_id, reference_code, business_type, business_name, applicant_name,
    email, phone, state, cac_or_nin_ref, bvn_last4, monthly_revenue_kobo,
    purpose, guarantor_name, guarantor_phone, bank_name, account_name,
    account_number, requested_amount_kobo, approved_amount_kobo, tenure_days,
    monthly_interest_pct, origination_fee_pct, total_repayable_kobo,
    partner_lender_name, partner_reference, disbursed_at, status,
    review_note, reviewed_by, ndpa_partner_consent_at
  )
  VALUES (
    v_uid, v_ref, p_business_type, pg_catalog.btrim(p_business_name),
    pg_catalog.btrim(p_applicant_name), pg_catalog.lower(pg_catalog.btrim(p_email)),
    pg_catalog.btrim(p_phone), pg_catalog.btrim(p_state),
    pg_catalog.btrim(p_cac_or_nin_ref), pg_catalog.btrim(p_bvn_last4),
    GREATEST(0, COALESCE(p_monthly_revenue_kobo, 0)),
    pg_catalog.btrim(p_purpose), pg_catalog.btrim(p_guarantor_name),
    pg_catalog.btrim(p_guarantor_phone), pg_catalog.btrim(p_bank_name),
    pg_catalog.btrim(p_account_name), pg_catalog.btrim(p_account_number),
    p_requested_amount_kobo, NULL, p_tenure_days,
    0, 0, 0,
    COALESCE(v_settings.partner_lender_name, 'Licensed Partner Lender'),
    NULL, NULL, 'submitted',
    NULL, NULL, now()
  )
  RETURNING id INTO v_app_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_app_id,
    'reference_code', v_ref,
    'status', 'submitted',
    'partner_lender_name', COALESCE(v_settings.partner_lender_name, 'Licensed Partner Lender')
  );
END;
$$;

-- Staff records partner's official offer (Maker)
CREATE OR REPLACE FUNCTION public.record_partner_offer(
  p_application_id UUID,
  p_partner_name TEXT,
  p_partner_reference TEXT,
  p_principal_kobo BIGINT,
  p_interest_basis TEXT,
  p_monthly_rate_pct NUMERIC,
  p_origination_fee_kobo BIGINT,
  p_total_repayable_kobo BIGINT,
  p_effective_apr_pct NUMERIC,
  p_tenure_days INT,
  p_late_penalty_terms TEXT,
  p_installment_schedule_json JSONB,
  p_expires_days INT DEFAULT 7
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_app RECORD;
  v_offer_id UUID;
  v_net BIGINT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Authorized Finance/Ops MFA role required';
  END IF;

  SELECT * INTO v_app FROM public.business_credit_applications WHERE id = p_application_id FOR UPDATE;
  IF v_app IS NULL THEN RAISE EXCEPTION 'Credit application not found'; END IF;
  IF v_app.status NOT IN ('submitted', 'under_review', 'partner_submitted') THEN
    RAISE EXCEPTION 'Cannot record offer for application in status %', v_app.status;
  END IF;

  v_net := GREATEST(1, p_principal_kobo - GREATEST(0, COALESCE(p_origination_fee_kobo, 0)));

  INSERT INTO public.business_credit_offers (
    application_id, partner_name, partner_reference, principal_kobo,
    interest_basis, monthly_rate_pct, origination_fee_kobo, net_disbursement_kobo,
    total_repayable_kobo, effective_apr_pct, tenure_days, late_penalty_terms,
    installment_schedule_json, offer_status, expires_at, recorded_by
  )
  VALUES (
    p_application_id, pg_catalog.btrim(p_partner_name), pg_catalog.btrim(p_partner_reference),
    p_principal_kobo, COALESCE(NULLIF(p_interest_basis, ''), 'flat'),
    GREATEST(0, p_monthly_rate_pct), GREATEST(0, COALESCE(p_origination_fee_kobo, 0)),
    v_net, p_total_repayable_kobo, p_effective_apr_pct, p_tenure_days,
    COALESCE(NULLIF(pg_catalog.btrim(p_late_penalty_terms), ''), 'Per financing partner agreement'),
    COALESCE(p_installment_schedule_json, '[]'::jsonb), 'offered',
    now() + make_interval(days => GREATEST(1, LEAST(COALESCE(p_expires_days, 7), 30))),
    v_uid
  )
  RETURNING id INTO v_offer_id;

  UPDATE public.business_credit_applications
  SET status = 'approved',
      approved_amount_kobo = p_principal_kobo,
      total_repayable_kobo = p_total_repayable_kobo,
      monthly_interest_pct = p_monthly_rate_pct,
      partner_lender_name = pg_catalog.btrim(p_partner_name),
      partner_reference = pg_catalog.btrim(p_partner_reference),
      reviewed_by = v_uid,
      offer_recorded_by = v_uid
  WHERE id = p_application_id;

  RETURN jsonb_build_object('ok', true, 'offer_id', v_offer_id, 'status', 'approved');
END;
$$;

-- Applicant explicitly accepts a partner offer (generates repayments from partner's schedule)
CREATE OR REPLACE FUNCTION public.accept_credit_offer(
  p_offer_id UUID,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_offer RECORD;
  v_app RECORD;
  v_inst JSONB;
  v_idx INT := 0;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_offer FROM public.business_credit_offers WHERE id = p_offer_id FOR UPDATE;
  IF v_offer IS NULL THEN RAISE EXCEPTION 'Offer not found'; END IF;

  SELECT * INTO v_app FROM public.business_credit_applications WHERE id = v_offer.application_id FOR UPDATE;
  IF v_app IS NULL OR v_app.user_id <> v_uid THEN
    RAISE EXCEPTION 'Forbidden: this offer does not belong to your account';
  END IF;
  IF v_offer.offer_status <> 'offered' THEN
    RAISE EXCEPTION 'Offer is already %', v_offer.offer_status;
  END IF;
  IF v_offer.expires_at <= now() THEN
    UPDATE public.business_credit_offers SET offer_status = 'expired' WHERE id = v_offer.id;
    RAISE EXCEPTION 'This partner offer has expired';
  END IF;

  UPDATE public.business_credit_offers
  SET offer_status = 'accepted',
      accepted_at = now(),
      consent_user_agent = LEFT(COALESCE(p_user_agent, ''), 240)
  WHERE id = v_offer.id;

  -- Generate repayment rows strictly from the partner's offer schedule
  DELETE FROM public.business_credit_repayments WHERE application_id = v_app.id;
  FOR v_inst IN SELECT * FROM jsonb_array_elements(v_offer.installment_schedule_json)
  LOOP
    v_idx := v_idx + 1;
    INSERT INTO public.business_credit_repayments (
      application_id, installment_number, due_date, amount_due_kobo, status
    )
    VALUES (
      v_app.id,
      COALESCE((v_inst ->> 'installment_number')::INT, v_idx),
      COALESCE((v_inst ->> 'due_date')::DATE, (CURRENT_DATE + (v_idx * 30))),
      GREATEST(1, (v_inst ->> 'amount_due_kobo')::BIGINT),
      'upcoming'
    );
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'offer_id', v_offer.id, 'installments_created', v_idx);
END;
$$;

-- Staff records partner disbursement (Maker-Checker: checker MUST differ from offer_recorded_by!)
CREATE OR REPLACE FUNCTION public.record_partner_disbursement(
  p_application_id UUID,
  p_partner_reference TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_app RECORD;
  v_accepted_offer RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Finance MFA clearance required';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_partner_reference, ''))) < 4 THEN
    RAISE EXCEPTION 'Partner disbursement reference is required';
  END IF;

  SELECT * INTO v_app FROM public.business_credit_applications WHERE id = p_application_id FOR UPDATE;
  IF v_app IS NULL THEN RAISE EXCEPTION 'Application not found'; END IF;
  IF v_app.offer_recorded_by IS NOT NULL AND v_app.offer_recorded_by = v_uid THEN
    RAISE EXCEPTION 'Maker-checker violation: a second Finance/Owner reviewer must confirm disbursement';
  END IF;

  SELECT * INTO v_accepted_offer
  FROM public.business_credit_offers
  WHERE application_id = p_application_id AND offer_status = 'accepted'
  ORDER BY accepted_at DESC
  LIMIT 1;

  IF v_accepted_offer IS NULL THEN
    RAISE EXCEPTION 'Applicant must accept the partner offer before disbursement can be recorded';
  END IF;

  UPDATE public.business_credit_applications
  SET status = 'disbursed',
      partner_reference = pg_catalog.btrim(p_partner_reference),
      disbursed_at = now(),
      reviewed_by = v_uid
  WHERE id = p_application_id;

  RETURN jsonb_build_object('ok', true, 'application_id', p_application_id, 'status', 'disbursed');
END;
$$;

-- Staff records verified partner repayment
CREATE OR REPLACE FUNCTION public.record_partner_repayment(
  p_repayment_id UUID,
  p_payment_reference TEXT,
  p_amount_kobo BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_rep RECORD;
  v_unpaid INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Finance MFA clearance required';
  END IF;
  IF pg_catalog.length(pg_catalog.btrim(COALESCE(p_payment_reference, ''))) < 4 THEN
    RAISE EXCEPTION 'Verified bank or partner repayment reference is required';
  END IF;
  IF COALESCE(p_amount_kobo, 0) <= 0 THEN
    RAISE EXCEPTION 'Repayment amount must be positive';
  END IF;

  SELECT * INTO v_rep FROM public.business_credit_repayments WHERE id = p_repayment_id FOR UPDATE;
  IF v_rep IS NULL THEN RAISE EXCEPTION 'Installment not found'; END IF;
  IF v_rep.status = 'paid' THEN RAISE EXCEPTION 'Installment already marked paid'; END IF;

  UPDATE public.business_credit_repayments
  SET amount_paid_kobo = p_amount_kobo,
      payment_reference = pg_catalog.btrim(p_payment_reference),
      status = CASE WHEN p_amount_kobo >= amount_due_kobo THEN 'paid' ELSE status END,
      verified_by = v_uid,
      paid_at = now()
  WHERE id = p_repayment_id;

  SELECT COUNT(*) INTO v_unpaid
  FROM public.business_credit_repayments
  WHERE application_id = v_rep.application_id AND status <> 'paid';

  UPDATE public.business_credit_applications
  SET status = CASE WHEN v_unpaid = 0 THEN 'repaid' ELSE 'repaying' END
  WHERE id = v_rep.application_id;

  RETURN jsonb_build_object(
    'ok', true,
    'repayment_id', p_repayment_id,
    'remaining_installments', v_unpaid
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_credit_applications()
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
      to_jsonb(a) || jsonb_build_object(
        'offers', COALESCE((
          SELECT pg_catalog.jsonb_agg(to_jsonb(o) ORDER BY o.created_at DESC)
          FROM public.business_credit_offers o
          WHERE o.application_id = a.id
        ), '[]'::jsonb),
        'repayments', COALESCE((
          SELECT pg_catalog.jsonb_agg(to_jsonb(r) ORDER BY r.installment_number ASC)
          FROM public.business_credit_repayments r
          WHERE r.application_id = a.id
        ), '[]'::jsonb)
      )
      ORDER BY a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.business_credit_applications a
  WHERE a.user_id = v_uid;

  RETURN v_rows;
END;
$$;

-- =============================================================================
-- 7. EXPLICIT LEAST-PRIVILEGE GRANTS
-- =============================================================================
REVOKE ALL ON FUNCTION public.create_pay_for_me_request(UUID, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_pay_for_me_request(UUID, TEXT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_pay_for_me_request(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_pay_for_me_request(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.submit_pay_for_me_payment(TEXT, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_pay_for_me_payment(TEXT, UUID, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_group_pool_by_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_group_pool_by_code(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_open_group_pools(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_open_group_pools(INT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.join_group_pool_slots(TEXT, UUID, INT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_group_pool_slots(TEXT, UUID, INT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.set_pool_expiry_preference(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_pool_expiry_preference(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_gift_drop_by_code(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_gift_drop_by_code(TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.create_checkout_session_orders_idempotent(TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_checkout_session_orders_idempotent(TEXT, JSONB, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_active_ads(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_ads(TEXT, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.track_ad_event(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.track_ad_event(UUID, TEXT) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_upsert_ad_campaign(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], BIGINT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_ad_campaign(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT[], BIGINT, TEXT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_set_ad_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_ad_status(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_admin_ad_campaigns() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_ad_campaigns() TO authenticated;

REVOKE ALL ON FUNCTION public.submit_credit_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_credit_application(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BIGINT, INT, BOOLEAN) TO authenticated;

REVOKE ALL ON FUNCTION public.record_partner_offer(UUID, TEXT, TEXT, BIGINT, TEXT, NUMERIC, BIGINT, BIGINT, NUMERIC, INT, TEXT, JSONB, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_partner_offer(UUID, TEXT, TEXT, BIGINT, TEXT, NUMERIC, BIGINT, BIGINT, NUMERIC, INT, TEXT, JSONB, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.accept_credit_offer(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_credit_offer(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.record_partner_disbursement(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_partner_disbursement(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.record_partner_repayment(UUID, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_partner_repayment(UUID, TEXT, BIGINT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_credit_applications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_credit_applications() TO authenticated;
