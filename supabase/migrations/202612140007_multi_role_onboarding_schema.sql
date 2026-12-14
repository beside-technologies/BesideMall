-- =============================================================================
-- BesideMall Migration 0007: 4-Role Self-Serve Onboarding & Approval Queue
-- Covers Individual Shoppers, Restaurants/Food Businesses, Traders & Farmers.
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

-- 1. Extend profiles with account_type and business_name
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'individual'
    CHECK (account_type IN ('individual', 'restaurant', 'trader', 'farmer')),
  ADD COLUMN IF NOT EXISTS business_name TEXT;

-- 2. Extend vendors with supplier_type, harvest_schedule, and fulfillment_mode
ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS supplier_type TEXT NOT NULL DEFAULT 'trader'
    CHECK (supplier_type IN ('trader', 'farmer')),
  ADD COLUMN IF NOT EXISTS harvest_schedule TEXT,
  ADD COLUMN IF NOT EXISTS fulfillment_mode TEXT NOT NULL DEFAULT 'auto_dispatch'
    CHECK (fulfillment_mode IN ('auto_dispatch', 'hub_dropoff', 'farm_gate_pickup'));

-- 3. Multi-Role Onboarding Applications Table (Admin Review Queue)
CREATE TABLE IF NOT EXISTS public.onboarding_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  role_type TEXT NOT NULL CHECK (role_type IN ('restaurant', 'trader', 'farmer')),
  applicant_name TEXT NOT NULL,
  business_or_farm_name TEXT NOT NULL,
  proposed_slug TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  state TEXT NOT NULL,
  lga_or_market TEXT NOT NULL,
  primary_items TEXT NOT NULL,
  cycle_or_volume TEXT,
  fulfillment_mode TEXT NOT NULL DEFAULT 'auto_dispatch'
    CHECK (fulfillment_mode IN ('auto_dispatch', 'hub_dropoff', 'farm_gate_pickup', 'buyer_delivery')),
  has_digital_scale BOOLEAN NOT NULL DEFAULT false,
  payout_bank_name TEXT,
  payout_account_number TEXT,
  id_or_cac_ref TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review'
    CHECK (status IN ('pending_review', 'approved', 'needs_info', 'rejected')),
  review_note TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_onboarding_applications_status_created
  ON public.onboarding_applications (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_onboarding_applications_user
  ON public.onboarding_applications (user_id, created_at DESC);

-- 4. Enable Row-Level Security
ALTER TABLE public.onboarding_applications ENABLE ROW LEVEL SECURITY;

-- 5. Least-Privilege RLS Policies
DROP POLICY IF EXISTS "Applicants view own applications" ON public.onboarding_applications;
CREATE POLICY "Applicants view own applications"
  ON public.onboarding_applications FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()) OR private.is_staff());

DROP POLICY IF EXISTS "Users submit own onboarding applications" ON public.onboarding_applications;
CREATE POLICY "Users submit own onboarding applications"
  ON public.onboarding_applications FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) OR user_id IS NULL);

DROP POLICY IF EXISTS "Staff manage all onboarding applications" ON public.onboarding_applications;
CREATE POLICY "Staff manage all onboarding applications"
  ON public.onboarding_applications FOR ALL
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());
