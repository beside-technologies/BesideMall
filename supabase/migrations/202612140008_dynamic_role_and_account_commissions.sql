-- =============================================================================
-- BesideMall Migration 0008: Dynamic Role & Per-Account Commissions
-- Supports dynamic Owner defaults per role (Trader / Farmer / Restaurant) plus
-- approval-time and per-account commission overrides (never hardcoded).
-- Idempotent migration (safe to re-run after 0006 & 0007 in Supabase SQL Editor).
-- =============================================================================

-- 1. Role-level default commissions & B2B fee in platform_settings
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS default_farmer_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 6.00
    CHECK (default_farmer_commission_pct >= 0 AND default_farmer_commission_pct <= 50),
  ADD COLUMN IF NOT EXISTS default_trader_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 8.00
    CHECK (default_trader_commission_pct >= 0 AND default_trader_commission_pct <= 50),
  ADD COLUMN IF NOT EXISTS default_restaurant_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 3.00
    CHECK (default_restaurant_commission_pct >= 0 AND default_restaurant_commission_pct <= 50);

-- 2. Per-vendor (Farmer or Trader) commission override (NULL falls back to role default)
ALTER TABLE public.vendors
  ADD COLUMN IF NOT EXISTS commission_pct NUMERIC(5,2)
    CHECK (commission_pct >= 0 AND commission_pct <= 50);

-- 3. Per-restaurant (or B2B buyer) custom fee % override
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS b2b_commission_pct NUMERIC(5,2)
    CHECK (b2b_commission_pct >= 0 AND b2b_commission_pct <= 50);

-- 4. Approved commission captured at onboarding decision time
ALTER TABLE public.onboarding_applications
  ADD COLUMN IF NOT EXISTS approved_commission_pct NUMERIC(5,2)
    CHECK (approved_commission_pct >= 0 AND approved_commission_pct <= 50);
