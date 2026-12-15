-- =============================================================================
-- BesideMall Migration 0021: Unified Post-Email Onboarding & Shopify-Style
-- Vendor Storefront Branding (Logo, Cover Banner, Tagline, Bio, Announcement
-- Bar, Brand Accent, Business Hours & Custom Store Slug)
-- Idempotent migration (runs cleanly on top of migrations 0001-0020).
-- =============================================================================

-- 1. POST-EMAIL ONBOARDING COMPLETION TRACKING ON PROFILES
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.complete_user_onboarding(
  p_role_type TEXT DEFAULT 'individual',
  p_phone TEXT DEFAULT '',
  p_full_name TEXT DEFAULT NULL,
  p_state TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_street_address TEXT DEFAULT NULL,
  p_business_name TEXT DEFAULT NULL,
  p_business_address TEXT DEFAULT NULL,
  p_cac_or_nin TEXT DEFAULT NULL,
  p_harvest_schedule TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_email TEXT;
  v_role TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_role_type, 'individual')));
  v_phone TEXT := pg_catalog.btrim(COALESCE(p_phone, ''));
  v_app_id UUID := NULL;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  IF v_role NOT IN ('individual', 'restaurant', 'trader', 'farmer') THEN
    RAISE EXCEPTION 'Invalid account role';
  END IF;

  IF pg_catalog.length(v_phone) < 7 THEN
    RAISE EXCEPTION 'Enter a valid phone or WhatsApp number';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO public.profiles (
    id, email, full_name, phone, default_state, default_city, default_address,
    onboarding_completed_at, updated_at
  )
  VALUES (
    v_uid,
    v_email,
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_full_name, '')), ''), ''),
    v_phone,
    NULLIF(pg_catalog.btrim(COALESCE(p_state, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_city, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_street_address, '')), ''),
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(public.profiles.email, EXCLUDED.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    phone = EXCLUDED.phone,
    default_state = COALESCE(EXCLUDED.default_state, public.profiles.default_state),
    default_city = COALESCE(EXCLUDED.default_city, public.profiles.default_city),
    default_address = COALESCE(EXCLUDED.default_address, public.profiles.default_address),
    onboarding_completed_at = COALESCE(public.profiles.onboarding_completed_at, now()),
    updated_at = now();

  -- If business/supplier role selected with a business name, create a pending application for Admin vetting
  IF v_role IN ('restaurant', 'trader', 'farmer')
     AND NULLIF(pg_catalog.btrim(COALESCE(p_business_name, '')), '') IS NOT NULL THEN
    INSERT INTO public.onboarding_applications (
      user_id,
      role_type,
      full_name,
      email,
      phone,
      business_or_farm_name,
      state,
      city,
      address,
      cac_or_nin_ref,
      harvest_schedule,
      status
    )
    VALUES (
      v_uid,
      v_role,
      COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_full_name, '')), ''), COALESCE(v_email, 'Applicant')),
      COALESCE(v_email, ''),
      v_phone,
      pg_catalog.btrim(p_business_name),
      COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_state, '')), ''), 'Lagos'),
      COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_city, '')), ''), 'Lagos'),
      COALESCE(
        NULLIF(pg_catalog.btrim(COALESCE(p_business_address, '')), ''),
        NULLIF(pg_catalog.btrim(COALESCE(p_street_address, '')), ''),
        'Pending address verification'
      ),
      NULLIF(pg_catalog.btrim(COALESCE(p_cac_or_nin, '')), ''),
      NULLIF(pg_catalog.btrim(COALESCE(p_harvest_schedule, '')), ''),
      'pending_review'
    )
    RETURNING id INTO v_app_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'role_requested', v_role,
    'application_id', v_app_id,
    'onboarding_completed', true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.complete_user_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_user_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- 2. SHOPIFY-STYLE VENDOR STOREFRONT BRANDING COLUMNS
ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS logo_url TEXT,
  ADD COLUMN IF NOT EXISTS banner_url TEXT,
  ADD COLUMN IF NOT EXISTS tagline TEXT,
  ADD COLUMN IF NOT EXISTS bio TEXT,
  ADD COLUMN IF NOT EXISTS announcement_bar TEXT,
  ADD COLUMN IF NOT EXISTS brand_accent_hex TEXT NOT NULL DEFAULT '#0F3D3E',
  ADD COLUMN IF NOT EXISTS business_hours TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_vendors_brand_accent_hex'
      AND conrelid = 'public.vendors'::regclass
  ) THEN
    ALTER TABLE public.vendors
      ADD CONSTRAINT chk_vendors_brand_accent_hex
      CHECK (brand_accent_hex ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
END $$;

-- Append public-safe branding columns to vendors_public without disturbing dependent views
CREATE OR REPLACE VIEW public.vendors_public
WITH (security_invoker = true)
AS
SELECT
  id,
  business_name,
  slug,
  pickup_state,
  pickup_city,
  hub_zone_code,
  status,
  supplier_type,
  fulfillment_mode,
  harvest_schedule,
  is_gift_certified,
  overall_score,
  neatness_avg,
  timeliness_avg,
  packaging_avg,
  quality_avg,
  rating_count,
  created_at,
  logo_url,
  banner_url,
  tagline,
  bio,
  announcement_bar,
  brand_accent_hex,
  business_hours
FROM public.vendors
WHERE status = 'active';

REVOKE ALL ON public.vendors_public FROM PUBLIC;
GRANT SELECT (
  logo_url, banner_url, tagline, bio, announcement_bar, brand_accent_hex, business_hours
) ON public.vendors TO anon, authenticated;
GRANT SELECT ON public.vendors_public TO anon, authenticated;

-- 3. EXTEND get_my_vendor_profile() WITH STOREFRONT BRANDING FIELDS
CREATE OR REPLACE FUNCTION public.get_my_vendor_profile()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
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

  SELECT
    v.id, v.business_name, v.slug, v.contact_phone,
    v.pickup_state, v.pickup_city, v.pickup_address, v.hub_zone_code,
    v.settlement_bank_name, v.settlement_account_name,
    CASE
      WHEN v.settlement_account_number IS NOT NULL AND pg_catalog.length(v.settlement_account_number) >= 4
        THEN '******' || SUBSTRING(v.settlement_account_number FROM pg_catalog.length(v.settlement_account_number) - 3 FOR 4)
      ELSE NULL
    END AS settlement_account_masked,
    v.commission_pct, v.status, v.supplier_type, v.fulfillment_mode,
    v.harvest_schedule, v.is_gift_certified, v.overall_score,
    v.neatness_avg, v.timeliness_avg, v.packaging_avg, v.quality_avg, v.rating_count,
    v.logo_url, v.banner_url, v.tagline, v.bio, v.announcement_bar,
    v.brand_accent_hex, v.business_hours
  INTO v_row
  FROM public.vendors v
  WHERE v.owner_user_id = v_uid
  LIMIT 1;

  IF v_row IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_vendor_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_vendor_profile() TO authenticated;

-- 4. VENDOR STOREFRONT CUSTOMIZER RPC (Shopify-style Logo, Banner, Bio, Slug, Theme)
CREATE OR REPLACE FUNCTION public.update_my_vendor_storefront(
  p_logo_url TEXT DEFAULT NULL,
  p_banner_url TEXT DEFAULT NULL,
  p_tagline TEXT DEFAULT NULL,
  p_bio TEXT DEFAULT NULL,
  p_announcement_bar TEXT DEFAULT NULL,
  p_brand_accent_hex TEXT DEFAULT '#0F3D3E',
  p_business_hours TEXT DEFAULT NULL,
  p_custom_slug TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_vendor RECORD;
  v_accent TEXT := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_brand_accent_hex, '')), ''), '#0F3D3E');
  v_slug TEXT;
  v_logo TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_logo_url, '')), '');
  v_banner TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_banner_url, '')), '');
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_vendor
  FROM public.vendors
  WHERE owner_user_id = v_uid
    AND status IN ('active', 'warning')
  FOR UPDATE;

  IF v_vendor IS NULL THEN
    RAISE EXCEPTION 'Active vendor storefront required';
  END IF;

  IF v_accent !~ '^#[0-9A-Fa-f]{6}$' THEN
    RAISE EXCEPTION 'Brand accent must be a valid 6-digit hex color';
  END IF;

  IF v_logo IS NOT NULL AND v_logo !~* '^https://' THEN
    RAISE EXCEPTION 'Logo URL must be a valid HTTPS image URL';
  END IF;

  IF v_banner IS NOT NULL AND v_banner !~* '^https://' THEN
    RAISE EXCEPTION 'Banner URL must be a valid HTTPS image URL';
  END IF;

  v_slug := v_vendor.slug;
  IF NULLIF(pg_catalog.btrim(COALESCE(p_custom_slug, '')), '') IS NOT NULL THEN
    v_slug := pg_catalog.regexp_replace(
      pg_catalog.lower(pg_catalog.btrim(p_custom_slug)),
      '[^a-z0-9-]+', '-', 'g'
    );
    v_slug := pg_catalog.regexp_replace(v_slug, '(^-+|-+$)', '', 'g');
    IF pg_catalog.length(v_slug) < 3 OR pg_catalog.length(v_slug) > 60 THEN
      RAISE EXCEPTION 'Store handle must be between 3 and 60 characters';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.vendors
      WHERE slug = v_slug AND id <> v_vendor.id
    ) THEN
      RAISE EXCEPTION 'That storefront link is already taken. Try another handle.';
    END IF;
  END IF;

  UPDATE public.vendors
  SET
    logo_url = v_logo,
    banner_url = v_banner,
    tagline = LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_tagline, '')), ''), 160),
    bio = LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_bio, '')), ''), 1000),
    announcement_bar = LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_announcement_bar, '')), ''), 140),
    brand_accent_hex = v_accent,
    business_hours = LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_business_hours, '')), ''), 120),
    slug = v_slug,
    updated_at = now()
  WHERE id = v_vendor.id;

  RETURN jsonb_build_object(
    'ok', true,
    'vendor_id', v_vendor.id,
    'slug', v_slug,
    'logo_url', v_logo,
    'banner_url', v_banner,
    'brand_accent_hex', v_accent
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_vendor_storefront(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_vendor_storefront(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
