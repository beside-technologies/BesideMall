-- =============================================================================
-- BesideMall Migration 0019: Phase 5 — Promo Codes & Coupons, Referral Program,
-- Verified-Purchase Reviews, Persistent Price-Review & Ads RPCs
-- Idempotent migration (runs cleanly on top of migrations 0001-0018).
-- =============================================================================

-- 1. SPLIT ANON VS AUTHENTICATED READ POLICIES ON ADS & PRODUCT REVIEWS
DROP POLICY IF EXISTS ads_public_active_read ON public.ad_campaigns;
DROP POLICY IF EXISTS ads_anon_read ON public.ad_campaigns;
CREATE POLICY ads_anon_read ON public.ad_campaigns
  FOR SELECT TO anon
  USING (status = 'active' AND starts_at <= now() AND ends_at > now());

DROP POLICY IF EXISTS ads_auth_read ON public.ad_campaigns;
CREATE POLICY ads_auth_read ON public.ad_campaigns
  FOR SELECT TO authenticated
  USING (
    (status = 'active' AND starts_at <= now() AND ends_at > now())
    OR EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = ad_campaigns.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS reviews_public_read ON public.product_reviews;
DROP POLICY IF EXISTS reviews_anon_read ON public.product_reviews;
CREATE POLICY reviews_anon_read ON public.product_reviews
  FOR SELECT TO anon
  USING (moderation_status = 'published');

DROP POLICY IF EXISTS reviews_auth_read ON public.product_reviews;
CREATE POLICY reviews_auth_read ON public.product_reviews
  FOR SELECT TO authenticated
  USING (moderation_status = 'published' OR reviewer_user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

GRANT SELECT ON public.ad_campaigns, public.product_reviews TO anon, authenticated;

-- 2. PROMO CODES & COUPONS (Server-authoritative discounts)
CREATE TABLE IF NOT EXISTS public.promo_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'flat_kobo')),
  discount_value BIGINT NOT NULL CHECK (discount_value > 0),
  max_discount_kobo BIGINT CHECK (max_discount_kobo IS NULL OR max_discount_kobo > 0),
  min_order_kobo BIGINT NOT NULL DEFAULT 0 CHECK (min_order_kobo >= 0),
  max_uses INT CHECK (max_uses IS NULL OR max_uses > 0),
  uses_count INT NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  per_user_limit INT NOT NULL DEFAULT 1 CHECK (per_user_limit >= 1),
  is_active BOOLEAN NOT NULL DEFAULT true,
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.promo_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  promo_code_id UUID NOT NULL REFERENCES public.promo_codes(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  checkout_session_id UUID REFERENCES public.checkout_sessions(id) ON DELETE SET NULL,
  discount_kobo BIGINT NOT NULL CHECK (discount_kobo > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_promo_redemptions_user ON public.promo_redemptions (promo_code_id, user_id);

ALTER TABLE public.checkout_sessions
  ADD COLUMN IF NOT EXISTS promo_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_kobo BIGINT NOT NULL DEFAULT 0 CHECK (discount_kobo >= 0);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS promo_code TEXT,
  ADD COLUMN IF NOT EXISTS discount_kobo BIGINT NOT NULL DEFAULT 0 CHECK (discount_kobo >= 0);

ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS promo_codes_staff_read ON public.promo_codes;
CREATE POLICY promo_codes_staff_read ON public.promo_codes
  FOR SELECT TO authenticated
  USING ((SELECT private.is_staff()));

DROP POLICY IF EXISTS promo_redemptions_scoped_read ON public.promo_redemptions;
CREATE POLICY promo_redemptions_scoped_read ON public.promo_redemptions
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

GRANT SELECT ON public.promo_codes, public.promo_redemptions TO authenticated;

-- 3. BUYER REFERRAL PROGRAM
CREATE TABLE IF NOT EXISTS public.referral_codes (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE,
  reward_kobo BIGINT NOT NULL DEFAULT 100000 CHECK (reward_kobo >= 0),
  total_referrals INT NOT NULL DEFAULT 0 CHECK (total_referrals >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.referral_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  referred_user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  code_used TEXT NOT NULL,
  reward_kobo BIGINT NOT NULL DEFAULT 0 CHECK (reward_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'credited')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (referrer_user_id <> referred_user_id)
);

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_attributions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS referral_codes_own_read ON public.referral_codes;
CREATE POLICY referral_codes_own_read ON public.referral_codes
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS referral_attributions_own_read ON public.referral_attributions;
CREATE POLICY referral_attributions_own_read ON public.referral_attributions
  FOR SELECT TO authenticated
  USING (
    referrer_user_id = (SELECT auth.uid())
    OR referred_user_id = (SELECT auth.uid())
    OR (SELECT private.is_staff())
  );

GRANT SELECT ON public.referral_codes, public.referral_attributions TO authenticated;

-- 4. PROMO CODE RPCs
CREATE OR REPLACE FUNCTION public.validate_promo_code(
  p_code TEXT,
  p_subtotal_kobo BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_code, '')));
  v_promo RECORD;
  v_user_uses INT;
  v_discount BIGINT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in to apply a promo code'; END IF;
  IF v_norm = '' THEN RAISE EXCEPTION 'Enter a promo code'; END IF;
  IF COALESCE(p_subtotal_kobo, 0) <= 0 THEN RAISE EXCEPTION 'Basket subtotal must be positive'; END IF;

  SELECT * INTO v_promo FROM public.promo_codes WHERE code = v_norm;
  IF v_promo IS NULL OR NOT v_promo.is_active THEN
    RAISE EXCEPTION 'Promo code "%" is invalid or inactive', v_norm;
  END IF;
  IF v_promo.starts_at > now() OR (v_promo.ends_at IS NOT NULL AND v_promo.ends_at <= now()) THEN
    RAISE EXCEPTION 'Promo code "%" has expired or is not active yet', v_norm;
  END IF;
  IF v_promo.max_uses IS NOT NULL AND v_promo.uses_count >= v_promo.max_uses THEN
    RAISE EXCEPTION 'Promo code "%" has reached its redemption limit', v_norm;
  END IF;
  IF p_subtotal_kobo < v_promo.min_order_kobo THEN
    RAISE EXCEPTION 'Minimum basket of NGN % required for "%"', (v_promo.min_order_kobo / 100)::TEXT, v_norm;
  END IF;

  SELECT COUNT(*)::INT INTO v_user_uses
  FROM public.promo_redemptions
  WHERE promo_code_id = v_promo.id AND user_id = v_uid;

  IF v_user_uses >= v_promo.per_user_limit THEN
    RAISE EXCEPTION 'You have already used promo code "%"', v_norm;
  END IF;

  IF v_promo.discount_type = 'percent' THEN
    v_discount := pg_catalog.round((p_subtotal_kobo * LEAST(50, v_promo.discount_value)) / 100.0)::BIGINT;
    IF v_promo.max_discount_kobo IS NOT NULL THEN
      v_discount := LEAST(v_discount, v_promo.max_discount_kobo);
    END IF;
  ELSE
    v_discount := v_promo.discount_value;
  END IF;

  -- Never discount entire subtotal to zero
  v_discount := LEAST(v_discount, GREATEST(0, p_subtotal_kobo - 100));

  RETURN jsonb_build_object(
    'ok', true,
    'promo_code_id', v_promo.id,
    'code', v_promo.code,
    'description', v_promo.description,
    'discount_type', v_promo.discount_type,
    'discount_kobo', v_discount
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_promo_code(
  p_code TEXT,
  p_description TEXT DEFAULT '',
  p_discount_type TEXT DEFAULT 'flat_kobo',
  p_discount_value BIGINT DEFAULT 50000,
  p_max_discount_kobo BIGINT DEFAULT NULL,
  p_min_order_kobo BIGINT DEFAULT 0,
  p_max_uses INT DEFAULT NULL,
  p_per_user_limit INT DEFAULT 1,
  p_ends_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_norm TEXT := pg_catalog.upper(pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(p_code, '')), '[^A-Za-z0-9_-]', '', 'g'));
  v_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner or Ops Manager (aal2) required to manage promo codes';
  END IF;
  IF pg_catalog.length(v_norm) < 3 THEN RAISE EXCEPTION 'Promo code must be at least 3 alphanumeric characters'; END IF;
  IF p_discount_type NOT IN ('percent', 'flat_kobo') THEN RAISE EXCEPTION 'Invalid discount_type'; END IF;
  IF p_discount_type = 'percent' AND (p_discount_value < 1 OR p_discount_value > 50) THEN
    RAISE EXCEPTION 'Percent discount must be between 1 and 50';
  END IF;
  IF p_discount_type = 'flat_kobo' AND p_discount_value <= 0 THEN
    RAISE EXCEPTION 'Flat discount must be positive';
  END IF;

  INSERT INTO public.promo_codes (
    code, description, discount_type, discount_value, max_discount_kobo,
    min_order_kobo, max_uses, per_user_limit, is_active, ends_at, created_by
  )
  VALUES (
    v_norm, COALESCE(p_description, ''), p_discount_type, p_discount_value, p_max_discount_kobo,
    GREATEST(0, COALESCE(p_min_order_kobo, 0)), p_max_uses, GREATEST(1, COALESCE(p_per_user_limit, 1)),
    true, p_ends_at, v_uid
  )
  ON CONFLICT (code) DO UPDATE
    SET description = EXCLUDED.description,
        discount_type = EXCLUDED.discount_type,
        discount_value = EXCLUDED.discount_value,
        max_discount_kobo = EXCLUDED.max_discount_kobo,
        min_order_kobo = EXCLUDED.min_order_kobo,
        max_uses = EXCLUDED.max_uses,
        per_user_limit = EXCLUDED.per_user_limit,
        ends_at = EXCLUDED.ends_at,
        is_active = true,
        updated_at = now()
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'admin_upsert_promo_code', 'promo_codes', v_id::TEXT, 'Code ' || v_norm);

  RETURN jsonb_build_object('ok', true, 'id', v_id, 'code', v_norm);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_toggle_promo_code(
  p_promo_id UUID,
  p_is_active BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_uid UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner or Ops Manager clearance required';
  END IF;
  UPDATE public.promo_codes SET is_active = p_is_active, updated_at = now() WHERE id = p_promo_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Promo code not found'; END IF;
  RETURN jsonb_build_object('ok', true, 'id', p_promo_id, 'is_active', p_is_active);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_promo_codes()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_uid UUID; v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller'])) THEN
    RAISE EXCEPTION 'Forbidden: staff clearance required';
  END IF;
  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', pc.id, 'code', pc.code, 'description', pc.description,
      'discount_type', pc.discount_type, 'discount_value', pc.discount_value,
      'max_discount_kobo', pc.max_discount_kobo, 'min_order_kobo', pc.min_order_kobo,
      'max_uses', pc.max_uses, 'uses_count', pc.uses_count,
      'per_user_limit', pc.per_user_limit, 'is_active', pc.is_active,
      'ends_at', pc.ends_at, 'created_at', pc.created_at
    ) ORDER BY pc.created_at DESC
  ), '[]'::jsonb) INTO v_rows FROM public.promo_codes pc;
  RETURN v_rows;
END;
$$;

-- Apply promo discount cleanly to a newly created checkout session (atomic row lock)
CREATE OR REPLACE FUNCTION public.apply_promo_to_checkout_session(
  p_checkout_session_id UUID,
  p_code TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_sess RECORD;
  v_val JSONB;
  v_promo_id UUID;
  v_discount BIGINT;
  v_first_order_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_sess
  FROM public.checkout_sessions
  WHERE id = p_checkout_session_id AND buyer_user_id = v_uid
  FOR UPDATE;

  IF v_sess IS NULL THEN RAISE EXCEPTION 'Checkout session not found'; END IF;
  IF v_sess.status <> 'awaiting_payment' THEN RAISE EXCEPTION 'Promo can only be applied before payment'; END IF;
  IF v_sess.promo_code IS NOT NULL THEN RAISE EXCEPTION 'Promo code already applied to this checkout session'; END IF;

  SELECT public.validate_promo_code(p_code, v_sess.subtotal_kobo) INTO v_val;
  v_promo_id := (v_val ->> 'promo_code_id')::UUID;
  v_discount := (v_val ->> 'discount_kobo')::BIGINT;

  -- Lock promo row & re-check uses_count under lock
  PERFORM 1 FROM public.promo_codes
  WHERE id = v_promo_id AND is_active = true AND (max_uses IS NULL OR uses_count < max_uses)
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Promo code is no longer available'; END IF;

  UPDATE public.promo_codes SET uses_count = uses_count + 1, updated_at = now() WHERE id = v_promo_id;

  INSERT INTO public.promo_redemptions (promo_code_id, user_id, checkout_session_id, discount_kobo)
  VALUES (v_promo_id, v_uid, p_checkout_session_id, v_discount);

  UPDATE public.checkout_sessions
  SET promo_code = v_val ->> 'code',
      discount_kobo = v_discount,
      total_kobo = GREATEST(100, total_kobo - v_discount),
      due_now_kobo = GREATEST(100, due_now_kobo - v_discount),
      updated_at = now()
  WHERE id = p_checkout_session_id;

  -- Apply discount to the largest child order in the session
  SELECT id INTO v_first_order_id
  FROM public.orders
  WHERE checkout_session_id = p_checkout_session_id
  ORDER BY total_kobo DESC
  LIMIT 1;

  IF v_first_order_id IS NOT NULL THEN
    UPDATE public.orders
    SET promo_code = v_val ->> 'code',
        discount_kobo = v_discount,
        total_kobo = GREATEST(100, total_kobo - v_discount),
        updated_at = now()
    WHERE id = v_first_order_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'code', v_val ->> 'code',
    'discount_kobo', v_discount,
    'new_total_kobo', GREATEST(100, v_sess.total_kobo - v_discount),
    'new_due_now_kobo', GREATEST(100, v_sess.due_now_kobo - v_discount)
  );
END;
$$;

-- 5. REFERRAL CODE RPCs
CREATE OR REPLACE FUNCTION public.get_or_create_my_referral_code()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_row RECORD;
  v_code TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_row FROM public.referral_codes WHERE user_id = v_uid;
  IF v_row IS NULL THEN
    v_code := 'BM-REF-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));
    INSERT INTO public.referral_codes (user_id, code)
    VALUES (v_uid, v_code)
    ON CONFLICT (user_id) DO NOTHING;
    SELECT * INTO v_row FROM public.referral_codes WHERE user_id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'code', v_row.code,
    'reward_kobo', v_row.reward_kobo,
    'total_referrals', v_row.total_referrals
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_referral_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_code, '')));
  v_ref RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_ref FROM public.referral_codes WHERE code = v_norm FOR UPDATE;
  IF v_ref IS NULL THEN RAISE EXCEPTION 'Referral code not found'; END IF;
  IF v_ref.user_id = v_uid THEN RAISE EXCEPTION 'You cannot use your own referral code'; END IF;

  IF EXISTS (SELECT 1 FROM public.referral_attributions WHERE referred_user_id = v_uid) THEN
    RAISE EXCEPTION 'A referral code has already been applied to your account';
  END IF;

  INSERT INTO public.referral_attributions (referrer_user_id, referred_user_id, code_used, reward_kobo, status)
  VALUES (v_ref.user_id, v_uid, v_ref.code, v_ref.reward_kobo, 'pending');

  UPDATE public.referral_codes
  SET total_referrals = total_referrals + 1
  WHERE user_id = v_ref.user_id;

  RETURN jsonb_build_object('ok', true, 'code_used', v_ref.code, 'reward_kobo', v_ref.reward_kobo);
END;
$$;

-- 6. VERIFIED-PURCHASE PRODUCT REVIEWS & PERSISTENT PRICE REVIEW / ADS RPCs
CREATE OR REPLACE FUNCTION public.submit_product_review(
  p_product_id UUID,
  p_rating NUMERIC,
  p_title TEXT,
  p_body TEXT,
  p_media_items JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_profile RECORD;
  v_order_id UUID;
  v_verified BOOLEAN := false;
  v_rev_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in to leave a product review'; END IF;
  IF p_rating IS NULL OR p_rating < 1.0 OR p_rating > 5.0 THEN RAISE EXCEPTION 'Rating must be between 1.0 and 5.0'; END IF;
  IF pg_catalog.btrim(COALESCE(p_body, '')) = '' THEN RAISE EXCEPTION 'Review text is required'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.products WHERE id = p_product_id AND is_published = true) THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  SELECT full_name INTO v_profile FROM public.profiles WHERE id = v_uid;

  -- Strictly derive verified-purchase status from real delivered/paid orders
  SELECT o.id INTO v_order_id
  FROM public.orders o
  JOIN public.order_items oi ON oi.order_id = o.id
  WHERE o.buyer_user_id = v_uid
    AND oi.product_id = p_product_id
    AND o.status IN ('delivered', 'completed', 'ready_for_prep', 'vendor_accepted', 'preparing', 'in_transit')
  ORDER BY o.created_at DESC
  LIMIT 1;

  v_verified := (v_order_id IS NOT NULL);

  INSERT INTO public.product_reviews (
    product_id, order_id, reviewer_user_id, reviewer_display_name,
    rating, title, body, media_items, is_verified_purchase, moderation_status
  )
  VALUES (
    p_product_id, v_order_id, v_uid,
    COALESCE(NULLIF(pg_catalog.btrim(v_profile.full_name), ''), 'BesideMall Shopper'),
    p_rating, COALESCE(NULLIF(pg_catalog.btrim(p_title), ''), 'Product review'),
    pg_catalog.btrim(p_body), COALESCE(p_media_items, '[]'::jsonb),
    v_verified, 'published'
  )
  RETURNING id INTO v_rev_id;

  RETURN jsonb_build_object('ok', true, 'review_id', v_rev_id, 'is_verified_purchase', v_verified);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_product_reviews(p_product_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'product_id', r.product_id,
        'reviewer_name', r.reviewer_display_name,
        'rating', r.rating,
        'title', r.title,
        'body', r.body,
        'media', r.media_items,
        'is_verified_purchase', r.is_verified_purchase,
        'created_at', r.created_at
      )
      ORDER BY r.is_verified_purchase DESC, r.created_at DESC
    ),
    '[]'::jsonb
  )
  FROM public.product_reviews r
  WHERE r.product_id = p_product_id AND r.moderation_status = 'published';
$$;

CREATE OR REPLACE FUNCTION public.review_price_change_request(
  p_request_id UUID,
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
  v_req RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner or Vendor Manager clearance required';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN RAISE EXCEPTION 'Decision must be approved or rejected'; END IF;

  SELECT * INTO v_req FROM public.price_change_requests WHERE id = p_request_id FOR UPDATE;
  IF v_req IS NULL OR v_req.status <> 'pending_review' THEN
    RAISE EXCEPTION 'Pending price change request not found';
  END IF;

  UPDATE public.price_change_requests
  SET status = p_decision, reviewed_by = v_uid, review_note = p_note, reviewed_at = now()
  WHERE id = p_request_id;

  IF p_decision = 'approved' THEN
    UPDATE public.products
    SET solo_price_kobo = v_req.requested_solo_price_kobo,
        group_price_kobo = COALESCE(v_req.requested_group_price_kobo, group_price_kobo),
        updated_at = now()
    WHERE id = v_req.product_id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'price_change_' || p_decision, 'price_change_requests', p_request_id::TEXT, p_note);

  RETURN jsonb_build_object('ok', true, 'id', p_request_id, 'status', p_decision);
END;
$$;

-- 7. EXPLICIT LEAST-PRIVILEGE GRANTS
REVOKE ALL ON FUNCTION public.validate_promo_code(TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_upsert_promo_code(TEXT, TEXT, TEXT, BIGINT, BIGINT, BIGINT, INT, INT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_toggle_promo_code(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_admin_promo_codes() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_promo_to_checkout_session(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_or_create_my_referral_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.apply_referral_code(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_product_review(UUID, NUMERIC, TEXT, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_product_reviews(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_price_change_request(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.get_product_reviews(UUID) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.validate_promo_code(TEXT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_upsert_promo_code(TEXT, TEXT, TEXT, BIGINT, BIGINT, BIGINT, INT, INT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_toggle_promo_code(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_promo_codes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_promo_to_checkout_session(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_my_referral_code() TO authenticated;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_product_review(UUID, NUMERIC, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_price_change_request(UUID, TEXT, TEXT) TO authenticated;
