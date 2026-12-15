-- =============================================================================
-- BesideMall Migration 0015: Phase 1 — Real Catalog, Vendor Approval,
-- Product CRUD, Moderation Queue, Full-Text + Trigram Search & Demo-Fill Toggle
-- Idempotent migration (runs cleanly on top of migrations 0001-0014).
-- =============================================================================

-- 1. EXTENSIONS, PLATFORM DEMO-FILL SETTINGS & PRODUCT SEARCH COLUMNS
CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS show_demo_fill BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS demo_fill_threshold INT NOT NULL DEFAULT 12
    CHECK (demo_fill_threshold >= 0 AND demo_fill_threshold <= 50),
  ADD COLUMN IF NOT EXISTS auto_approve_vendor_min_score NUMERIC(3,2) NOT NULL DEFAULT 4.70
    CHECK (auto_approve_vendor_min_score >= 1.00 AND auto_approve_vendor_min_score <= 5.00);

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS unit_label TEXT NOT NULL DEFAULT '1 kg pack',
  ADD COLUMN IF NOT EXISTS search_tsv TSVECTOR;

CREATE OR REPLACE FUNCTION private.refresh_product_search_tsv()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.search_tsv :=
    pg_catalog.setweight(pg_catalog.to_tsvector('english', COALESCE(NEW.title, '')), 'A')
    || pg_catalog.setweight(pg_catalog.to_tsvector('english', COALESCE(NEW.unit_label, '')), 'B')
    || pg_catalog.setweight(pg_catalog.to_tsvector('english', COALESCE(NEW.description, '')), 'C');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_refresh_search_tsv ON public.products;
CREATE TRIGGER trg_products_refresh_search_tsv
  BEFORE INSERT OR UPDATE OF title, unit_label, description ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION private.refresh_product_search_tsv();

UPDATE public.products
SET search_tsv =
  pg_catalog.setweight(pg_catalog.to_tsvector('english', COALESCE(title, '')), 'A')
  || pg_catalog.setweight(pg_catalog.to_tsvector('english', COALESCE(unit_label, '')), 'B')
  || pg_catalog.setweight(pg_catalog.to_tsvector('english', COALESCE(description, '')), 'C')
WHERE search_tsv IS NULL;

CREATE INDEX IF NOT EXISTS idx_products_search_tsv
  ON public.products USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_products_published_active
  ON public.products (published_at DESC NULLS LAST, created_at DESC)
  WHERE is_published = true AND moderation_status = 'active';

-- Create trigram index safely regardless of whether pg_trgm lives in extensions or public
DO $$
DECLARE
  v_trgm_schema TEXT;
BEGIN
  SELECT n.nspname INTO v_trgm_schema
  FROM pg_catalog.pg_extension e
  JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';

  IF v_trgm_schema IS NOT NULL THEN
    EXECUTE pg_catalog.format(
      'CREATE INDEX IF NOT EXISTS idx_products_title_trgm ON public.products USING GIN (title %I.gin_trgm_ops)',
      v_trgm_schema
    );
  END IF;
END $$;

-- 1B. SPLIT ANON VS AUTHENTICATED READ POLICIES ON PUBLIC CATALOG TABLES
-- Prevents anon queries from touching authenticated-only columns (vendors.owner_user_id)
-- or private.is_staff()/has_any_staff_role() helpers at Postgres plan time.
DROP POLICY IF EXISTS vendors_public_read ON public.vendors;
DROP POLICY IF EXISTS vendors_anon_read ON public.vendors;
CREATE POLICY vendors_anon_read ON public.vendors
  FOR SELECT TO anon
  USING (status = 'active');

DROP POLICY IF EXISTS vendors_auth_read ON public.vendors;
CREATE POLICY vendors_auth_read ON public.vendors
  FOR SELECT TO authenticated
  USING (
    status = 'active'
    OR owner_user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY[
      'owner', 'ops_manager', 'vendor_manager', 'catalog_admin',
      'finance_controller', 'finance_admin', 'logistics_lead', 'support_agent'
    ]))
  );

DROP POLICY IF EXISTS categories_read ON public.categories;
DROP POLICY IF EXISTS categories_anon_read ON public.categories;
CREATE POLICY categories_anon_read ON public.categories
  FOR SELECT TO anon USING (is_active = true);
DROP POLICY IF EXISTS categories_auth_read ON public.categories;
CREATE POLICY categories_auth_read ON public.categories
  FOR SELECT TO authenticated USING (is_active = true OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS zones_read ON public.delivery_zones;
DROP POLICY IF EXISTS zones_anon_read ON public.delivery_zones;
CREATE POLICY zones_anon_read ON public.delivery_zones
  FOR SELECT TO anon USING (is_active = true);
DROP POLICY IF EXISTS zones_auth_read ON public.delivery_zones;
CREATE POLICY zones_auth_read ON public.delivery_zones
  FOR SELECT TO authenticated USING (is_active = true OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS products_public_read ON public.products;
DROP POLICY IF EXISTS products_anon_read ON public.products;
CREATE POLICY products_anon_read ON public.products
  FOR SELECT TO anon
  USING (is_published = true AND moderation_status = 'active');
DROP POLICY IF EXISTS products_auth_read ON public.products;
CREATE POLICY products_auth_read ON public.products
  FOR SELECT TO authenticated
  USING (
    (is_published = true AND moderation_status = 'active')
    OR EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = products.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS variants_public_read ON public.product_variants;
DROP POLICY IF EXISTS variants_anon_read ON public.product_variants;
CREATE POLICY variants_anon_read ON public.product_variants
  FOR SELECT TO anon USING (is_active = true);
DROP POLICY IF EXISTS variants_auth_read ON public.product_variants;
CREATE POLICY variants_auth_read ON public.product_variants
  FOR SELECT TO authenticated
  USING (
    is_active = true
    OR EXISTS (
      SELECT 1 FROM public.products p
      JOIN public.vendors v ON v.id = p.vendor_id
      WHERE p.id = product_variants.product_id AND v.owner_user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS pools_public_read ON public.group_buy_pools;
DROP POLICY IF EXISTS pools_anon_read ON public.group_buy_pools;
CREATE POLICY pools_anon_read ON public.group_buy_pools
  FOR SELECT TO anon USING (is_public = true AND status = 'open');
DROP POLICY IF EXISTS pools_auth_read ON public.group_buy_pools;
CREATE POLICY pools_auth_read ON public.group_buy_pools
  FOR SELECT TO authenticated
  USING ((is_public = true AND status = 'open') OR creator_user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

-- Allow vendor_manager (with AAL2) to update profile account_type via approve_onboarding_application
CREATE OR REPLACE FUNCTION private.protect_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT private.is_privileged_db_role())
     OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager', 'finance_controller', 'finance_admin'])) THEN
    RETURN NEW;
  END IF;

  IF NEW.account_type IS DISTINCT FROM OLD.account_type THEN
    RAISE EXCEPTION 'Forbidden: account_type can only be modified by authorized staff';
  END IF;

  IF NEW.b2b_commission_pct IS DISTINCT FROM OLD.b2b_commission_pct THEN
    RAISE EXCEPTION 'Forbidden: b2b_commission_pct can only be modified by authorized staff';
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Forbidden: email must be changed through Supabase Auth';
  END IF;

  RETURN NEW;
END;
$$;

-- 2. SAFE CATALOG READ MODEL VIEW (security_invoker = true, zero sensitive vendor columns)
DROP FUNCTION IF EXISTS public.search_catalog_products(TEXT, TEXT, TEXT, TEXT, TEXT, INT);
DROP VIEW IF EXISTS public.catalog_products_v;
CREATE VIEW public.catalog_products_v
WITH (security_invoker = true)
AS
SELECT
  p.id,
  p.slug,
  p.title,
  p.description,
  p.unit_label,
  p.solo_price_kobo,
  p.group_price_kobo,
  p.group_target_slots,
  p.pool_duration_hours,
  p.allow_lock_pay,
  p.allow_gift_drop,
  p.is_perishable,
  p.allowed_zone_codes,
  p.weight_grams,
  p.image_urls,
  p.published_at,
  p.created_at,
  p.search_tsv,
  c.id AS category_id,
  c.slug AS category_slug,
  c.name AS category_name,
  v.id AS vendor_id,
  v.slug AS vendor_slug,
  v.business_name AS vendor_business_name,
  v.pickup_city AS vendor_pickup_city,
  v.pickup_state AS vendor_pickup_state,
  v.supplier_type AS vendor_supplier_type,
  v.overall_score AS vendor_overall_score,
  v.neatness_avg AS vendor_neatness_avg,
  v.timeliness_avg AS vendor_timeliness_avg,
  v.packaging_avg AS vendor_packaging_avg,
  v.quality_avg AS vendor_quality_avg,
  v.is_gift_certified AS vendor_is_gift_certified,
  COALESCE(vs.variants_json, '[]'::jsonb) AS variants,
  COALESCE(vs.total_available_stock, 0)::INT AS total_available_stock,
  (COALESCE(vs.total_available_stock, 0) <= 0) AS is_sold_out,
  COALESCE(vs.min_weight_grams, p.weight_grams)::BIGINT AS min_weight_grams,
  COALESCE(vs.min_price_kobo, p.solo_price_kobo)::BIGINT AS min_price_kobo
FROM public.products p
JOIN public.vendors_public v ON v.id = p.vendor_id
JOIN public.categories c ON c.id = p.category_id
LEFT JOIN LATERAL (
  SELECT
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', pv.id,
        'sku', pv.sku,
        'label', pv.label,
        'price_delta_kobo', pv.price_delta_kobo,
        'weight_grams', pv.weight_grams,
        'stock_qty', GREATEST(0, pv.stock_qty - pv.reserved_qty),
        'is_variable_weight', pv.is_variable_weight,
        'min_order_grams', pv.min_order_grams,
        'step_grams', pv.step_grams
      )
      ORDER BY pv.price_delta_kobo ASC, pv.weight_grams ASC
    ) AS variants_json,
    SUM(GREATEST(0, pv.stock_qty - pv.reserved_qty)) AS total_available_stock,
    MIN(pv.weight_grams) AS min_weight_grams,
    MIN(p.solo_price_kobo + pv.price_delta_kobo) AS min_price_kobo
  FROM public.product_variants pv
  WHERE pv.product_id = p.id AND pv.is_active = true
) vs ON true
WHERE p.is_published = true
  AND p.moderation_status = 'active'
  AND v.status = 'active'
  AND c.is_active = true;

REVOKE ALL ON public.catalog_products_v FROM PUBLIC;
GRANT SELECT ON public.catalog_products_v TO anon, authenticated;
GRANT SELECT ON public.categories, public.products, public.product_variants, public.delivery_zones, public.platform_settings TO anon, authenticated;

-- 3. PUBLIC CATALOG SEARCH & LIVE CATEGORY COUNTS RPCs
CREATE OR REPLACE FUNCTION public.search_catalog_products(
  p_query TEXT DEFAULT NULL,
  p_category_slug TEXT DEFAULT NULL,
  p_vendor_slug TEXT DEFAULT NULL,
  p_mode TEXT DEFAULT 'all',
  p_sort TEXT DEFAULT 'newest',
  p_limit INT DEFAULT 48
)
RETURNS SETOF public.catalog_products_v
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_q TEXT := pg_catalog.btrim(COALESCE(p_query, ''));
  v_cat TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_category_slug, '')), '');
  v_vendor TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_vendor_slug, '')), '');
  v_mode TEXT := COALESCE(NULLIF(pg_catalog.btrim(p_mode), ''), 'all');
  v_sort TEXT := COALESCE(NULLIF(pg_catalog.btrim(p_sort), ''), 'newest');
  v_lim INT := LEAST(100, GREATEST(1, COALESCE(p_limit, 48)));
BEGIN
  IF v_cat = 'all' THEN v_cat := NULL; END IF;

  RETURN QUERY
  SELECT cv.*
  FROM public.catalog_products_v cv
  WHERE (v_cat IS NULL OR cv.category_slug = v_cat)
    AND (v_vendor IS NULL OR cv.vendor_slug = pg_catalog.lower(v_vendor))
    AND (
      v_mode = 'all'
      OR (v_mode = 'group' AND cv.group_price_kobo IS NOT NULL)
      OR (v_mode = 'lock' AND cv.allow_lock_pay = true)
      OR (v_mode = 'gift' AND cv.allow_gift_drop = true)
    )
    AND (
      v_q = ''
      OR cv.search_tsv @@ pg_catalog.websearch_to_tsquery('english', v_q)
      OR cv.title ILIKE '%' || v_q || '%'
      OR cv.description ILIKE '%' || v_q || '%'
      OR cv.vendor_business_name ILIKE '%' || v_q || '%'
      OR cv.category_name ILIKE '%' || v_q || '%'
    )
  ORDER BY
    CASE WHEN v_q <> '' THEN pg_catalog.ts_rank_cd(cv.search_tsv, pg_catalog.websearch_to_tsquery('english', v_q)) ELSE 0 END DESC,
    CASE WHEN v_sort = 'price_asc' THEN cv.min_price_kobo END ASC NULLS LAST,
    CASE WHEN v_sort = 'price_desc' THEN cv.min_price_kobo END DESC NULLS LAST,
    CASE WHEN v_sort = 'rating' THEN cv.vendor_overall_score END DESC NULLS LAST,
    cv.published_at DESC NULLS LAST,
    cv.created_at DESC
  LIMIT v_lim;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_catalog_categories_with_counts()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'slug', c.slug,
        'name', c.name,
        'is_perishable_default', c.is_perishable_default,
        'sort_order', c.sort_order,
        'live_product_count', COALESCE(cnt.product_count, 0)
      )
      ORDER BY c.sort_order ASC, c.name ASC
    ),
    '[]'::jsonb
  )
  FROM public.categories c
  LEFT JOIN (
    SELECT category_id, COUNT(*)::INT AS product_count
    FROM public.catalog_products_v
    GROUP BY category_id
  ) cnt ON cnt.category_id = c.id
  WHERE c.is_active = true;
$$;

-- 4. ADMIN VENDOR APPROVAL RPC (Creates real active public.vendors row!)
CREATE OR REPLACE FUNCTION public.approve_onboarding_application(
  p_application_id UUID,
  p_approved_commission_pct NUMERIC DEFAULT NULL,
  p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_app RECORD;
  v_plat RECORD;
  v_commission NUMERIC(5,2);
  v_vendor_id UUID;
  v_slug TEXT;
  v_zone_code TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner, Ops Manager, or Vendor Manager clearance required';
  END IF;

  SELECT * INTO v_app
  FROM public.onboarding_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF v_app IS NULL THEN
    RAISE EXCEPTION 'Onboarding application not found';
  END IF;

  IF v_app.status NOT IN ('pending_review', 'needs_info') THEN
    RAISE EXCEPTION 'Application status % cannot be approved', v_app.status;
  END IF;

  IF v_app.user_id IS NULL THEN
    RAISE EXCEPTION 'Application has no linked authenticated user_id; cannot activate account';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  v_commission := COALESCE(
    p_approved_commission_pct,
    CASE
      WHEN v_app.role_type = 'farmer' THEN COALESCE(v_plat.default_farmer_commission_pct, 6.00)
      WHEN v_app.role_type = 'restaurant' THEN COALESCE(v_plat.default_restaurant_commission_pct, 3.00)
      ELSE COALESCE(v_plat.default_trader_commission_pct, 8.00)
    END
  );

  IF v_commission < 0 OR v_commission > 50 THEN
    RAISE EXCEPTION 'Commission percent must be between 0 and 50';
  END IF;

  -- Update applicant profile role & business metadata
  UPDATE public.profiles
  SET account_type = v_app.role_type,
      business_name = v_app.business_or_farm_name,
      b2b_commission_pct = CASE WHEN v_app.role_type = 'restaurant' THEN v_commission ELSE b2b_commission_pct END,
      updated_at = now()
  WHERE id = v_app.user_id;

  -- For Trader / Farmer sellers, create or reactivate their real public.vendors row
  IF v_app.role_type IN ('trader', 'farmer') THEN
    SELECT code INTO v_zone_code
    FROM public.delivery_zones
    WHERE is_active = true AND is_hub_pickup = false AND v_app.state = ANY(states)
    LIMIT 1;

    v_slug := pg_catalog.lower(pg_catalog.regexp_replace(COALESCE(NULLIF(v_app.proposed_slug, ''), v_app.business_or_farm_name), '[^a-zA-Z0-9]+', '-', 'g'));
    v_slug := pg_catalog.btrim(v_slug, '-');
    IF v_slug = '' THEN
      v_slug := 'vendor-' || SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6);
    END IF;

    IF EXISTS (SELECT 1 FROM public.vendors WHERE slug = v_slug AND owner_user_id IS DISTINCT FROM v_app.user_id) THEN
      v_slug := v_slug || '-' || SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 4);
    END IF;

    INSERT INTO public.vendors (
      owner_user_id,
      business_name,
      slug,
      contact_phone,
      pickup_state,
      pickup_city,
      pickup_address,
      hub_zone_code,
      settlement_bank_name,
      settlement_account_number,
      settlement_account_name,
      status,
      supplier_type,
      harvest_schedule,
      fulfillment_mode,
      commission_pct
    )
    VALUES (
      v_app.user_id,
      v_app.business_or_farm_name,
      v_slug,
      v_app.phone,
      v_app.state,
      v_app.lga_or_market,
      v_app.lga_or_market || ', ' || v_app.state,
      v_zone_code,
      NULLIF(pg_catalog.btrim(COALESCE(v_app.payout_bank_name, '')), ''),
      NULLIF(pg_catalog.btrim(COALESCE(v_app.payout_account_number, '')), ''),
      v_app.business_or_farm_name,
      'active',
      v_app.role_type,
      CASE WHEN v_app.role_type = 'farmer' THEN v_app.cycle_or_volume ELSE NULL END,
      CASE WHEN v_app.fulfillment_mode IN ('auto_dispatch', 'hub_dropoff', 'farm_gate_pickup')
           THEN v_app.fulfillment_mode ELSE 'auto_dispatch' END,
      v_commission
    )
    ON CONFLICT (owner_user_id) DO UPDATE
      SET business_name = EXCLUDED.business_name,
          contact_phone = EXCLUDED.contact_phone,
          pickup_state = EXCLUDED.pickup_state,
          pickup_city = EXCLUDED.pickup_city,
          hub_zone_code = COALESCE(EXCLUDED.hub_zone_code, public.vendors.hub_zone_code),
          settlement_bank_name = COALESCE(EXCLUDED.settlement_bank_name, public.vendors.settlement_bank_name),
          settlement_account_number = COALESCE(EXCLUDED.settlement_account_number, public.vendors.settlement_account_number),
          status = 'active',
          supplier_type = EXCLUDED.supplier_type,
          fulfillment_mode = EXCLUDED.fulfillment_mode,
          commission_pct = EXCLUDED.commission_pct,
          updated_at = now()
    RETURNING id, slug INTO v_vendor_id, v_slug;
  END IF;

  UPDATE public.onboarding_applications
  SET status = 'approved',
      approved_commission_pct = v_commission,
      review_note = p_review_note,
      reviewed_by = v_uid,
      reviewed_at = now()
  WHERE id = p_application_id;

  INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
  VALUES (
    v_app.user_id,
    'direct',
    'in_app',
    'BesideMall Onboarding Approved',
    CASE
      WHEN v_app.role_type IN ('trader', 'farmer')
        THEN 'Your seller storefront (' || v_app.business_or_farm_name || ') is now active at /store/' || v_slug || '. Open the Vendor Portal to list your first products.'
      ELSE 'Your Restaurant B2B buyer account (' || v_app.business_or_farm_name || ') is now verified.'
    END,
    CASE WHEN v_app.role_type IN ('trader', 'farmer') THEN '/vendor' ELSE '/catalog' END,
    'high'
  );

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, after_state, reason)
  VALUES (
    v_uid,
    'approve_onboarding_application',
    'onboarding_applications',
    p_application_id::TEXT,
    jsonb_build_object('role_type', v_app.role_type, 'vendor_id', v_vendor_id, 'vendor_slug', v_slug, 'commission_pct', v_commission),
    COALESCE(p_review_note, 'Approved via Admin Queue')
  );

  RETURN jsonb_build_object(
    'ok', true,
    'application_id', p_application_id,
    'role_type', v_app.role_type,
    'vendor_id', v_vendor_id,
    'vendor_slug', v_slug,
    'approved_commission_pct', v_commission
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.review_onboarding_decision(
  p_application_id UUID,
  p_decision TEXT,
  p_review_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_app RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner, Ops Manager, or Vendor Manager clearance required';
  END IF;

  IF p_decision NOT IN ('needs_info', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be needs_info or rejected (use approve_onboarding_application to approve)';
  END IF;

  SELECT * INTO v_app FROM public.onboarding_applications WHERE id = p_application_id FOR UPDATE;
  IF v_app IS NULL THEN
    RAISE EXCEPTION 'Onboarding application not found';
  END IF;

  UPDATE public.onboarding_applications
  SET status = p_decision,
      review_note = p_review_note,
      reviewed_by = v_uid,
      reviewed_at = now()
  WHERE id = p_application_id;

  IF v_app.user_id IS NOT NULL THEN
    INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, priority)
    VALUES (
      v_app.user_id,
      'direct',
      'in_app',
      'Onboarding Status Update',
      COALESCE(p_review_note, 'Your BesideMall onboarding status changed to ' || p_decision),
      'normal'
    );
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'onboarding_' || p_decision, 'onboarding_applications', p_application_id::TEXT, p_review_note);

  RETURN jsonb_build_object('ok', true, 'application_id', p_application_id, 'status', p_decision);
END;
$$;

-- 5. VENDOR PRODUCT CRUD, STOCK & PUBLISH RPCs (vendor_id strictly derived from auth.uid())
CREATE OR REPLACE FUNCTION public.upsert_vendor_product(
  p_product_id UUID DEFAULT NULL,
  p_category_slug TEXT DEFAULT 'grains-swallows',
  p_title TEXT DEFAULT '',
  p_description TEXT DEFAULT '',
  p_unit_label TEXT DEFAULT '1 kg pack',
  p_solo_price_kobo BIGINT DEFAULT 0,
  p_group_price_kobo BIGINT DEFAULT NULL,
  p_group_target_slots INT DEFAULT 3,
  p_weight_grams INT DEFAULT 1000,
  p_is_perishable BOOLEAN DEFAULT false,
  p_allow_lock_pay BOOLEAN DEFAULT true,
  p_allow_gift_drop BOOLEAN DEFAULT true,
  p_image_urls JSONB DEFAULT '[]'::jsonb,
  p_variants JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_vendor RECORD;
  v_cat RECORD;
  v_plat RECORD;
  v_existing RECORD;
  v_product_id UUID;
  v_slug TEXT;
  v_auto_approve BOOLEAN := false;
  v_mod_status TEXT;
  v_published BOOLEAN;
  v_var JSONB;
  v_var_id UUID;
  v_var_label TEXT;
  v_var_sku TEXT;
  v_var_delta BIGINT;
  v_var_weight BIGINT;
  v_var_stock INT;
  v_var_count INT := 0;
  v_kept_ids UUID[] := ARRAY[]::UUID[];
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_vendor
  FROM public.vendors
  WHERE owner_user_id = v_uid AND status IN ('active', 'warning');

  IF v_vendor IS NULL THEN
    RAISE EXCEPTION 'Only active verified vendors can create or edit products';
  END IF;

  IF pg_catalog.btrim(COALESCE(p_title, '')) = '' THEN
    RAISE EXCEPTION 'Product title is required';
  END IF;

  IF COALESCE(p_solo_price_kobo, 0) <= 0 THEN
    RAISE EXCEPTION 'Solo price must be greater than zero';
  END IF;

  IF p_group_price_kobo IS NOT NULL AND (p_group_price_kobo <= 0 OR p_group_price_kobo >= p_solo_price_kobo) THEN
    RAISE EXCEPTION 'Group price must be positive and strictly lower than solo price';
  END IF;

  IF COALESCE(p_weight_grams, 0) <= 0 THEN
    RAISE EXCEPTION 'Weight in grams must be positive';
  END IF;

  SELECT * INTO v_cat FROM public.categories WHERE slug = p_category_slug AND is_active = true;
  IF v_cat IS NULL THEN
    RAISE EXCEPTION 'Invalid or inactive category: %', p_category_slug;
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  -- Auto-approve trusted high-scoring vendors (guide.md line 163)
  v_auto_approve := (
    v_vendor.status = 'active'
    AND v_vendor.rating_count >= 5
    AND v_vendor.overall_score >= COALESCE(v_plat.auto_approve_vendor_min_score, 4.70)
  );

  IF p_product_id IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.products
    WHERE id = p_product_id AND vendor_id = v_vendor.id
    FOR UPDATE;

    IF v_existing IS NULL THEN
      RAISE EXCEPTION 'Product not found or not owned by your vendor store';
    END IF;

    v_mod_status := CASE WHEN v_auto_approve THEN 'active' ELSE 'pending_approval' END;
    v_published := v_auto_approve;
    v_slug := v_existing.slug;

    UPDATE public.products
    SET category_id = v_cat.id,
        title = pg_catalog.btrim(p_title),
        description = pg_catalog.btrim(COALESCE(p_description, '')),
        unit_label = COALESCE(NULLIF(pg_catalog.btrim(p_unit_label), ''), '1 kg pack'),
        solo_price_kobo = p_solo_price_kobo,
        group_price_kobo = p_group_price_kobo,
        group_target_slots = LEAST(20, GREATEST(2, COALESCE(p_group_target_slots, 3))),
        allow_lock_pay = COALESCE(p_allow_lock_pay, true),
        allow_gift_drop = COALESCE(p_allow_gift_drop, true),
        is_perishable = COALESCE(p_is_perishable, false),
        allowed_zone_codes = CASE WHEN COALESCE(p_is_perishable, false) THEN ARRAY['HUB_PICKUP', 'ZONE_1_METRO'] ELSE NULL END,
        weight_grams = p_weight_grams,
        image_urls = COALESCE(p_image_urls, '[]'::jsonb),
        moderation_status = v_mod_status,
        is_published = v_published,
        published_at = CASE WHEN v_published THEN COALESCE(published_at, now()) ELSE published_at END,
        updated_at = now()
    WHERE id = p_product_id
    RETURNING id INTO v_product_id;
  ELSE
    v_slug := pg_catalog.lower(pg_catalog.regexp_replace(pg_catalog.btrim(p_title), '[^a-zA-Z0-9]+', '-', 'g'));
    v_slug := pg_catalog.btrim(v_slug, '-');
    IF v_slug = '' THEN v_slug := 'product'; END IF;
    v_slug := v_slug || '-' || SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6);

    v_mod_status := CASE WHEN v_auto_approve THEN 'active' ELSE 'pending_approval' END;
    v_published := v_auto_approve;

    INSERT INTO public.products (
      vendor_id, category_id, slug, title, description, unit_label,
      solo_price_kobo, group_price_kobo, group_target_slots,
      allow_lock_pay, allow_gift_drop, is_perishable, allowed_zone_codes,
      weight_grams, image_urls, moderation_status, is_published, published_at
    )
    VALUES (
      v_vendor.id, v_cat.id, v_slug, pg_catalog.btrim(p_title),
      pg_catalog.btrim(COALESCE(p_description, '')),
      COALESCE(NULLIF(pg_catalog.btrim(p_unit_label), ''), '1 kg pack'),
      p_solo_price_kobo, p_group_price_kobo,
      LEAST(20, GREATEST(2, COALESCE(p_group_target_slots, 3))),
      COALESCE(p_allow_lock_pay, true), COALESCE(p_allow_gift_drop, true),
      COALESCE(p_is_perishable, false),
      CASE WHEN COALESCE(p_is_perishable, false) THEN ARRAY['HUB_PICKUP', 'ZONE_1_METRO'] ELSE NULL END,
      p_weight_grams, COALESCE(p_image_urls, '[]'::jsonb),
      v_mod_status, v_published,
      CASE WHEN v_published THEN now() ELSE NULL END
    )
    RETURNING id INTO v_product_id;
  END IF;

  -- Upsert variants array (or create a clean default variant if none supplied)
  IF p_variants IS NOT NULL AND pg_catalog.jsonb_typeof(p_variants) = 'array' AND pg_catalog.jsonb_array_length(p_variants) > 0 THEN
    FOR v_var IN SELECT * FROM pg_catalog.jsonb_array_elements(p_variants)
    LOOP
      v_var_label := COALESCE(NULLIF(pg_catalog.btrim(v_var ->> 'label'), ''), COALESCE(NULLIF(pg_catalog.btrim(p_unit_label), ''), 'Standard Pack'));
      v_var_delta := COALESCE((v_var ->> 'price_delta_kobo')::BIGINT, 0);
      v_var_weight := COALESCE((v_var ->> 'weight_grams')::BIGINT, p_weight_grams);
      v_var_stock := COALESCE((v_var ->> 'stock_qty')::INT, 0);

      IF v_var_delta < 0 THEN RAISE EXCEPTION 'Variant price_delta_kobo cannot be negative'; END IF;
      IF v_var_weight <= 0 THEN RAISE EXCEPTION 'Variant weight_grams must be positive'; END IF;
      IF v_var_stock < 0 THEN RAISE EXCEPTION 'Variant stock_qty cannot be negative'; END IF;

      v_var_id := NULLIF(pg_catalog.btrim(COALESCE(v_var ->> 'id', '')), '')::UUID;

      IF v_var_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.product_variants WHERE id = v_var_id AND product_id = v_product_id) THEN
        UPDATE public.product_variants
        SET label = v_var_label,
            price_delta_kobo = v_var_delta,
            weight_grams = v_var_weight,
            stock_qty = v_var_stock,
            is_active = true
        WHERE id = v_var_id;
        v_kept_ids := v_kept_ids || v_var_id;
      ELSE
        v_var_sku := COALESCE(
          NULLIF(pg_catalog.btrim(v_var ->> 'sku'), ''),
          'BM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8))
        );
        INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
        VALUES (v_product_id, v_var_sku, v_var_label, v_var_delta, v_var_weight, v_var_stock, true)
        RETURNING id INTO v_var_id;
        v_kept_ids := v_kept_ids || v_var_id;
      END IF;
      v_var_count := v_var_count + 1;
    END LOOP;

    -- Deactivate removed variants safely (never breaks existing order_items FKs)
    UPDATE public.product_variants
    SET is_active = false
    WHERE product_id = v_product_id
      AND NOT (id = ANY(v_kept_ids));
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.product_variants WHERE product_id = v_product_id AND is_active = true) THEN
      v_var_sku := 'BM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8));
      INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
      VALUES (v_product_id, v_var_sku, COALESCE(NULLIF(pg_catalog.btrim(p_unit_label), ''), 'Standard Pack'), 0, p_weight_grams, 10, true);
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'vendor_upsert_product', 'products', v_product_id::TEXT, 'Status: ' || v_mod_status);

  RETURN jsonb_build_object(
    'ok', true,
    'product_id', v_product_id,
    'slug', v_slug,
    'moderation_status', v_mod_status,
    'is_published', v_published,
    'auto_approved', v_auto_approve
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_vendor_variant_stock(
  p_variant_id UUID,
  p_stock_qty INT,
  p_is_active BOOLEAN DEFAULT true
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

  IF p_stock_qty IS NULL OR p_stock_qty < 0 THEN
    RAISE EXCEPTION 'stock_qty must be zero or positive';
  END IF;

  SELECT pv.id, pv.product_id, v.owner_user_id
  INTO v_row
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  JOIN public.vendors v ON v.id = p.vendor_id
  WHERE pv.id = p_variant_id
  FOR UPDATE OF pv;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Variant not found';
  END IF;

  IF v_row.owner_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'catalog_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: you do not own this product variant';
  END IF;

  UPDATE public.product_variants
  SET stock_qty = p_stock_qty,
      is_active = COALESCE(p_is_active, true)
  WHERE id = p_variant_id;

  UPDATE public.products
  SET updated_at = now()
  WHERE id = v_row.product_id;

  RETURN jsonb_build_object('ok', true, 'variant_id', p_variant_id, 'stock_qty', p_stock_qty);
END;
$$;

CREATE OR REPLACE FUNCTION public.toggle_vendor_product_published(
  p_product_id UUID,
  p_is_published BOOLEAN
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

  SELECT p.id, p.moderation_status, v.owner_user_id, v.status AS vendor_status
  INTO v_row
  FROM public.products p
  JOIN public.vendors v ON v.id = p.vendor_id
  WHERE p.id = p_product_id
  FOR UPDATE OF p;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  IF v_row.owner_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'catalog_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: not product owner';
  END IF;

  IF p_is_published AND (v_row.moderation_status <> 'active' OR v_row.vendor_status <> 'active') THEN
    RAISE EXCEPTION 'Product must pass admin moderation and have an active vendor before publishing';
  END IF;

  UPDATE public.products
  SET is_published = p_is_published,
      published_at = CASE WHEN p_is_published THEN COALESCE(published_at, now()) ELSE published_at END,
      updated_at = now()
  WHERE id = p_product_id;

  RETURN jsonb_build_object('ok', true, 'product_id', p_product_id, 'is_published', p_is_published);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_vendor_dashboard_catalog()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_vendor RECORD;
  v_products JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT
    v.id, v.business_name, v.slug, v.pickup_state, v.pickup_city,
    v.status, v.supplier_type, v.fulfillment_mode, v.commission_pct,
    v.overall_score, v.neatness_avg, v.timeliness_avg, v.packaging_avg,
    v.quality_avg, v.rating_count, v.is_gift_certified
  INTO v_vendor
  FROM public.vendors v
  WHERE v.owner_user_id = v_uid;

  IF v_vendor IS NULL THEN
    RETURN jsonb_build_object('vendor', NULL, 'products', '[]'::jsonb);
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'slug', p.slug,
        'title', p.title,
        'description', p.description,
        'unit_label', p.unit_label,
        'category_slug', c.slug,
        'category_name', c.name,
        'solo_price_kobo', p.solo_price_kobo,
        'group_price_kobo', p.group_price_kobo,
        'group_target_slots', p.group_target_slots,
        'weight_grams', p.weight_grams,
        'is_perishable', p.is_perishable,
        'allow_lock_pay', p.allow_lock_pay,
        'allow_gift_drop', p.allow_gift_drop,
        'image_urls', p.image_urls,
        'moderation_status', p.moderation_status,
        'is_published', p.is_published,
        'published_at', p.published_at,
        'created_at', p.created_at,
        'variants', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            jsonb_build_object(
              'id', pv.id,
              'sku', pv.sku,
              'label', pv.label,
              'price_delta_kobo', pv.price_delta_kobo,
              'weight_grams', pv.weight_grams,
              'stock_qty', pv.stock_qty,
              'reserved_qty', pv.reserved_qty,
              'is_active', pv.is_active
            )
            ORDER BY pv.price_delta_kobo ASC, pv.weight_grams ASC
          )
          FROM public.product_variants pv
          WHERE pv.product_id = p.id AND pv.is_active = true
        ), '[]'::jsonb)
      )
      ORDER BY p.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_products
  FROM public.products p
  JOIN public.categories c ON c.id = p.category_id
  WHERE p.vendor_id = v_vendor.id;

  RETURN jsonb_build_object(
    'vendor', to_jsonb(v_vendor),
    'products', v_products
  );
END;
$$;

-- 6. ADMIN MODERATION, VENDOR STATUS & LIVE QUEUE RPCs
CREATE OR REPLACE FUNCTION public.moderate_product(
  p_product_id UUID,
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
  v_prod RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager', 'catalog_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: catalog moderation staff clearance required';
  END IF;

  IF p_decision NOT IN ('active', 'rejected', 'archived') THEN
    RAISE EXCEPTION 'Decision must be active, rejected, or archived';
  END IF;

  SELECT p.id, p.title, p.slug, v.owner_user_id
  INTO v_prod
  FROM public.products p
  JOIN public.vendors v ON v.id = p.vendor_id
  WHERE p.id = p_product_id
  FOR UPDATE OF p;

  IF v_prod IS NULL THEN
    RAISE EXCEPTION 'Product not found';
  END IF;

  UPDATE public.products
  SET moderation_status = p_decision,
      is_published = (p_decision = 'active'),
      published_at = CASE WHEN p_decision = 'active' THEN COALESCE(published_at, now()) ELSE published_at END,
      updated_at = now()
  WHERE id = p_product_id;

  INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
  VALUES (
    v_prod.owner_user_id,
    'direct',
    'in_app',
    'Product Moderation: ' || v_prod.title,
    CASE
      WHEN p_decision = 'active' THEN 'Your listing "' || v_prod.title || '" has been approved and is now live on BesideMall.'
      ELSE 'Your listing "' || v_prod.title || '" was marked ' || p_decision || COALESCE('. Note: ' || p_note, '.')
    END,
    CASE WHEN p_decision = 'active' THEN '/catalog/' || v_prod.slug ELSE '/vendor' END,
    'normal'
  );

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'moderate_product_' || p_decision, 'products', p_product_id::TEXT, p_note);

  RETURN jsonb_build_object(
    'ok', true,
    'product_id', p_product_id,
    'moderation_status', p_decision,
    'is_published', (p_decision = 'active')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_vendor_status(
  p_vendor_id UUID,
  p_status TEXT,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_vendor RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: vendor management clearance required';
  END IF;

  IF p_status NOT IN ('active', 'warning', 'suspended') THEN
    RAISE EXCEPTION 'Status must be active, warning, or suspended';
  END IF;

  SELECT * INTO v_vendor FROM public.vendors WHERE id = p_vendor_id FOR UPDATE;
  IF v_vendor IS NULL THEN
    RAISE EXCEPTION 'Vendor not found';
  END IF;

  UPDATE public.vendors
  SET status = p_status, updated_at = now()
  WHERE id = p_vendor_id;

  -- Touch vendor products so Realtime catalog caches invalidate immediately
  UPDATE public.products
  SET updated_at = now()
  WHERE vendor_id = p_vendor_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, before_state, after_state, reason)
  VALUES (
    v_uid,
    'set_vendor_status_' || p_status,
    'vendors',
    p_vendor_id::TEXT,
    jsonb_build_object('status', v_vendor.status),
    jsonb_build_object('status', p_status),
    p_reason
  );

  RETURN jsonb_build_object('ok', true, 'vendor_id', p_vendor_id, 'status', p_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_moderation_queue()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_products JSONB;
  v_vendors JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager', 'catalog_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: staff moderation clearance required';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'slug', p.slug,
        'title', p.title,
        'unit_label', p.unit_label,
        'category_name', c.name,
        'vendor_id', v.id,
        'vendor_name', v.business_name,
        'vendor_slug', v.slug,
        'vendor_status', v.status,
        'solo_price_kobo', p.solo_price_kobo,
        'group_price_kobo', p.group_price_kobo,
        'weight_grams', p.weight_grams,
        'image_urls', p.image_urls,
        'moderation_status', p.moderation_status,
        'is_published', p.is_published,
        'published_at', p.published_at,
        'created_at', p.created_at,
        'total_stock', COALESCE((SELECT SUM(GREATEST(0, pv.stock_qty - pv.reserved_qty))::INT FROM public.product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true), 0)
      )
      ORDER BY (CASE WHEN p.moderation_status = 'pending_approval' THEN 0 ELSE 1 END) ASC, p.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_products
  FROM public.products p
  JOIN public.vendors v ON v.id = p.vendor_id
  JOIN public.categories c ON c.id = p.category_id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', v.id,
        'business_name', v.business_name,
        'slug', v.slug,
        'pickup_state', v.pickup_state,
        'pickup_city', v.pickup_city,
        'supplier_type', v.supplier_type,
        'status', v.status,
        'commission_pct', v.commission_pct,
        'overall_score', v.overall_score,
        'product_count', COALESCE((SELECT COUNT(*)::INT FROM public.products p WHERE p.vendor_id = v.id), 0),
        'created_at', v.created_at
      )
      ORDER BY v.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_vendors
  FROM public.vendors v;

  RETURN jsonb_build_object('products', v_products, 'vendors', v_vendors);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_onboarding_queue()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_apps JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: staff onboarding clearance required';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'user_id', a.user_id,
        'role_type', a.role_type,
        'applicant_name', a.applicant_name,
        'business_or_farm_name', a.business_or_farm_name,
        'proposed_slug', a.proposed_slug,
        'email', a.email,
        'phone', a.phone,
        'state', a.state,
        'lga_or_market', a.lga_or_market,
        'primary_items', a.primary_items,
        'fulfillment_mode', a.fulfillment_mode,
        'has_digital_scale', a.has_digital_scale,
        'status', a.status,
        'approved_commission_pct', a.approved_commission_pct,
        'review_note', a.review_note,
        'created_at', a.created_at
      )
      ORDER BY (CASE WHEN a.status = 'pending_review' THEN 0 ELSE 1 END) ASC, a.created_at DESC
    ),
    '[]'::jsonb
  ) INTO v_apps
  FROM public.onboarding_applications a;

  RETURN v_apps;
END;
$$;

-- 7. ENABLE REALTIME PUBLICATION ON PRODUCTS & VARIANTS (Idempotent, safe when publication exists)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'products'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'product_variants'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.product_variants;
    END IF;
  END IF;
END $$;

-- 8. EXPLICIT FUNCTION GRANTS (Least Privilege)
REVOKE ALL ON FUNCTION public.search_catalog_products(TEXT, TEXT, TEXT, TEXT, TEXT, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_catalog_categories_with_counts() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_onboarding_application(UUID, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.review_onboarding_decision(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_vendor_product(UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, INT, INT, BOOLEAN, BOOLEAN, BOOLEAN, JSONB, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_vendor_variant_stock(UUID, INT, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.toggle_vendor_product_published(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_vendor_dashboard_catalog() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.moderate_product(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_vendor_status(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_admin_moderation_queue() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_admin_onboarding_queue() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.refresh_product_search_tsv() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.search_catalog_products(TEXT, TEXT, TEXT, TEXT, TEXT, INT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_catalog_categories_with_counts() TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.approve_onboarding_application(UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_onboarding_decision(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_vendor_product(UUID, TEXT, TEXT, TEXT, TEXT, BIGINT, BIGINT, INT, INT, BOOLEAN, BOOLEAN, BOOLEAN, JSONB, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_vendor_variant_stock(UUID, INT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.toggle_vendor_product_published(UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_vendor_dashboard_catalog() TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderate_product(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_vendor_status(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_moderation_queue() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_onboarding_queue() TO authenticated;
