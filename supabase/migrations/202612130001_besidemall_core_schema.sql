-- =============================================================================
-- BesideMall Migration 0001: Core Multi-Category Social Commerce Schema
-- Zero-hardcode settings, integer kobo (BIGINT) money, 3-axis pools, Lock & Pay,
-- Gift Drop, Vendor 4-Factor Scorecard, Delivery Agent 5-Factor Scorecard & Queries.
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. IDENTITY, RBAC & OWNER-CONTROLLED DYNAMIC SETTINGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT,
  phone TEXT,
  default_state TEXT,
  default_city TEXT,
  default_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  mfa_enforced BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.staff_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.staff(user_id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (
    role IN ('owner', 'ops_manager', 'finance_controller', 'vendor_manager', 'support_agent')
  ),
  assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

-- Owner-only global platform settings (zero hardcoded thresholds, fees, or timers)
CREATE TABLE IF NOT EXISTS public.platform_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  default_vendor_commission_pct NUMERIC(5,2) NOT NULL DEFAULT 8.00 CHECK (default_vendor_commission_pct >= 0 AND default_vendor_commission_pct <= 50),
  gift_wrap_fee_kobo BIGINT NOT NULL DEFAULT 150000 CHECK (gift_wrap_fee_kobo >= 0),
  pool_captain_reward_type TEXT NOT NULL DEFAULT 'percent' CHECK (pool_captain_reward_type IN ('percent', 'flat_kobo', 'disabled')),
  pool_captain_reward_value NUMERIC(10,2) NOT NULL DEFAULT 2.00 CHECK (pool_captain_reward_value >= 0),
  escrow_inspection_hours INT NOT NULL DEFAULT 24 CHECK (escrow_inspection_hours >= 1 AND escrow_inspection_hours <= 168),
  non_perishable_return_window_days INT NOT NULL DEFAULT 7 CHECK (non_perishable_return_window_days >= 0 AND non_perishable_return_window_days <= 30),
  perishable_photo_dispute_hours INT NOT NULL DEFAULT 6 CHECK (perishable_photo_dispute_hours >= 1 AND perishable_photo_dispute_hours <= 48),
  default_return_shipping_payer TEXT NOT NULL DEFAULT 'vendor' CHECK (default_return_shipping_payer IN ('vendor', 'customer', 'rider', 'platform', 'split')),
  wave1_rider_min_score NUMERIC(3,2) NOT NULL DEFAULT 4.20 CHECK (wave1_rider_min_score >= 1.00 AND wave1_rider_min_score <= 5.00),
  wave1_duration_mins INT NOT NULL DEFAULT 5 CHECK (wave1_duration_mins >= 1 AND wave1_duration_mins <= 60),
  ops_escalation_timeout_mins INT NOT NULL DEFAULT 15 CHECK (ops_escalation_timeout_mins >= 2 AND ops_escalation_timeout_mins <= 120),
  gift_ready_min_score NUMERIC(3,2) NOT NULL DEFAULT 4.20 CHECK (gift_ready_min_score >= 1.00 AND gift_ready_min_score <= 5.00),
  vendor_warning_score NUMERIC(3,2) NOT NULL DEFAULT 3.50 CHECK (vendor_warning_score >= 1.00 AND vendor_warning_score <= 5.00),
  vendor_suspend_score NUMERIC(3,2) NOT NULL DEFAULT 3.00 CHECK (vendor_suspend_score >= 1.00 AND vendor_suspend_score <= 5.00),
  rider_query_response_hours INT NOT NULL DEFAULT 24 CHECK (rider_query_response_hours >= 1 AND rider_query_response_hours <= 168),
  rider_strike_limit INT NOT NULL DEFAULT 3 CHECK (rider_strike_limit >= 1 AND rider_strike_limit <= 20),
  rider_strike_window_days INT NOT NULL DEFAULT 30 CHECK (rider_strike_window_days >= 1 AND rider_strike_window_days <= 365),
  gift_claim_expiry_days INT NOT NULL DEFAULT 14 CHECK (gift_claim_expiry_days >= 1 AND gift_claim_expiry_days <= 90),
  stock_hold_minutes INT NOT NULL DEFAULT 60 CHECK (stock_hold_minutes >= 10 AND stock_hold_minutes <= 240),
  extra_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Owner-only Lock & Pay global defaults (zero hardcoded 50% or 7-10 days)
CREATE TABLE IF NOT EXISTS public.installment_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  default_deposit_pct NUMERIC(5,2) NOT NULL DEFAULT 50.00 CHECK (default_deposit_pct > 0 AND default_deposit_pct < 100),
  default_window_min_days INT NOT NULL DEFAULT 7 CHECK (default_window_min_days >= 1 AND default_window_min_days <= 90),
  default_window_max_days INT NOT NULL DEFAULT 10 CHECK (default_window_max_days >= default_window_min_days AND default_window_max_days <= 180),
  default_grace_hours INT NOT NULL DEFAULT 24 CHECK (default_grace_hours >= 0 AND default_grace_hours <= 168),
  min_order_amount_kobo BIGINT NOT NULL DEFAULT 1000000 CHECK (min_order_amount_kobo >= 0),
  reminder_offsets_days JSONB NOT NULL DEFAULT '[5, 7, 10]'::jsonb,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Per-client custom Lock & Pay overrides
CREATE TABLE IF NOT EXISTS public.client_installment_overrides (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  custom_deposit_pct NUMERIC(5,2) CHECK (custom_deposit_pct > 0 AND custom_deposit_pct < 100),
  custom_window_days INT CHECK (custom_window_days >= 1 AND custom_window_days <= 180),
  custom_grace_hours INT CHECK (custom_grace_hours >= 0 AND custom_grace_hours <= 168),
  notes TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_state JSONB,
  after_state JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. CATALOG, NATIONWIDE ZONES & VENDORS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.delivery_zones (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  states TEXT[] NOT NULL,
  base_fee_kobo BIGINT NOT NULL CHECK (base_fee_kobo >= 0),
  per_kg_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (per_kg_fee_kobo >= 0),
  eta_min_days INT NOT NULL DEFAULT 1 CHECK (eta_min_days >= 0),
  eta_max_days INT NOT NULL DEFAULT 3 CHECK (eta_max_days >= eta_min_days),
  supports_perishables BOOLEAN NOT NULL DEFAULT false,
  is_hub_pickup BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  commission_override_pct NUMERIC(5,2) CHECK (commission_override_pct >= 0 AND commission_override_pct <= 50),
  is_perishable_default BOOLEAN NOT NULL DEFAULT false,
  sort_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  business_name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  contact_phone TEXT NOT NULL,
  pickup_state TEXT NOT NULL,
  pickup_city TEXT NOT NULL,
  pickup_address TEXT NOT NULL,
  hub_zone_code TEXT REFERENCES public.delivery_zones(code),
  settlement_bank_name TEXT,
  settlement_account_number TEXT,
  settlement_account_name TEXT,
  kyb_doc_path TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'active', 'warning', 'suspended')),
  is_gift_certified BOOLEAN NOT NULL DEFAULT false,
  overall_score NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  neatness_avg NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  timeliness_avg NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  packaging_avg NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  quality_avg NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  rating_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.categories(id) ON DELETE RESTRICT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  solo_price_kobo BIGINT NOT NULL CHECK (solo_price_kobo > 0),
  group_price_kobo BIGINT CHECK (group_price_kobo > 0 AND group_price_kobo < solo_price_kobo),
  group_target_slots INT NOT NULL DEFAULT 3 CHECK (group_target_slots >= 2 AND group_target_slots <= 20),
  pool_duration_hours INT NOT NULL DEFAULT 48 CHECK (pool_duration_hours >= 6 AND pool_duration_hours <= 336),
  allow_lock_pay BOOLEAN NOT NULL DEFAULT true,
  allow_gift_drop BOOLEAN NOT NULL DEFAULT true,
  is_perishable BOOLEAN NOT NULL DEFAULT false,
  allowed_zone_codes TEXT[] DEFAULT NULL,
  weight_grams INT NOT NULL DEFAULT 1000 CHECK (weight_grams > 0),
  image_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  moderation_status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (moderation_status IN ('pending_approval', 'active', 'rejected', 'archived')),
  is_published BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  sku TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  price_delta_kobo BIGINT NOT NULL DEFAULT 0,
  stock_qty INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  reserved_qty INT NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. CORPORATE BANK ACCOUNTS, ORDERS, HOLDS, PAYMENTS & WALLET
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bank_name TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  instructions TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  buyer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  order_mode TEXT NOT NULL CHECK (order_mode IN ('solo', 'group_buy', 'lock_pay', 'gift_direct', 'gift_claim', 'chip_in_gift', 'pay_for_me')),
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (
    status IN (
      'awaiting_payment', 'awaiting_verification', 'deposit_paid', 'pool_waiting',
      'ready_for_prep', 'ready_for_pickup', 'rider_assigned', 'in_transit',
      'delivered', 'completed', 'disputed', 'cancelled', 'refunded_wallet'
    )
  ),
  delivery_zone_code TEXT REFERENCES public.delivery_zones(code),
  delivery_state TEXT,
  delivery_city TEXT,
  delivery_address TEXT,
  recipient_name TEXT,
  recipient_phone TEXT,
  hide_prices_from_recipient BOOLEAN NOT NULL DEFAULT false,
  subtotal_kobo BIGINT NOT NULL CHECK (subtotal_kobo >= 0),
  delivery_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (delivery_fee_kobo >= 0),
  gift_wrap_fee_kobo BIGINT NOT NULL DEFAULT 0 CHECK (gift_wrap_fee_kobo >= 0),
  total_kobo BIGINT NOT NULL CHECK (total_kobo >= 0),
  paid_kobo BIGINT NOT NULL DEFAULT 0 CHECK (paid_kobo >= 0),
  payment_provider TEXT NOT NULL DEFAULT 'bank_transfer' CHECK (payment_provider IN ('bank_transfer', 'wallet', 'mixed', 'paystack', 'flutterwave')),
  payment_reference TEXT NOT NULL UNIQUE,
  escrow_status TEXT NOT NULL DEFAULT 'held' CHECK (escrow_status IN ('none', 'held', 'frozen_dispute', 'released', 'refunded')),
  escrow_release_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  title_snapshot TEXT NOT NULL,
  variant_label_snapshot TEXT NOT NULL,
  qty INT NOT NULL CHECK (qty >= 1),
  unit_price_kobo BIGINT NOT NULL CHECK (unit_price_kobo >= 0),
  line_total_kobo BIGINT NOT NULL CHECK (line_total_kobo >= 0)
);

CREATE TABLE IF NOT EXISTS public.stock_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE CASCADE,
  qty INT NOT NULL CHECK (qty >= 1),
  hold_type TEXT NOT NULL DEFAULT 'checkout_soft' CHECK (hold_type IN ('checkout_soft', 'installment_reserved')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'consumed', 'released', 'expired')),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.payment_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  payer_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  bank_account_id UUID REFERENCES public.bank_accounts(id) ON DELETE SET NULL,
  payment_stage TEXT NOT NULL DEFAULT 'full' CHECK (payment_stage IN ('full', 'deposit', 'balance', 'pool_topup')),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo > 0),
  sender_name TEXT NOT NULL,
  sender_bank TEXT NOT NULL,
  receipt_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  idempotency_key TEXT NOT NULL UNIQUE,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN (
      'lock_pay_conversion', 'pool_expiry_refund', 'gift_expiry_refund',
      'captain_reward', 'dispute_refund', 'order_debit', 'admin_adjustment'
    )
  ),
  delta_kobo BIGINT NOT NULL CHECK (delta_kobo <> 0),
  balance_after_kobo BIGINT NOT NULL CHECK (balance_after_kobo >= 0),
  reference_id TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 4. THREE SIGNATURE ENGINES (BUY TOGETHER, LOCK & PAY, GIFT DROP, PAY FOR ME)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.group_buy_pools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_code TEXT NOT NULL UNIQUE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  creator_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  pool_type TEXT NOT NULL DEFAULT 'standard' CHECK (pool_type IN ('standard', 'chip_in_gift')),
  billing_mode TEXT NOT NULL DEFAULT 'split_pay' CHECK (billing_mode IN ('split_pay', 'creator_pays_all')),
  selection_mode TEXT NOT NULL DEFAULT 'creator_locked' CHECK (selection_mode IN ('creator_locked', 'member_choice')),
  delivery_mode TEXT NOT NULL DEFAULT 'individual_addresses' CHECK (delivery_mode IN ('single_drop', 'individual_addresses')),
  locked_variant_id UUID REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  shared_drop_zone_code TEXT REFERENCES public.delivery_zones(code),
  shared_drop_address TEXT,
  target_slots INT NOT NULL CHECK (target_slots >= 2 AND target_slots <= 20),
  filled_slots INT NOT NULL DEFAULT 0 CHECK (filled_slots >= 0 AND filled_slots <= target_slots),
  unit_price_snapshot_kobo BIGINT NOT NULL CHECK (unit_price_snapshot_kobo > 0),
  gift_recipient_name TEXT,
  gift_recipient_phone TEXT,
  gift_group_message TEXT,
  is_public BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'expired', 'fulfilled_by_admin', 'cancelled')),
  expires_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.group_buy_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pool_id UUID NOT NULL REFERENCES public.group_buy_pools(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  chosen_variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  delivery_zone_code TEXT REFERENCES public.delivery_zones(code),
  delivery_address TEXT,
  shipping_share_kobo BIGINT NOT NULL DEFAULT 0 CHECK (shipping_share_kobo >= 0),
  card_signature_note TEXT,
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'refunded_wallet', 'topped_up_solo')),
  expiry_choice TEXT CHECK (expiry_choice IN ('wallet_credit', 'topup_solo', 'admin_fulfilled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.installment_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  deposit_pct_applied NUMERIC(5,2) NOT NULL,
  window_days_applied INT NOT NULL,
  grace_hours_applied INT NOT NULL,
  deposit_kobo BIGINT NOT NULL CHECK (deposit_kobo > 0),
  balance_kobo BIGINT NOT NULL CHECK (balance_kobo >= 0),
  deposit_verified_at TIMESTAMPTZ,
  balance_due_at TIMESTAMPTZ NOT NULL,
  grace_expires_at TIMESTAMPTZ NOT NULL,
  balance_paid_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'awaiting_deposit' CHECK (
    status IN ('awaiting_deposit', 'deposit_paid', 'completed', 'converted_wallet', 'cancelled')
  ),
  extended_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  extension_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.gift_drops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_code TEXT NOT NULL UNIQUE,
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  mode TEXT NOT NULL CHECK (mode IN ('direct', 'surprise_claim', 'chip_in')),
  sender_display_name TEXT NOT NULL,
  is_anonymous BOOLEAN NOT NULL DEFAULT false,
  recipient_name TEXT,
  recipient_phone TEXT,
  recipient_email TEXT,
  gift_message TEXT,
  hide_prices BOOLEAN NOT NULL DEFAULT true,
  allow_variant_choice BOOLEAN NOT NULL DEFAULT false,
  claim_status TEXT NOT NULL DEFAULT 'unclaimed' CHECK (claim_status IN ('direct_ready', 'unclaimed', 'claimed', 'expired', 'refunded_wallet')),
  claimed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pay_for_me_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  share_code TEXT NOT NULL UNIQUE,
  requester_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  requester_note TEXT,
  paid_by_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'expired', 'cancelled')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 5. VENDOR PRE-DISPATCH, 4-FACTOR SCORECARD, RIDERS, HANDOFF CHAT & QUERIES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pre_dispatch_proofs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  photo_path TEXT NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vendor_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  rater_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  neatness_score NUMERIC(2,1) NOT NULL CHECK (neatness_score >= 1.0 AND neatness_score <= 5.0),
  timeliness_score NUMERIC(2,1) NOT NULL CHECK (timeliness_score >= 1.0 AND timeliness_score <= 5.0),
  packaging_score NUMERIC(2,1) NOT NULL CHECK (packaging_score >= 1.0 AND packaging_score <= 5.0),
  quality_score NUMERIC(2,1) NOT NULL CHECK (quality_score >= 1.0 AND quality_score <= 5.0),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_agents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  agent_type TEXT NOT NULL CHECK (agent_type IN ('in_house_rider', 'freelance_rider', 'courier_partner')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('bike', 'car', 'van', 'interstate_bus')),
  plate_number TEXT,
  assigned_zone_codes TEXT[] NOT NULL DEFAULT '{}'::text[],
  guarantor_name TEXT,
  guarantor_phone TEXT,
  kyb_doc_path TEXT,
  settlement_bank_name TEXT,
  settlement_account_number TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('pending_review', 'active', 'paused_strikes', 'suspended', 'blacklisted')),
  is_available BOOLEAN NOT NULL DEFAULT true,
  is_gift_eligible BOOLEAN NOT NULL DEFAULT false,
  overall_score NUMERIC(3,2) NOT NULL DEFAULT 5.00,
  on_time_rate_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  pod_compliance_pct NUMERIC(5,2) NOT NULL DEFAULT 100.00,
  active_strikes INT NOT NULL DEFAULT 0,
  rating_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  agent_id UUID REFERENCES public.delivery_agents(id) ON DELETE SET NULL,
  dispatch_mode TEXT NOT NULL DEFAULT 'auto_wave_1' CHECK (dispatch_mode IN ('auto_wave_1', 'auto_wave_2', 'admin_manual', 'ops_escalated')),
  status TEXT NOT NULL DEFAULT 'broadcasting' CHECK (
    status IN ('broadcasting', 'accepted', 'en_route_pickup', 'picked_up', 'in_transit', 'delivered', 'failed')
  ),
  pickup_handover_code CHAR(4) NOT NULL,
  delivery_pin CHAR(4) NOT NULL,
  pickup_condition TEXT CHECK (pickup_condition IN ('intact', 'minor_issue')),
  pod_photo_path TEXT,
  broadcast_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  wave2_starts_at TIMESTAMPTZ,
  ops_escalate_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  picked_up_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_handoff_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('vendor', 'rider', 'ops')),
  body TEXT NOT NULL CHECK (char_length(body) > 0 AND char_length(body) <= 1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_agent_ratings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.delivery_agents(id) ON DELETE CASCADE,
  rater_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  timeliness_score NUMERIC(2,1) NOT NULL CHECK (timeliness_score >= 1.0 AND timeliness_score <= 5.0),
  handling_score NUMERIC(2,1) NOT NULL CHECK (handling_score >= 1.0 AND handling_score <= 5.0),
  etiquette_score NUMERIC(2,1) NOT NULL CHECK (etiquette_score >= 1.0 AND etiquette_score <= 5.0),
  pod_compliance_score NUMERIC(2,1) NOT NULL CHECK (pod_compliance_score >= 1.0 AND pod_compliance_score <= 5.0),
  completion_score NUMERIC(2,1) NOT NULL CHECK (completion_score >= 1.0 AND completion_score <= 5.0),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_agent_queries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES public.delivery_agents(id) ON DELETE CASCADE,
  order_id UUID REFERENCES public.orders(id) ON DELETE SET NULL,
  category TEXT NOT NULL CHECK (
    category IN (
      'late_delivery', 'damaged_in_transit', 'unprofessional_conduct',
      'gift_privacy_breach', 'missing_pod', 'unauthorized_fee_demand', 'pickup_no_show'
    )
  ),
  source TEXT NOT NULL DEFAULT 'ops_manual' CHECK (source IN ('ops_manual', 'auto_system')),
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'agent_responded', 'resolved')),
  agent_response TEXT,
  agent_evidence_path TEXT,
  response_due_at TIMESTAMPTZ,
  verdict TEXT CHECK (verdict IN ('cleared', 'warning_strike', 'fine_deducted', 'suspended', 'blacklisted')),
  fine_kobo BIGINT NOT NULL DEFAULT 0 CHECK (fine_kobo >= 0),
  issued_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  adjudicated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  opened_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL,
  evidence_paths JSONB NOT NULL DEFAULT '[]'::jsonb,
  fault_party TEXT CHECK (fault_party IN ('vendor', 'rider', 'customer', 'platform', 'split')),
  return_shipping_payer TEXT NOT NULL DEFAULT 'vendor' CHECK (
    return_shipping_payer IN ('vendor', 'customer', 'rider', 'platform', 'split')
  ),
  return_shipping_kobo BIGINT NOT NULL DEFAULT 0 CHECK (return_shipping_kobo >= 0),
  refund_kobo BIGINT NOT NULL DEFAULT 0 CHECK (refund_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'resolved_refund', 'resolved_released', 'closed')),
  resolution_note TEXT,
  resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.vendor_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
  gross_kobo BIGINT NOT NULL CHECK (gross_kobo >= 0),
  commission_kobo BIGINT NOT NULL CHECK (commission_kobo >= 0),
  deductions_kobo BIGINT NOT NULL DEFAULT 0 CHECK (deductions_kobo >= 0),
  net_kobo BIGINT NOT NULL CHECK (net_kobo >= 0),
  payout_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid')),
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.delivery_agent_payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES public.delivery_agents(id) ON DELETE RESTRICT,
  gross_kobo BIGINT NOT NULL CHECK (gross_kobo >= 0),
  fines_deducted_kobo BIGINT NOT NULL DEFAULT 0 CHECK (fines_deducted_kobo >= 0),
  net_kobo BIGINT NOT NULL CHECK (net_kobo >= 0),
  payout_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid')),
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 6. PERFORMANCE & INTEGRITY INDEXES
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_vendor_pub ON public.products (vendor_id, is_published, moderation_status);
CREATE INDEX IF NOT EXISTS idx_products_category ON public.products (category_id, is_published);
CREATE INDEX IF NOT EXISTS idx_variants_product ON public.product_variants (product_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON public.orders (buyer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_vendor_status ON public.orders (vendor_id, status);
CREATE INDEX IF NOT EXISTS idx_stock_holds_active_exp ON public.stock_holds (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_payment_proofs_status ON public.payment_proofs (status, created_at);
CREATE INDEX IF NOT EXISTS idx_wallet_user_created ON public.wallet_ledger_entries (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_group_pools_open ON public.group_buy_pools (status, expires_at, product_id);
CREATE INDEX IF NOT EXISTS idx_installments_due ON public.installment_plans (status, grace_expires_at);
CREATE INDEX IF NOT EXISTS idx_gift_drops_status_exp ON public.gift_drops (claim_status, expires_at);
CREATE INDEX IF NOT EXISTS idx_assignments_status ON public.delivery_assignments (status, ops_escalate_at);
CREATE INDEX IF NOT EXISTS idx_handoff_msgs_order ON public.order_handoff_messages (order_id, created_at);
CREATE INDEX IF NOT EXISTS idx_agent_queries_status ON public.delivery_agent_queries (agent_id, status, created_at DESC);
