-- =============================================================================
-- BesideMall Migration 0023: Dedicated ads_manager Role, Curated Homepage Hero
-- Product Pinning & Optional Gift Recipient Price Visibility
-- Idempotent migration (runs cleanly on top of migrations 0001-0022).
-- =============================================================================

-- 1. ADD DEDICATED 'ads_manager' ROLE TO STAFF_ROLES
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'staff_roles_role_check'
      AND conrelid = 'public.staff_roles'::regclass
  ) THEN
    ALTER TABLE public.staff_roles DROP CONSTRAINT staff_roles_role_check;
  END IF;
END $$;

ALTER TABLE public.staff_roles
  ADD CONSTRAINT staff_roles_role_check CHECK (
    role IN (
      'owner',
      'ops_manager',
      'finance_controller',
      'finance_admin',
      'vendor_manager',
      'catalog_admin',
      'logistics_lead',
      'support_agent',
      'ads_manager'
    )
  );

-- Allow ads_manager (with MFA aal2) to create/update/pause/activate ad campaigns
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
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'ads_manager'])) THEN
    RAISE EXCEPTION 'Owner, Ops Manager, or Ads Manager MFA role required';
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
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'ads_manager'])) THEN
    RAISE EXCEPTION 'Owner, Ops Manager, or Ads Manager MFA role required';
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

-- 2. CURATED HOMEPAGE HERO FEATURED PRODUCTS
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_hero_featured BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hero_sort_order INT NOT NULL DEFAULT 100;

CREATE INDEX IF NOT EXISTS idx_products_hero_featured
  ON public.products (is_hero_featured, hero_sort_order ASC, updated_at DESC)
  WHERE is_hero_featured = true;

CREATE OR REPLACE FUNCTION public.admin_set_product_hero_featured(
  p_product_id UUID,
  p_featured BOOLEAN,
  p_sort_order INT DEFAULT 10
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_title TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'ads_manager', 'catalog_admin'])) THEN
    RAISE EXCEPTION 'Owner, Ops, Catalog, or Ads Manager MFA role required';
  END IF;

  UPDATE public.products
  SET is_hero_featured = COALESCE(p_featured, false),
      hero_sort_order = GREATEST(1, LEAST(COALESCE(p_sort_order, 10), 999)),
      updated_at = now()
  WHERE id = p_product_id
  RETURNING title INTO v_title;

  IF v_title IS NULL THEN RAISE EXCEPTION 'Product not found'; END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'product_id', p_product_id,
    'title', v_title,
    'is_hero_featured', COALESCE(p_featured, false)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_hero_featured_products(p_limit INT DEFAULT 4)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_rows JSONB;
BEGIN
  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'slug', p.slug,
      'title', p.title,
      'unit_label', p.unit_label,
      'solo_price_kobo', p.solo_price_kobo,
      'group_price_kobo', p.group_price_kobo,
      'image_urls', p.image_urls,
      'vendor_name', v.business_name,
      'category_name', c.name,
      'hero_sort_order', p.hero_sort_order
    ) AS row_obj
    FROM public.products p
    JOIN public.vendors v ON v.id = p.vendor_id
    JOIN public.categories c ON c.id = p.category_id
    WHERE p.is_hero_featured = true
      AND p.is_published = true
      AND p.moderation_status = 'active'
      AND v.status = 'active'
    ORDER BY p.hero_sort_order ASC, p.updated_at DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 4), 1), 8)
  ) sub;

  RETURN v_rows;
END;
$$;

-- 3. OPTIONAL GIFT PRICE VISIBILITY FOR RECIPIENTS
CREATE OR REPLACE FUNCTION public.get_gift_drop_by_code(p_gift_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_gift_code, '')));
  v_gift RECORD;
  v_ord_total BIGINT;
  v_items JSONB;
  v_eff_status TEXT;
BEGIN
  IF pg_catalog.length(v_norm) < 4 THEN RETURN NULL; END IF;

  SELECT * INTO v_gift
  FROM public.gift_drops
  WHERE pg_catalog.upper(gift_code) = v_norm
  LIMIT 1;

  IF v_gift IS NULL THEN RETURN NULL; END IF;

  SELECT total_kobo INTO v_ord_total FROM public.orders WHERE id = v_gift.order_id;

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
        'image_urls', p.image_urls,
        'line_total_kobo', CASE WHEN v_gift.hide_prices THEN NULL ELSE oi.line_total_kobo END
      )
    ),
    '[]'::jsonb
  )
  INTO v_items
  FROM public.order_items oi
  LEFT JOIN public.products p ON p.id = oi.product_id
  WHERE oi.order_id = v_gift.order_id;

  RETURN jsonb_build_object(
    'gift_code', v_gift.gift_code,
    'mode', v_gift.mode,
    'sender_display_name', CASE WHEN v_gift.is_anonymous THEN 'A Secret Admirer' ELSE v_gift.sender_display_name END,
    'is_anonymous', v_gift.is_anonymous,
    'gift_message', v_gift.gift_message,
    'hide_prices', v_gift.hide_prices,
    'total_kobo', CASE WHEN v_gift.hide_prices THEN NULL ELSE v_ord_total END,
    'claim_status', v_eff_status,
    'claimed_at', v_gift.claimed_at,
    'expires_at', v_gift.expires_at,
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_product_hero_featured(UUID, BOOLEAN, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_product_hero_featured(UUID, BOOLEAN, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_hero_featured_products(INT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_hero_featured_products(INT) TO anon, authenticated;
