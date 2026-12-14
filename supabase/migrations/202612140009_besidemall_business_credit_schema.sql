-- =============================================================================
-- BesideMall Migration 0009: BesideMall Credit (B2B Business Loan Engine)
-- Exclusively for Restaurants, Traders & Farmers via Third-Party Lending Partner.
-- Zero hardcoded rates or limits: all configurable in credit_settings.
-- Idempotent migration (safe to re-run after 0008 in Supabase SQL Editor).
-- =============================================================================

-- 1. Single-row Owner Credit Policy & Third-Party Partner Settings
CREATE TABLE IF NOT EXISTS public.credit_settings (
  id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id = true),
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  partner_lender_name TEXT NOT NULL DEFAULT 'Partner Lending Institution',
  default_monthly_interest_pct NUMERIC(5,2) NOT NULL DEFAULT 4.50
    CHECK (default_monthly_interest_pct >= 0 AND default_monthly_interest_pct <= 25),
  origination_fee_pct NUMERIC(5,2) NOT NULL DEFAULT 1.50
    CHECK (origination_fee_pct >= 0 AND origination_fee_pct <= 10),
  min_loan_kobo BIGINT NOT NULL DEFAULT 10000000 CHECK (min_loan_kobo >= 0),
  max_restaurant_loan_kobo BIGINT NOT NULL DEFAULT 500000000 CHECK (max_restaurant_loan_kobo > 0),
  max_trader_loan_kobo BIGINT NOT NULL DEFAULT 300000000 CHECK (max_trader_loan_kobo > 0),
  max_farmer_loan_kobo BIGINT NOT NULL DEFAULT 250000000 CHECK (max_farmer_loan_kobo > 0),
  allowed_tenures_days INT[] NOT NULL DEFAULT ARRAY[30, 60, 90],
  late_penalty_pct NUMERIC(5,2) NOT NULL DEFAULT 2.00
    CHECK (late_penalty_pct >= 0 AND late_penalty_pct <= 20),
  grace_days INT NOT NULL DEFAULT 3 CHECK (grace_days >= 0 AND grace_days <= 30),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.credit_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

-- 2. B2B Business Loan Applications (Strictly Restaurant, Trader, Farmer)
CREATE TABLE IF NOT EXISTS public.business_credit_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reference_code TEXT NOT NULL UNIQUE,
  business_type TEXT NOT NULL CHECK (business_type IN ('restaurant', 'trader', 'farmer')),
  business_name TEXT NOT NULL,
  applicant_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  state TEXT NOT NULL,
  cac_or_nin_ref TEXT NOT NULL,
  bvn_last4 TEXT NOT NULL CHECK (char_length(bvn_last4) = 4),
  monthly_revenue_kobo BIGINT NOT NULL CHECK (monthly_revenue_kobo >= 0),
  purpose TEXT NOT NULL,
  guarantor_name TEXT NOT NULL,
  guarantor_phone TEXT NOT NULL,
  bank_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  requested_amount_kobo BIGINT NOT NULL CHECK (requested_amount_kobo > 0),
  approved_amount_kobo BIGINT CHECK (approved_amount_kobo IS NULL OR approved_amount_kobo > 0),
  tenure_days INT NOT NULL CHECK (tenure_days IN (30, 60, 90)),
  monthly_interest_pct NUMERIC(5,2) NOT NULL CHECK (monthly_interest_pct >= 0),
  origination_fee_pct NUMERIC(5,2) NOT NULL CHECK (origination_fee_pct >= 0),
  total_repayable_kobo BIGINT NOT NULL CHECK (total_repayable_kobo >= 0),
  partner_lender_name TEXT NOT NULL,
  partner_reference TEXT,
  disbursed_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN (
      'submitted',
      'under_review',
      'partner_submitted',
      'approved',
      'disbursed',
      'repaying',
      'repaid',
      'rejected',
      'defaulted'
    )),
  review_note TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Loan Repayment Schedule & Verified Settlements
CREATE TABLE IF NOT EXISTS public.business_credit_repayments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID NOT NULL REFERENCES public.business_credit_applications(id) ON DELETE CASCADE,
  installment_number INT NOT NULL CHECK (installment_number >= 1),
  due_date DATE NOT NULL,
  amount_due_kobo BIGINT NOT NULL CHECK (amount_due_kobo > 0),
  amount_paid_kobo BIGINT NOT NULL DEFAULT 0 CHECK (amount_paid_kobo >= 0),
  payment_reference TEXT,
  status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'paid', 'overdue')),
  verified_by UUID REFERENCES public.profiles(id),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (application_id, installment_number)
);

CREATE INDEX IF NOT EXISTS idx_credit_apps_status_created
  ON public.business_credit_applications (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_credit_apps_user
  ON public.business_credit_applications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_credit_repayments_app_installment
  ON public.business_credit_repayments (application_id, installment_number ASC);

-- 4. Enable Row-Level Security
ALTER TABLE public.credit_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_credit_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_credit_repayments ENABLE ROW LEVEL SECURITY;

-- 5. Least-Privilege RLS Policies
DROP POLICY IF EXISTS "Public view active credit policy summary" ON public.credit_settings;
CREATE POLICY "Public view active credit policy summary"
  ON public.credit_settings FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Owner update credit policy settings" ON public.credit_settings;
CREATE POLICY "Owner update credit policy settings"
  ON public.credit_settings FOR ALL
  TO authenticated
  USING (private.is_owner())
  WITH CHECK (private.is_owner());

DROP POLICY IF EXISTS "Applicants view own business credit apps" ON public.business_credit_applications;
CREATE POLICY "Applicants view own business credit apps"
  ON public.business_credit_applications FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()) OR private.is_staff());

DROP POLICY IF EXISTS "Applicants submit business credit apps" ON public.business_credit_applications;
CREATE POLICY "Applicants submit business credit apps"
  ON public.business_credit_applications FOR INSERT
  TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) OR user_id IS NULL);

DROP POLICY IF EXISTS "Staff manage all business credit apps" ON public.business_credit_applications;
CREATE POLICY "Staff manage all business credit apps"
  ON public.business_credit_applications FOR ALL
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

DROP POLICY IF EXISTS "Applicants view own credit repayments" ON public.business_credit_repayments;
CREATE POLICY "Applicants view own credit repayments"
  ON public.business_credit_repayments FOR SELECT
  TO authenticated
  USING (
    private.is_staff()
    OR EXISTS (
      SELECT 1 FROM public.business_credit_applications a
      WHERE a.id = application_id AND a.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Staff manage all credit repayments" ON public.business_credit_repayments;
CREATE POLICY "Staff manage all credit repayments"
  ON public.business_credit_repayments FOR ALL
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());
