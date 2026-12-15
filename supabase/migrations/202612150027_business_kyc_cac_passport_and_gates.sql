-- =============================================================================
-- Migration 0027: Business KYC/KYB (CAC Doc + Passport Photo + Posting Gate)
-- =============================================================================
-- 1. Persists CAC certificate & Passport photograph URLs on profiles,
--    onboarding_applications, and vendors.
-- 2. Adds vendor kyc_status ('unverified'|'pending_review'|'verified'|'rejected')
--    and can_publish_products boolean so Admin can restrict unverified vendors
--    from posting new products (enforced by BEFORE INSERT trigger on products).
-- 3. Adds submit_profile_kyc_documents() so businesses can upload/update KYC
--    anytime from Profile Settings (/account) or Vendor Portal (/vendor).
-- 4. Exposes KYC status & document links on Admin Moderation (Products,
--    Onboarding, and Vendors tabs).
-- =============================================================================

ALTER TABLE public.onboarding_applications
  ADD COLUMN IF NOT EXISTS cac_document_url TEXT,
  ADD COLUMN IF NOT EXISTS passport_photo_url TEXT;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS kyc_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (kyc_status IN ('unverified', 'pending_review', 'verified', 'rejected')),
  ADD COLUMN IF NOT EXISTS cac_or_nin TEXT,
  ADD COLUMN IF NOT EXISTS cac_document_url TEXT,
  ADD COLUMN IF NOT EXISTS passport_photo_url TEXT;

ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS kyc_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (kyc_status IN ('unverified', 'pending_review', 'verified', 'rejected')),
  ADD COLUMN IF NOT EXISTS cac_or_nin TEXT,
  ADD COLUMN IF NOT EXISTS cac_document_url TEXT,
  ADD COLUMN IF NOT EXISTS passport_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS can_publish_products BOOLEAN NOT NULL DEFAULT true;

-- Enforce Admin posting restriction server-side whenever a vendor attempts to create a new product
CREATE OR REPLACE FUNCTION public.enforce_vendor_can_publish_products()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_can_publish BOOLEAN;
BEGIN
  SELECT can_publish_products INTO v_can_publish
  FROM public.vendors
  WHERE id = NEW.vendor_id;

  IF v_can_publish IS FALSE THEN
    RAISE EXCEPTION 'Your store is restricted from posting new products until KYC verification is completed.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_vendor_can_publish_products ON public.products;
CREATE TRIGGER trg_enforce_vendor_can_publish_products
  BEFORE INSERT ON public.products
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_vendor_can_publish_products();

-- Update complete_user_onboarding to persist CAC document URL & Passport photograph URL
DROP FUNCTION IF EXISTS public.complete_user_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.complete_user_onboarding(
  p_role_type TEXT,
  p_phone TEXT,
  p_full_name TEXT DEFAULT NULL,
  p_state TEXT DEFAULT NULL,
  p_city TEXT DEFAULT NULL,
  p_street_address TEXT DEFAULT NULL,
  p_business_name TEXT DEFAULT NULL,
  p_business_address TEXT DEFAULT NULL,
  p_cac_or_nin TEXT DEFAULT NULL,
  p_harvest_schedule TEXT DEFAULT NULL,
  p_cac_document_url TEXT DEFAULT NULL,
  p_passport_photo_url TEXT DEFAULT NULL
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
  v_phone TEXT := LEFT(pg_catalog.btrim(COALESCE(p_phone, '')), 24);
  v_cac_url TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_cac_document_url, '')), '');
  v_pass_url TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_passport_photo_url, '')), '');
  v_cac_ref TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_cac_or_nin, '')), '');
  v_kyc_status TEXT := CASE
    WHEN v_role = 'individual' THEN 'unverified'
    WHEN v_cac_url IS NOT NULL OR v_pass_url IS NOT NULL THEN 'pending_review'
    ELSE 'unverified'
  END;
  v_app_id UUID := NULL;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF v_role NOT IN ('individual', 'restaurant', 'trader', 'farmer') THEN
    RAISE EXCEPTION 'Invalid account role';
  END IF;
  IF pg_catalog.length(v_phone) < 7 THEN
    RAISE EXCEPTION 'Enter a valid phone number';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  INSERT INTO public.profiles (
    id, email, full_name, phone, account_type, business_name,
    default_state, default_city, default_address,
    kyc_status, cac_or_nin, cac_document_url, passport_photo_url,
    onboarding_completed_at, updated_at
  )
  VALUES (
    v_uid,
    v_email,
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_full_name, '')), ''), ''),
    v_phone,
    v_role,
    NULLIF(pg_catalog.btrim(COALESCE(p_business_name, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_state, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_city, '')), ''),
    NULLIF(pg_catalog.btrim(COALESCE(p_street_address, '')), ''),
    v_kyc_status,
    v_cac_ref,
    v_cac_url,
    v_pass_url,
    now(),
    now()
  )
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(public.profiles.email, EXCLUDED.email),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    phone = EXCLUDED.phone,
    account_type = EXCLUDED.account_type,
    business_name = COALESCE(EXCLUDED.business_name, public.profiles.business_name),
    default_state = COALESCE(EXCLUDED.default_state, public.profiles.default_state),
    default_city = COALESCE(EXCLUDED.default_city, public.profiles.default_city),
    default_address = COALESCE(EXCLUDED.default_address, public.profiles.default_address),
    kyc_status = CASE WHEN public.profiles.kyc_status = 'verified' THEN 'verified' ELSE EXCLUDED.kyc_status END,
    cac_or_nin = COALESCE(EXCLUDED.cac_or_nin, public.profiles.cac_or_nin),
    cac_document_url = COALESCE(EXCLUDED.cac_document_url, public.profiles.cac_document_url),
    passport_photo_url = COALESCE(EXCLUDED.passport_photo_url, public.profiles.passport_photo_url),
    onboarding_completed_at = COALESCE(public.profiles.onboarding_completed_at, now()),
    updated_at = now();

  IF v_role IN ('restaurant', 'trader', 'farmer')
     AND NULLIF(pg_catalog.btrim(COALESCE(p_business_name, '')), '') IS NOT NULL THEN
    INSERT INTO public.onboarding_applications (
      user_id,
      role_type,
      applicant_name,
      email,
      phone,
      business_or_farm_name,
      state,
      lga_or_market,
      cac_or_nin,
      cac_document_url,
      passport_photo_url,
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
      COALESCE(
        NULLIF(pg_catalog.btrim(COALESCE(p_business_address, '')), ''),
        NULLIF(pg_catalog.btrim(COALESCE(p_city, '')), ''),
        'Lagos'
      ),
      v_cac_ref,
      v_cac_url,
      v_pass_url,
      'pending_review'
    )
    RETURNING id INTO v_app_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'role_requested', v_role,
    'application_id', v_app_id,
    'kyc_status', v_kyc_status,
    'onboarding_completed', true
  );
END;
$$;

-- Allow businesses to upload/update CAC + Passport Photo anytime from Profile Settings (/account)
CREATE OR REPLACE FUNCTION public.submit_profile_kyc_documents(
  p_cac_or_nin TEXT DEFAULT NULL,
  p_cac_document_url TEXT DEFAULT NULL,
  p_passport_photo_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_cac_ref TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_cac_or_nin, '')), '');
  v_cac_url TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_cac_document_url, '')), '');
  v_pass_url TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_passport_photo_url, '')), '');
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF v_cac_url IS NULL AND v_pass_url IS NULL AND v_cac_ref IS NULL THEN
    RAISE EXCEPTION 'Attach your CAC document, passport photograph, or CAC/NIN reference';
  END IF;

  UPDATE public.profiles
  SET cac_or_nin = COALESCE(v_cac_ref, cac_or_nin),
      cac_document_url = COALESCE(v_cac_url, cac_document_url),
      passport_photo_url = COALESCE(v_pass_url, passport_photo_url),
      kyc_status = CASE WHEN kyc_status = 'verified' THEN 'verified' ELSE 'pending_review' END,
      updated_at = now()
  WHERE id = v_uid;

  UPDATE public.vendors
  SET cac_or_nin = COALESCE(v_cac_ref, cac_or_nin),
      cac_document_url = COALESCE(v_cac_url, cac_document_url),
      passport_photo_url = COALESCE(v_pass_url, passport_photo_url),
      kyc_status = CASE WHEN kyc_status = 'verified' THEN 'verified' ELSE 'pending_review' END,
      updated_at = now()
  WHERE owner_user_id = v_uid;

  UPDATE public.onboarding_applications
  SET cac_or_nin = COALESCE(v_cac_ref, cac_or_nin),
      cac_document_url = COALESCE(v_cac_url, cac_document_url),
      passport_photo_url = COALESCE(v_pass_url, passport_photo_url),
      status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'pending_review' END,
      updated_at = now()
  WHERE user_id = v_uid;

  RETURN jsonb_build_object('ok', true, 'kyc_status', 'pending_review');
END;
$$;

-- Admin 1-click KYC verification + product posting restriction toggle
CREATE OR REPLACE FUNCTION public.admin_set_vendor_kyc_and_posting(
  p_vendor_id UUID,
  p_kyc_status TEXT DEFAULT NULL,
  p_can_publish_products BOOLEAN DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_v RECORD;
  v_next_kyc TEXT;
  v_next_pub BOOLEAN;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: vendor management clearance required';
  END IF;

  SELECT * INTO v_v FROM public.vendors WHERE id = p_vendor_id FOR UPDATE;
  IF v_v IS NULL THEN RAISE EXCEPTION 'Vendor not found'; END IF;

  v_next_kyc := COALESCE(NULLIF(p_kyc_status, ''), v_v.kyc_status);
  IF v_next_kyc NOT IN ('unverified', 'pending_review', 'verified', 'rejected') THEN
    RAISE EXCEPTION 'Invalid KYC status';
  END IF;
  v_next_pub := COALESCE(p_can_publish_products, v_v.can_publish_products);

  UPDATE public.vendors
  SET kyc_status = v_next_kyc,
      can_publish_products = v_next_pub,
      updated_at = now()
  WHERE id = p_vendor_id;

  UPDATE public.profiles
  SET kyc_status = v_next_kyc,
      updated_at = now()
  WHERE id = v_v.owner_user_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, after_state, reason)
  VALUES (
    v_uid,
    'admin_set_vendor_kyc_and_posting',
    'vendors',
    p_vendor_id::TEXT,
    jsonb_build_object('kyc_status', v_next_kyc, 'can_publish_products', v_next_pub),
    p_note
  );

  RETURN jsonb_build_object(
    'ok', true,
    'vendor_id', p_vendor_id,
    'kyc_status', v_next_kyc,
    'can_publish_products', v_next_pub
  );
END;
$$;

-- Extend get_admin_moderation_queue to expose vendor KYC status, CAC/Passport URLs & posting gate on Products & Vendors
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
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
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
        'vendor_kyc_status', v.kyc_status,
        'vendor_can_publish_products', v.can_publish_products,
        'vendor_cac_document_url', v.cac_document_url,
        'vendor_passport_photo_url', v.passport_photo_url,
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
  )
  INTO v_products
  FROM public.products p
  JOIN public.categories c ON c.id = p.category_id
  JOIN public.vendors v ON v.id = p.vendor_id;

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
        'kyc_status', v.kyc_status,
        'can_publish_products', v.can_publish_products,
        'cac_or_nin', v.cac_or_nin,
        'cac_document_url', v.cac_document_url,
        'passport_photo_url', v.passport_photo_url,
        'commission_pct', v.commission_pct,
        'overall_score', v.overall_score,
        'product_count', (SELECT COUNT(*)::INT FROM public.products p WHERE p.vendor_id = v.id),
        'created_at', v.created_at
      )
      ORDER BY v.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_vendors
  FROM public.vendors v;

  RETURN jsonb_build_object('products', v_products, 'vendors', v_vendors);
END;
$$;

-- Extend get_admin_onboarding_queue to expose CAC doc & Passport photo URLs
CREATE OR REPLACE FUNCTION public.get_admin_onboarding_queue()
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
        'cac_or_nin', a.cac_or_nin,
        'cac_document_url', a.cac_document_url,
        'passport_photo_url', a.passport_photo_url,
        'status', a.status,
        'approved_commission_pct', a.approved_commission_pct,
        'review_note', a.review_note,
        'created_at', a.created_at
      )
      ORDER BY (CASE WHEN a.status = 'pending_review' THEN 0 ELSE 1 END) ASC, a.created_at DESC
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.onboarding_applications a;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_user_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_user_onboarding(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.submit_profile_kyc_documents(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_profile_kyc_documents(TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_set_vendor_kyc_and_posting(UUID, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_vendor_kyc_and_posting(UUID, TEXT, BOOLEAN, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_admin_moderation_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_moderation_queue() TO authenticated;

REVOKE ALL ON FUNCTION public.get_admin_onboarding_queue() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_onboarding_queue() TO authenticated;
