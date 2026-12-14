-- =============================================================================
-- BesideMall Migration 0003: KG Weight System, Price Review Queue,
-- Platform Ads & Verified Photo/Video Buyer Reviews
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

-- 1. EXACT KG WEIGHT MEASUREMENT & VEHICLE MATCHING
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS max_bike_weight_kg NUMERIC(6,2) NOT NULL DEFAULT 25.00 CHECK (max_bike_weight_kg > 0),
  ADD COLUMN IF NOT EXISTS weight_tolerance_pct NUMERIC(4,2) NOT NULL DEFAULT 2.00 CHECK (weight_tolerance_pct >= 0 AND weight_tolerance_pct <= 25);

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS weight_grams BIGINT NOT NULL DEFAULT 1000 CHECK (weight_grams > 0),
  ADD COLUMN IF NOT EXISTS is_variable_weight BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS min_order_grams BIGINT NOT NULL DEFAULT 500 CHECK (min_order_grams > 0),
  ADD COLUMN IF NOT EXISTS step_grams BIGINT NOT NULL DEFAULT 500 CHECK (step_grams > 0);

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS weight_grams BIGINT NOT NULL DEFAULT 1000 CHECK (weight_grams > 0);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS total_weight_grams BIGINT NOT NULL DEFAULT 1000 CHECK (total_weight_grams > 0);

ALTER TABLE public.pre_dispatch_proofs
  ADD COLUMN IF NOT EXISTS measured_weight_grams BIGINT CHECK (measured_weight_grams > 0),
  ADD COLUMN IF NOT EXISTS weight_variance_flagged BOOLEAN NOT NULL DEFAULT false;

-- 2. VENDOR PRICE CHANGE REVIEW QUEUE (Approved products awaiting Admin price approval)
CREATE TABLE IF NOT EXISTS public.price_change_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  variant_id UUID REFERENCES public.product_variants(id) ON DELETE CASCADE,
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  current_solo_price_kobo BIGINT NOT NULL CHECK (current_solo_price_kobo > 0),
  requested_solo_price_kobo BIGINT NOT NULL CHECK (requested_solo_price_kobo > 0),
  current_group_price_kobo BIGINT CHECK (current_group_price_kobo > 0),
  requested_group_price_kobo BIGINT CHECK (requested_group_price_kobo > 0),
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_price_change_status ON public.price_change_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_price_change_vendor ON public.price_change_requests (vendor_id, created_at DESC);

ALTER TABLE public.price_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS price_change_scoped_read ON public.price_change_requests;
CREATE POLICY price_change_scoped_read ON public.price_change_requests
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = price_change_requests.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS price_change_vendor_insert ON public.price_change_requests;
CREATE POLICY price_change_vendor_insert ON public.price_change_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = price_change_requests.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS price_change_admin_review ON public.price_change_requests;
CREATE POLICY price_change_admin_review ON public.price_change_requests
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('vendor_manager')))
  WITH CHECK ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('vendor_manager')));

-- 3. PLATFORM ADVERTISING ENGINE
CREATE TABLE IF NOT EXISTS public.ad_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID REFERENCES public.vendors(id) ON DELETE SET NULL,
  placement TEXT NOT NULL CHECK (placement IN ('home_banner', 'category_top', 'search_boost')),
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  cta_label TEXT NOT NULL DEFAULT 'View Offer',
  target_url TEXT NOT NULL DEFAULT '/catalog',
  media_url TEXT,
  target_states TEXT[] DEFAULT NULL,
  fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (fee_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('pending_approval', 'active', 'paused', 'ended', 'rejected')),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '14 days'),
  impressions_count BIGINT NOT NULL DEFAULT 0,
  clicks_count BIGINT NOT NULL DEFAULT 0,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_active ON public.ad_campaigns (status, placement, starts_at, ends_at);

ALTER TABLE public.ad_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ads_public_active_read ON public.ad_campaigns;
CREATE POLICY ads_public_active_read ON public.ad_campaigns
  FOR SELECT TO anon, authenticated
  USING (
    (status = 'active' AND starts_at <= now() AND ends_at > now())
    OR EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = ad_campaigns.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS ads_vendor_submit ON public.ad_campaigns;
CREATE POLICY ads_vendor_submit ON public.ad_campaigns
  FOR INSERT TO authenticated
  WITH CHECK (
    vendor_id IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = ad_campaigns.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
  );

DROP POLICY IF EXISTS ads_admin_manage ON public.ad_campaigns;
CREATE POLICY ads_admin_manage ON public.ad_campaigns
  FOR ALL TO authenticated
  USING ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('ops_manager')))
  WITH CHECK ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('ops_manager')));

-- 4. VERIFIED BUYER REVIEWS WITH PHOTO & VIDEO UPLOADS
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  reviewer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reviewer_display_name TEXT NOT NULL DEFAULT 'Verified Buyer',
  rating NUMERIC(2,1) NOT NULL CHECK (rating >= 1.0 AND rating <= 5.0),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  media_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_verified_purchase BOOLEAN NOT NULL DEFAULT true,
  moderation_status TEXT NOT NULL DEFAULT 'published' CHECK (moderation_status IN ('published', 'flagged', 'hidden')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_pub ON public.product_reviews (product_id, moderation_status, created_at DESC);

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reviews_public_read ON public.product_reviews;
CREATE POLICY reviews_public_read ON public.product_reviews
  FOR SELECT TO anon, authenticated
  USING (moderation_status = 'published' OR reviewer_user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS reviews_buyer_insert ON public.product_reviews;
CREATE POLICY reviews_buyer_insert ON public.product_reviews
  FOR INSERT TO authenticated
  WITH CHECK (reviewer_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS reviews_staff_moderate ON public.product_reviews;
CREATE POLICY reviews_staff_moderate ON public.product_reviews
  FOR UPDATE TO authenticated
  USING ((SELECT private.is_staff()))
  WITH CHECK ((SELECT private.is_staff()));
