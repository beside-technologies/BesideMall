-- =============================================================================
-- BesideMall Migration 0010: Financial-Grade Ledger Integrity, RPC Lockdown,
-- Maker-Checker Dual Approval, Anti-Fraud Velocity & NDPA Compliance
-- Idempotent migration (safe to re-run after 0009 in Supabase SQL Editor).
-- =============================================================================

-- 1. Unify staff_roles allowed values across SQL, Admin UI & Edge Functions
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
      'support_agent'
    )
  );

-- 2. LOCK DOWN PRIVILEGED RPCs (Close P0 Public Minting & Cron Abuse)
REVOKE ALL ON FUNCTION public.credit_wallet_ledger(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_wallet_ledger(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT)
  TO service_role;

REVOKE ALL ON FUNCTION public.release_expired_holds_and_plans()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_expired_holds_and_plans()
  TO service_role;

-- Harden wallet balance lookup so callers only see their own balance (or staff)
CREATE OR REPLACE FUNCTION public.get_wallet_balance_kobo(p_user_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_user_id IS DISTINCT FROM (SELECT auth.uid()) AND NOT (SELECT private.is_staff()) THEN
    RAISE EXCEPTION 'Unauthorized wallet balance lookup';
  END IF;

  RETURN (
    SELECT COALESCE(SUM(delta_kobo), 0)::BIGINT
    FROM public.wallet_ledger_entries
    WHERE user_id = p_user_id
  );
END;
$$;

-- Harden order creation so a user cannot create holds on behalf of another user
CREATE OR REPLACE FUNCTION public.create_order_with_stock_hold(
  p_buyer_user_id UUID,
  p_vendor_id UUID,
  p_order_mode TEXT,
  p_variant_id UUID,
  p_qty INT,
  p_delivery_zone_code TEXT,
  p_delivery_state TEXT,
  p_delivery_city TEXT,
  p_delivery_address TEXT,
  p_recipient_name TEXT DEFAULT NULL,
  p_recipient_phone TEXT DEFAULT NULL,
  p_gift_message TEXT DEFAULT NULL,
  p_include_gift_wrap BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_variant RECORD;
  v_zone RECORD;
  v_plat RECORD;
  v_inst RECORD;
  v_override RECORD;
  v_unit_price_kobo BIGINT;
  v_subtotal_kobo BIGINT;
  v_total_weight_grams BIGINT;
  v_extra_grams BIGINT;
  v_delivery_fee_kobo BIGINT;
  v_wrap_fee_kobo BIGINT := 0;
  v_total_kobo BIGINT;
  v_order_id UUID;
  v_order_number TEXT;
  v_pay_ref TEXT;
  v_hold_expires TIMESTAMPTZ;
  v_deposit_pct NUMERIC(5,2);
  v_window_days INT;
  v_grace_hours INT;
  v_deposit_kobo BIGINT;
  v_balance_kobo BIGINT;
  v_gift_code TEXT;
  v_pfm_code TEXT;
BEGIN
  IF p_buyer_user_id IS DISTINCT FROM (SELECT auth.uid()) AND NOT (SELECT private.is_staff()) THEN
    RAISE EXCEPTION 'Unauthorized: buyer user mismatch';
  END IF;

  IF p_qty < 1 THEN
    RAISE EXCEPTION 'Quantity must be at least 1';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_inst FROM public.installment_settings WHERE id = 1;
  SELECT * INTO v_zone FROM public.delivery_zones WHERE code = p_delivery_zone_code;

  SELECT pv.*, p.id AS p_id, p.title AS p_title, p.solo_price_kobo, p.group_price_kobo,
         p.is_perishable, p.allowed_zone_codes
  INTO v_variant
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  WHERE pv.id = p_variant_id
  FOR UPDATE OF pv;

  IF v_variant IS NULL THEN
    RAISE EXCEPTION 'Product variant not found';
  END IF;

  IF (v_variant.stock_qty - v_variant.reserved_qty) < p_qty THEN
    RAISE EXCEPTION 'Insufficient available stock';
  END IF;

  IF v_variant.is_perishable AND v_variant.allowed_zone_codes IS NOT NULL
     AND NOT (p_delivery_zone_code = ANY(v_variant.allowed_zone_codes)) THEN
    RAISE EXCEPTION 'Perishable item cannot ship to selected zone %', p_delivery_zone_code;
  END IF;

  v_unit_price_kobo := CASE
    WHEN p_order_mode = 'group_buy' AND v_variant.group_price_kobo IS NOT NULL
      THEN v_variant.group_price_kobo + v_variant.price_delta_kobo
    ELSE v_variant.solo_price_kobo + v_variant.price_delta_kobo
  END;

  v_subtotal_kobo := v_unit_price_kobo * p_qty;
  v_total_weight_grams := v_variant.weight_grams * p_qty;

  IF v_zone IS NULL OR (v_zone.base_fee_kobo = 0 AND v_zone.per_kg_fee_kobo = 0) THEN
    v_delivery_fee_kobo := 0;
  ELSE
    v_extra_grams := GREATEST(0, v_total_weight_grams - 2000);
    v_delivery_fee_kobo := v_zone.base_fee_kobo + ROUND((v_extra_grams * v_zone.per_kg_fee_kobo)::NUMERIC / 1000)::BIGINT;
  END IF;

  IF p_include_gift_wrap THEN
    v_wrap_fee_kobo := COALESCE(v_plat.gift_wrap_fee_kobo, 0);
  END IF;

  v_total_kobo := v_subtotal_kobo + v_delivery_fee_kobo + v_wrap_fee_kobo;
  v_order_number := 'BM-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8));
  v_pay_ref := 'BM-PAY-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));
  v_hold_expires := now() + (COALESCE(v_plat.stock_hold_minutes, 60) || ' minutes')::INTERVAL;

  INSERT INTO public.orders (
    order_number, buyer_user_id, vendor_id, order_mode, status,
    delivery_zone_code, delivery_state, delivery_city, delivery_address,
    recipient_name, recipient_phone, hide_prices_from_recipient,
    subtotal_kobo, delivery_fee_kobo, gift_wrap_fee_kobo, total_kobo,
    total_weight_grams, payment_reference
  )
  VALUES (
    v_order_number, p_buyer_user_id, p_vendor_id, p_order_mode, 'awaiting_payment',
    p_delivery_zone_code, p_delivery_state, p_delivery_city, p_delivery_address,
    p_recipient_name, p_recipient_phone,
    (p_order_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift')),
    v_subtotal_kobo, v_delivery_fee_kobo, v_wrap_fee_kobo, v_total_kobo,
    v_total_weight_grams, v_pay_ref
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.order_items (
    order_id, product_id, variant_id, title_snapshot, variant_label_snapshot,
    qty, weight_grams, unit_price_kobo, line_total_kobo
  )
  VALUES (
    v_order_id, v_variant.p_id, p_variant_id, v_variant.p_title, v_variant.label,
    p_qty, v_variant.weight_grams, v_unit_price_kobo, v_subtotal_kobo
  );

  UPDATE public.product_variants
  SET reserved_qty = reserved_qty + p_qty
  WHERE id = p_variant_id;

  INSERT INTO public.stock_holds (order_id, variant_id, qty, hold_type, status, expires_at)
  VALUES (v_order_id, p_variant_id, p_qty, 'checkout_soft', 'active', v_hold_expires);

  IF p_order_mode = 'lock_pay' THEN
    SELECT * INTO v_override FROM public.client_installment_overrides WHERE user_id = p_buyer_user_id;
    v_deposit_pct := COALESCE(v_override.custom_deposit_pct, v_inst.default_deposit_pct);
    v_window_days := COALESCE(v_override.custom_window_days, v_inst.default_window_max_days);
    v_grace_hours := COALESCE(v_override.custom_grace_hours, v_inst.default_grace_hours);

    v_deposit_kobo := ROUND((v_total_kobo * v_deposit_pct) / 100.0)::BIGINT;
    v_balance_kobo := v_total_kobo - v_deposit_kobo;

    INSERT INTO public.installment_plans (
      order_id, user_id, deposit_pct_applied, window_days_applied, grace_hours_applied,
      deposit_kobo, balance_kobo, balance_due_at, grace_expires_at
    )
    VALUES (
      v_order_id, p_buyer_user_id, v_deposit_pct, v_window_days, v_grace_hours,
      v_deposit_kobo, v_balance_kobo,
      now() + (v_window_days || ' days')::INTERVAL,
      now() + (v_window_days || ' days')::INTERVAL + (v_grace_hours || ' hours')::INTERVAL
    );
  END IF;

  IF p_order_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift') THEN
    v_gift_code := 'BM-GIFT-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 12));
    INSERT INTO public.gift_drops (
      gift_code, order_id, sender_user_id, mode, sender_display_name,
      recipient_name, recipient_phone, gift_message, hide_prices,
      claim_status, expires_at
    )
    VALUES (
      v_gift_code, v_order_id, p_buyer_user_id,
      CASE WHEN p_order_mode = 'gift_direct' THEN 'direct'
           WHEN p_order_mode = 'chip_in_gift' THEN 'chip_in'
           ELSE 'surprise_claim' END,
      COALESCE((SELECT full_name FROM public.profiles WHERE id = p_buyer_user_id), 'A Friend'),
      p_recipient_name, p_recipient_phone, p_gift_message, true,
      CASE WHEN p_order_mode = 'gift_direct' THEN 'direct_ready' ELSE 'unclaimed' END,
      now() + (COALESCE(v_plat.gift_claim_expiry_days, 14) || ' days')::INTERVAL
    );
  END IF;

  IF p_order_mode = 'pay_for_me' THEN
    v_pfm_code := 'BM-PFM-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 12));
    INSERT INTO public.pay_for_me_links (share_code, requester_user_id, order_id, expires_at)
    VALUES (v_pfm_code, p_buyer_user_id, v_order_id, v_hold_expires);
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'payment_reference', v_pay_ref,
    'total_kobo', v_total_kobo,
    'total_weight_grams', v_total_weight_grams,
    'gift_code', v_gift_code,
    'pay_for_me_code', v_pfm_code
  );
END;
$$;

-- Fix verify_payment_proof so both finance_controller and finance_admin work cleanly
CREATE OR REPLACE FUNCTION public.verify_payment_proof(
  p_proof_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_proof RECORD;
  v_order RECORD;
  v_plan RECORD;
  v_new_paid BIGINT;
  v_next_status TEXT;
BEGIN
  IF NOT (
    (SELECT private.is_owner())
    OR (SELECT private.has_staff_role('finance_controller'))
    OR (SELECT private.has_staff_role('finance_admin'))
  ) THEN
    RAISE EXCEPTION 'Only Owner or Finance role can verify payment proofs';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT * INTO v_proof FROM public.payment_proofs WHERE id = p_proof_id FOR UPDATE;
  IF v_proof IS NULL THEN RAISE EXCEPTION 'Payment proof not found'; END IF;
  IF v_proof.status <> 'pending' THEN RAISE EXCEPTION 'Payment proof already reviewed'; END IF;

  UPDATE public.payment_proofs
  SET status = p_decision,
      reviewed_by = (SELECT auth.uid()),
      review_note = p_note,
      reviewed_at = now()
  WHERE id = p_proof_id;

  SELECT * INTO v_order FROM public.orders WHERE id = v_proof.order_id FOR UPDATE;

  IF p_decision = 'approved' THEN
    v_new_paid := v_order.paid_kobo + v_proof.amount_kobo;

    IF v_order.order_mode = 'lock_pay' THEN
      SELECT * INTO v_plan FROM public.installment_plans WHERE order_id = v_order.id FOR UPDATE;
      IF v_new_paid >= v_order.total_kobo THEN
        UPDATE public.installment_plans SET status = 'completed', balance_paid_at = now(), updated_at = now() WHERE id = v_plan.id;
        UPDATE public.stock_holds SET status = 'consumed' WHERE order_id = v_order.id AND status = 'active';
        v_next_status := 'ready_for_prep';
      ELSE
        UPDATE public.installment_plans SET status = 'deposit_paid', deposit_verified_at = now(), updated_at = now() WHERE id = v_plan.id;
        UPDATE public.stock_holds SET hold_type = 'installment_reserved', expires_at = v_plan.grace_expires_at WHERE order_id = v_order.id AND status = 'active';
        v_next_status := 'deposit_paid';
      END IF;
    ELSE
      UPDATE public.stock_holds SET status = 'consumed' WHERE order_id = v_order.id AND status = 'active';
      v_next_status := CASE WHEN v_order.order_mode = 'group_buy' THEN 'pool_waiting' ELSE 'ready_for_prep' END;
    END IF;

    UPDATE public.orders
    SET paid_kobo = v_new_paid,
        status = v_next_status,
        updated_at = now()
    WHERE id = v_order.id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES ((SELECT auth.uid()), 'verify_payment_proof_' || p_decision, 'payment_proof', p_proof_id::TEXT, p_note);

  RETURN jsonb_build_object('proof_id', p_proof_id, 'decision', p_decision, 'order_id', v_order.id);
END;
$$;

-- 3. BANK-GRADE APPEND-ONLY LEDGER INTEGRITY & AUDIT IMMUTABILITY TRIGGERS
CREATE OR REPLACE FUNCTION private.verify_wallet_ledger_integrity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_prev_balance BIGINT;
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = NEW.user_id FOR UPDATE;

  SELECT COALESCE(SUM(delta_kobo), 0)::BIGINT INTO v_prev_balance
  FROM public.wallet_ledger_entries
  WHERE user_id = NEW.user_id;

  IF NEW.delta_kobo = 0 THEN
    RAISE EXCEPTION 'Ledger entry delta_kobo cannot be zero';
  END IF;

  IF NEW.balance_after_kobo IS DISTINCT FROM (v_prev_balance + NEW.delta_kobo) THEN
    RAISE EXCEPTION 'Ledger balance mismatch: expected %, got %', (v_prev_balance + NEW.delta_kobo), NEW.balance_after_kobo;
  END IF;

  IF NEW.balance_after_kobo < 0 THEN
    RAISE EXCEPTION 'Insufficient balance: ledger balance cannot become negative';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_wallet_ledger_verify_insert ON public.wallet_ledger_entries;
CREATE TRIGGER trg_wallet_ledger_verify_insert
  BEFORE INSERT ON public.wallet_ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION private.verify_wallet_ledger_integrity();

CREATE OR REPLACE FUNCTION private.prevent_immutable_row_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'Immutable financial or audit record cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS trg_wallet_ledger_immutable ON public.wallet_ledger_entries;
CREATE TRIGGER trg_wallet_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.wallet_ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION private.prevent_immutable_row_mutation();

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION private.prevent_immutable_row_mutation();

-- 4. ANTI-FRAUD: STOCK-HOLD VELOCITY LIMIT + UNIQUE NIP BANK SESSION ID
CREATE OR REPLACE FUNCTION private.enforce_stock_hold_velocity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_buyer_id UUID;
  v_active_soft_holds INT;
BEGIN
  SELECT buyer_user_id INTO v_buyer_id
  FROM public.orders
  WHERE id = NEW.order_id;

  IF v_buyer_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*) INTO v_active_soft_holds
  FROM public.stock_holds sh
  JOIN public.orders o ON o.id = sh.order_id
  WHERE o.buyer_user_id = v_buyer_id
    AND sh.hold_type = 'checkout_soft'
    AND sh.status = 'active';

  IF NEW.hold_type = 'checkout_soft' AND v_active_soft_holds >= 3 THEN
    RAISE EXCEPTION 'Active unpaid checkout hold limit reached (max 3 concurrent unpaid holds)';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stock_holds_velocity ON public.stock_holds;
CREATE TRIGGER trg_stock_holds_velocity
  BEFORE INSERT ON public.stock_holds
  FOR EACH ROW
  EXECUTE FUNCTION private.enforce_stock_hold_velocity();

ALTER TABLE public.payment_proofs
  ADD COLUMN IF NOT EXISTS bank_session_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_proofs_unique_session_id
  ON public.payment_proofs (upper(trim(bank_session_id)))
  WHERE bank_session_id IS NOT NULL AND status <> 'rejected';

-- 5. MAKER-CHECKER DUAL APPROVAL TABLE
CREATE TABLE IF NOT EXISTS public.maker_checker_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action_type TEXT NOT NULL CHECK (
    action_type IN (
      'bank_account_change',
      'credit_disbursement',
      'high_value_refund',
      'commission_override',
      'manual_ledger_credit'
    )
  ),
  entity_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  maker_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  checker_user_id UUID REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'pending_second_approval'
    CHECK (status IN ('pending_second_approval', 'approved', 'rejected', 'expired')),
  checker_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  CONSTRAINT chk_distinct_maker_checker CHECK (
    checker_user_id IS NULL OR checker_user_id <> maker_user_id
  )
);

CREATE INDEX IF NOT EXISTS idx_maker_checker_status_created
  ON public.maker_checker_approvals (status, created_at DESC);

ALTER TABLE public.maker_checker_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Staff manage maker checker queue" ON public.maker_checker_approvals;
CREATE POLICY "Staff manage maker checker queue"
  ON public.maker_checker_approvals FOR ALL
  TO authenticated
  USING (private.is_staff())
  WITH CHECK (private.is_staff());

-- 6. NDPA CONSENT & PARTNER KYC VERIFICATION COLUMNS
ALTER TABLE public.business_credit_applications
  ADD COLUMN IF NOT EXISTS ndpa_consent_accepted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ndpa_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS nuban_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guarantor_otp_verified BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.onboarding_applications
  ADD COLUMN IF NOT EXISTS ndpa_consent_accepted BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ndpa_consent_at TIMESTAMPTZ;
