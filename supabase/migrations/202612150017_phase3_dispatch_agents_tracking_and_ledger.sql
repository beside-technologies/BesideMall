-- =============================================================================
-- BesideMall Migration 0017: Phase 3 — Admin-Only Delivery Agents, Dispatch
-- Offers, Ordered Handoff & Live Tracking, Double-Entry Financial Ledger,
-- Escrow Release & Vendor/Rider Payouts
-- Idempotent migration (runs cleanly on top of migrations 0001-0016).
-- =============================================================================

-- 1. RIDER PAY FORMULA & GEOFENCE SETTINGS
ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS rider_base_pay_kobo BIGINT NOT NULL DEFAULT 150000 CHECK (rider_base_pay_kobo >= 0),
  ADD COLUMN IF NOT EXISTS rider_per_kg_pay_kobo BIGINT NOT NULL DEFAULT 25000 CHECK (rider_per_kg_pay_kobo >= 0),
  ADD COLUMN IF NOT EXISTS delivery_geofence_meters INT NOT NULL DEFAULT 250 CHECK (delivery_geofence_meters >= 20 AND delivery_geofence_meters <= 5000);

-- 2. ADMIN-ONLY DELIVERY AGENT GUARD TRIGGER (No self-signup or privilege elevation)
CREATE OR REPLACE FUNCTION private.guard_delivery_agent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT private.is_privileged_db_role())
     OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Forbidden: Delivery Agents can only be created by Owner or Ops Manager';
  END IF;

  -- Non-staff (the agent themselves) can ONLY toggle availability or update KYC/contact fields — never status/zone/vehicle/strikes
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.agent_type IS DISTINCT FROM OLD.agent_type
     OR NEW.vehicle_type IS DISTINCT FROM OLD.vehicle_type
     OR NEW.assigned_zone_codes IS DISTINCT FROM OLD.assigned_zone_codes
     OR NEW.is_gift_eligible IS DISTINCT FROM OLD.is_gift_eligible
     OR NEW.active_strikes IS DISTINCT FROM OLD.active_strikes
     OR NEW.overall_score IS DISTINCT FROM OLD.overall_score THEN
    RAISE EXCEPTION 'Forbidden: Only Operations staff can modify agent status, vehicle, zone, gift eligibility, or strikes';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_delivery_agent_mutation ON public.delivery_agents;
CREATE TRIGGER trg_guard_delivery_agent_mutation
  BEFORE INSERT OR UPDATE ON public.delivery_agents
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_delivery_agent_mutation();

REVOKE INSERT ON public.delivery_agents FROM anon, authenticated;
REVOKE DELETE ON public.delivery_agents FROM anon, authenticated;

-- 3. DISPATCH OFFERS, LIVE LOCATION PINGS & ASSIGNMENT TRACKING COLUMNS
ALTER TABLE public.delivery_assignments
  ADD COLUMN IF NOT EXISTS arrived_pickup_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS arrived_drop_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS last_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS last_ping_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS trip_pay_kobo BIGINT NOT NULL DEFAULT 0 CHECK (trip_pay_kobo >= 0),
  ADD COLUMN IF NOT EXISTS override_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.dispatch_offers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.delivery_agents(id) ON DELETE CASCADE,
  wave INT NOT NULL DEFAULT 1 CHECK (wave >= 1 AND wave <= 3),
  offered_pay_kobo BIGINT NOT NULL CHECK (offered_pay_kobo >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'superseded')),
  expires_at TIMESTAMPTZ NOT NULL,
  responded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dispatch_offers_agent_pending
  ON public.dispatch_offers (agent_id, status, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_dispatch_offers_assignment
  ON public.dispatch_offers (assignment_id, status);

CREATE TABLE IF NOT EXISTS public.delivery_location_pings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id UUID NOT NULL REFERENCES public.delivery_assignments(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.delivery_agents(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL CHECK (lat >= -90 AND lat <= 90),
  lng DOUBLE PRECISION NOT NULL CHECK (lng >= -180 AND lng <= 180),
  accuracy_m NUMERIC(8,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_location_pings_order_recent
  ON public.delivery_location_pings (order_id, created_at DESC);

ALTER TABLE public.dispatch_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_location_pings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dispatch_offers_select_scoped ON public.dispatch_offers;
CREATE POLICY dispatch_offers_select_scoped ON public.dispatch_offers
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.delivery_agents ag WHERE ag.id = dispatch_offers.agent_id AND ag.user_id = (SELECT auth.uid()))
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead']))
  );

DROP POLICY IF EXISTS delivery_location_pings_select_scoped ON public.delivery_location_pings;
CREATE POLICY delivery_location_pings_select_scoped ON public.delivery_location_pings
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.delivery_agents ag WHERE ag.id = delivery_location_pings.agent_id AND ag.user_id = (SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = delivery_location_pings.order_id
        AND o.buyer_user_id = (SELECT auth.uid())
        AND o.status IN ('rider_assigned', 'picked_up', 'in_transit')
    )
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent']))
  );

GRANT SELECT ON public.dispatch_offers, public.delivery_location_pings TO authenticated;

-- 4. DOUBLE-ENTRY FINANCIAL LEDGER (Strictly Balanced Journals: SUM(debit) = SUM(credit))
CREATE TABLE IF NOT EXISTS public.ledger_accounts (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'revenue', 'expense')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ledger_journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  reference_type TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  description TEXT NOT NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID NOT NULL REFERENCES public.ledger_journals(id) ON DELETE RESTRICT,
  account_code TEXT NOT NULL REFERENCES public.ledger_accounts(code) ON DELETE RESTRICT,
  debit_kobo BIGINT NOT NULL DEFAULT 0 CHECK (debit_kobo >= 0),
  credit_kobo BIGINT NOT NULL DEFAULT 0 CHECK (credit_kobo >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((debit_kobo > 0 AND credit_kobo = 0) OR (credit_kobo > 0 AND debit_kobo = 0))
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_account ON public.ledger_entries (account_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_journal ON public.ledger_entries (journal_id);

INSERT INTO public.ledger_accounts (code, name, account_type) VALUES
  ('1000_CASH_BANK', 'BesideMall Corporate Settlement Cash', 'asset'),
  ('2000_ESCROW_PAYABLE', 'Customer Escrow Held Pending Delivery', 'liability'),
  ('2100_VENDOR_PAYABLE', 'Vendor Settlement Payable', 'liability'),
  ('2200_RIDER_PAYABLE', 'Delivery Agent Earnings Payable', 'liability'),
  ('2300_WALLET_LIABILITY', 'Customer Store Credit & Refund Wallet', 'liability'),
  ('4000_COMMISSION_REVENUE', 'Marketplace Vendor Commission Revenue', 'revenue'),
  ('4100_DELIVERY_REVENUE', 'Delivery & Gift Hamper Fee Revenue', 'revenue'),
  ('4200_RIDER_FINE_REVENUE', 'Adjudicated Delivery Agent Fines', 'revenue'),
  ('5000_RIDER_PAY_EXPENSE', 'Delivery Agent Trip Pay Expense', 'expense')
ON CONFLICT (code) DO NOTHING;

ALTER TABLE public.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_journals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ledger_accounts_finance_read ON public.ledger_accounts;
CREATE POLICY ledger_accounts_finance_read ON public.ledger_accounts
  FOR SELECT TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin', 'ops_manager'])));

DROP POLICY IF EXISTS ledger_journals_finance_read ON public.ledger_journals;
CREATE POLICY ledger_journals_finance_read ON public.ledger_journals
  FOR SELECT TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin', 'ops_manager'])));

DROP POLICY IF EXISTS ledger_entries_finance_read ON public.ledger_entries;
CREATE POLICY ledger_entries_finance_read ON public.ledger_entries
  FOR SELECT TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin', 'ops_manager'])));

GRANT SELECT ON public.ledger_accounts, public.ledger_journals, public.ledger_entries TO authenticated;

-- Immutable balanced journal poster (private helper)
CREATE OR REPLACE FUNCTION private.post_balanced_journal(
  p_idempotency_key TEXT,
  p_reference_type TEXT,
  p_reference_id TEXT,
  p_description TEXT,
  p_lines JSONB,
  p_actor_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_journal_id UUID;
  v_total_debit BIGINT := 0;
  v_total_credit BIGINT := 0;
  v_line JSONB;
  v_debit BIGINT;
  v_credit BIGINT;
BEGIN
  IF p_idempotency_key IS NULL OR pg_catalog.btrim(p_idempotency_key) = '' THEN
    RAISE EXCEPTION 'Ledger idempotency_key is required';
  END IF;

  SELECT id INTO v_journal_id FROM public.ledger_journals WHERE idempotency_key = p_idempotency_key;
  IF v_journal_id IS NOT NULL THEN
    RETURN v_journal_id;
  END IF;

  IF p_lines IS NULL OR pg_catalog.jsonb_typeof(p_lines) <> 'array' OR pg_catalog.jsonb_array_length(p_lines) < 2 THEN
    RAISE EXCEPTION 'Balanced journal requires at least 2 entry lines';
  END IF;

  FOR v_line IN SELECT * FROM pg_catalog.jsonb_array_elements(p_lines)
  LOOP
    v_debit := COALESCE((v_line ->> 'debit_kobo')::BIGINT, 0);
    v_credit := COALESCE((v_line ->> 'credit_kobo')::BIGINT, 0);
    IF (v_debit > 0 AND v_credit > 0) OR (v_debit = 0 AND v_credit = 0) OR v_debit < 0 OR v_credit < 0 THEN
      RAISE EXCEPTION 'Invalid ledger entry amounts (debit=%, credit=%)', v_debit, v_credit;
    END IF;
    v_total_debit := v_total_debit + v_debit;
    v_total_credit := v_total_credit + v_credit;
  END LOOP;

  IF v_total_debit <= 0 OR v_total_debit <> v_total_credit THEN
    RAISE EXCEPTION 'Unbalanced ledger journal blocked (debit=% kobo, credit=% kobo)', v_total_debit, v_total_credit;
  END IF;

  INSERT INTO public.ledger_journals (idempotency_key, reference_type, reference_id, description, created_by)
  VALUES (p_idempotency_key, p_reference_type, p_reference_id, p_description, p_actor_id)
  RETURNING id INTO v_journal_id;

  FOR v_line IN SELECT * FROM pg_catalog.jsonb_array_elements(p_lines)
  LOOP
    INSERT INTO public.ledger_entries (journal_id, account_code, debit_kobo, credit_kobo)
    VALUES (
      v_journal_id,
      v_line ->> 'account_code',
      COALESCE((v_line ->> 'debit_kobo')::BIGINT, 0),
      COALESCE((v_line ->> 'credit_kobo')::BIGINT, 0)
    );
  END LOOP;

  RETURN v_journal_id;
END;
$$;

REVOKE ALL ON FUNCTION private.post_balanced_journal(TEXT, TEXT, TEXT, TEXT, JSONB, UUID) FROM PUBLIC, anon, authenticated;

-- Track payout linkage on orders so an order is never paid out twice
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS vendor_payout_id UUID REFERENCES public.vendor_payouts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS rider_payout_id UUID REFERENCES public.delivery_agent_payouts(id) ON DELETE SET NULL;

-- Track whether a rider query fine has already been deducted on a payout
ALTER TABLE public.delivery_agent_queries
  ADD COLUMN IF NOT EXISTS deducted_payout_id UUID REFERENCES public.delivery_agent_payouts(id) ON DELETE SET NULL;

-- 5. ADMIN DELIVERY AGENT MANAGEMENT RPCs (Owner / Ops Manager / Logistics Lead)
CREATE OR REPLACE FUNCTION public.admin_manage_delivery_agent(
  p_agent_id UUID,
  p_status TEXT DEFAULT NULL,
  p_vehicle_type TEXT DEFAULT NULL,
  p_assigned_zone_codes TEXT[] DEFAULT NULL,
  p_is_gift_eligible BOOLEAN DEFAULT NULL,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner, Ops Manager, or Logistics Lead clearance required';
  END IF;

  SELECT * INTO v_agent FROM public.delivery_agents WHERE id = p_agent_id FOR UPDATE;
  IF v_agent IS NULL THEN RAISE EXCEPTION 'Delivery agent not found'; END IF;

  IF p_status IS NOT NULL AND p_status NOT IN ('pending_review', 'active', 'paused_strikes', 'suspended', 'blacklisted') THEN
    RAISE EXCEPTION 'Invalid agent status: %', p_status;
  END IF;

  IF p_vehicle_type IS NOT NULL AND p_vehicle_type NOT IN ('bike', 'car', 'van', 'interstate_bus') THEN
    RAISE EXCEPTION 'Invalid vehicle type: %', p_vehicle_type;
  END IF;

  UPDATE public.delivery_agents
  SET status = COALESCE(p_status, status),
      vehicle_type = COALESCE(p_vehicle_type, vehicle_type),
      assigned_zone_codes = COALESCE(p_assigned_zone_codes, assigned_zone_codes),
      is_gift_eligible = COALESCE(p_is_gift_eligible, is_gift_eligible),
      updated_at = now()
  WHERE id = p_agent_id;

  INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
  VALUES (
    v_agent.user_id, 'direct', 'in_app',
    'Delivery Agent Profile Updated',
    'Your agent status is now ' || COALESCE(p_status, v_agent.status) || COALESCE('. Note: ' || p_note, '.'),
    '/rider', 'normal'
  );

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'admin_manage_delivery_agent', 'delivery_agents', p_agent_id::TEXT, COALESCE(p_note, 'Updated agent status=' || COALESCE(p_status, v_agent.status)));

  RETURN jsonb_build_object('ok', true, 'agent_id', p_agent_id, 'status', COALESCE(p_status, v_agent.status));
END;
$$;

-- 6. SMART DISPATCH OFFERS, TRIP PAY & ORDERED HANDOFF RPCs
CREATE OR REPLACE FUNCTION public.dispatch_order_to_agents(
  p_order_id UUID,
  p_wave INT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_plat RECORD;
  v_order RECORD;
  v_assign RECORD;
  v_req_kg NUMERIC(10,2);
  v_trip_pay BIGINT;
  v_limit INT := CASE WHEN p_wave >= 2 THEN 5 ELSE 1 END;
  v_agent RECORD;
  v_offered INT := 0;
BEGIN
  IF NOT (SELECT private.is_privileged_db_role())
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead']))
     AND NOT EXISTS (
       SELECT 1 FROM public.orders o JOIN public.vendors v ON v.id = o.vendor_id
       WHERE o.id = p_order_id AND v.owner_user_id = (SELECT auth.uid())
     ) THEN
    RAISE EXCEPTION 'Forbidden: unable to dispatch this order';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;

  SELECT * INTO v_assign FROM public.delivery_assignments WHERE order_id = p_order_id FOR UPDATE;
  IF v_assign IS NULL OR v_assign.status <> 'broadcasting' OR v_assign.agent_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', true, 'offers_created', 0, 'note', 'Assignment not open for offers');
  END IF;

  -- Expire any stale pending offers on this assignment first
  UPDATE public.dispatch_offers
  SET status = 'expired'
  WHERE assignment_id = v_assign.id AND status = 'pending' AND expires_at <= now();

  v_req_kg := GREATEST(1.0, COALESCE(v_order.total_weight_grams, 1000)::NUMERIC / 1000.0);
  v_trip_pay := COALESCE(v_plat.rider_base_pay_kobo, 150000)
    + pg_catalog.round(GREATEST(0, v_req_kg - 2.0) * COALESCE(v_plat.rider_per_kg_pay_kobo, 25000))::BIGINT;

  UPDATE public.delivery_assignments
  SET trip_pay_kobo = v_trip_pay,
      dispatch_mode = CASE WHEN p_wave >= 2 THEN 'auto_wave_2' ELSE 'auto_wave_1' END
  WHERE id = v_assign.id;

  FOR v_agent IN
    SELECT ag.*
    FROM public.delivery_agents ag
    WHERE ag.status = 'active'
      AND ag.is_available = true
      AND ag.active_strikes < COALESCE(v_plat.rider_strike_limit, 3)
      AND (v_req_kg <= COALESCE(v_plat.max_bike_weight_kg, 25.00) OR ag.vehicle_type <> 'bike')
      AND (NOT v_order.hide_prices_from_recipient OR ag.is_gift_eligible = true)
      AND (
        pg_catalog.array_length(ag.assigned_zone_codes, 1) IS NULL
        OR v_order.delivery_zone_code IS NULL
        OR v_order.delivery_zone_code = ANY(ag.assigned_zone_codes)
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.dispatch_offers d
        WHERE d.assignment_id = v_assign.id AND d.agent_id = ag.id AND d.status IN ('pending', 'declined')
      )
    ORDER BY ag.overall_score DESC, ag.on_time_rate_pct DESC, ag.rating_count DESC
    LIMIT v_limit
  LOOP
    INSERT INTO public.dispatch_offers (assignment_id, order_id, agent_id, wave, offered_pay_kobo, status, expires_at)
    VALUES (v_assign.id, p_order_id, v_agent.id, LEAST(3, GREATEST(1, p_wave)), v_trip_pay, 'pending', now() + INTERVAL '60 seconds');

    INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
    VALUES (
      v_agent.user_id, 'direct', 'in_app',
      'New Pickup Offer: ' || v_order.order_number,
      'Trip pay: NGN ' || (v_trip_pay / 100)::TEXT || ' · ' || COALESCE(v_order.delivery_city, '') || '. Accept within 60s in Rider Portal.',
      '/rider', 'high'
    );

    v_offered := v_offered + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'offers_created', v_offered, 'trip_pay_kobo', v_trip_pay);
END;
$$;

-- Upgrade vendor_mark_ready_for_pickup to automatically trigger dispatch_order_to_agents
CREATE OR REPLACE FUNCTION public.vendor_mark_ready_for_pickup(
  p_order_id UUID,
  p_photo_path TEXT,
  p_measured_weight_grams BIGINT,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_order RECORD;
  v_existing_assign RECORD;
  v_plat RECORD;
  v_shortfall_pct NUMERIC(6,2);
  v_flagged BOOLEAN := false;
  v_pickup_code TEXT;
  v_delivery_pin TEXT;
  v_assignment_id UUID;
  v_dispatch_res JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_photo_path IS NULL OR pg_catalog.btrim(p_photo_path) = '' THEN RAISE EXCEPTION 'Pre-dispatch photo path is required'; END IF;
  IF p_measured_weight_grams IS NULL OR p_measured_weight_grams <= 0 THEN RAISE EXCEPTION 'Valid positive measured weight in grams is required'; END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  SELECT o.*, v.owner_user_id
  INTO v_order
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF v_order IS NULL THEN RAISE EXCEPTION 'Order not found'; END IF;
  IF v_order.owner_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RAISE EXCEPTION 'Only the assigned vendor or ops staff can mark this order ready';
  END IF;

  IF v_order.status NOT IN ('paid', 'ready_for_prep', 'vendor_accepted', 'preparing') THEN
    RAISE EXCEPTION 'Order status % cannot be marked ready for pickup', v_order.status;
  END IF;

  SELECT * INTO v_existing_assign FROM public.delivery_assignments WHERE order_id = p_order_id FOR UPDATE;
  IF v_existing_assign IS NOT NULL
     AND v_existing_assign.status IN ('accepted', 'en_route_pickup', 'picked_up', 'in_transit', 'delivered') THEN
    RAISE EXCEPTION 'Delivery assignment is already % and cannot be reset', v_existing_assign.status;
  END IF;

  v_shortfall_pct := ((v_order.total_weight_grams - p_measured_weight_grams)::NUMERIC / GREATEST(1, v_order.total_weight_grams)) * 100.0;
  v_flagged := v_shortfall_pct > COALESCE(v_plat.weight_tolerance_pct, 2.00);

  INSERT INTO public.pre_dispatch_proofs (order_id, vendor_id, photo_path, measured_weight_grams, weight_variance_flagged, notes)
  VALUES (p_order_id, v_order.vendor_id, p_photo_path, p_measured_weight_grams, v_flagged, p_notes)
  ON CONFLICT (order_id) DO UPDATE
    SET photo_path = EXCLUDED.photo_path,
        measured_weight_grams = EXCLUDED.measured_weight_grams,
        weight_variance_flagged = EXCLUDED.weight_variance_flagged,
        notes = EXCLUDED.notes;

  v_pickup_code := private.generate_secure_6digit_code();
  v_delivery_pin := private.generate_secure_6digit_code();

  IF v_existing_assign IS NULL THEN
    v_assignment_id := pg_catalog.gen_random_uuid();
    INSERT INTO public.delivery_assignments (
      id, order_id, dispatch_mode, status,
      pickup_handover_code, delivery_pin,
      pickup_code_hash, delivery_pin_hash,
      pickup_attempts, delivery_pin_attempts,
      pickup_locked_at, delivery_pin_locked_at,
      wave2_starts_at, ops_escalate_at
    )
    VALUES (
      v_assignment_id, p_order_id, 'auto_wave_1', 'broadcasting',
      '****', '****',
      private.hash_handoff_code(v_assignment_id, v_pickup_code),
      private.hash_handoff_code(v_assignment_id, v_delivery_pin),
      0, 0, NULL, NULL,
      now() + (COALESCE(v_plat.wave1_duration_mins, 5) || ' minutes')::INTERVAL,
      now() + (COALESCE(v_plat.ops_escalation_timeout_mins, 15) || ' minutes')::INTERVAL
    );
  ELSE
    v_assignment_id := v_existing_assign.id;
    UPDATE public.delivery_assignments
    SET status = 'broadcasting',
        pickup_handover_code = '****',
        delivery_pin = '****',
        pickup_code_hash = private.hash_handoff_code(v_assignment_id, v_pickup_code),
        delivery_pin_hash = private.hash_handoff_code(v_assignment_id, v_delivery_pin),
        pickup_attempts = 0,
        delivery_pin_attempts = 0,
        pickup_locked_at = NULL,
        delivery_pin_locked_at = NULL,
        broadcast_started_at = now(),
        wave2_starts_at = now() + (COALESCE(v_plat.wave1_duration_mins, 5) || ' minutes')::INTERVAL,
        ops_escalate_at = now() + (COALESCE(v_plat.ops_escalation_timeout_mins, 15) || ' minutes')::INTERVAL
    WHERE id = v_assignment_id;
  END IF;

  UPDATE public.orders SET status = 'ready_for_pickup', updated_at = now() WHERE id = p_order_id;

  INSERT INTO public.notifications (recipient_user_id, audience_role, channel, title, body, action_url, priority)
  VALUES (
    v_order.buyer_user_id, 'direct', 'in_app',
    'Delivery PIN for Order ' || v_order.order_number,
    'Your order is packed and awaiting rider pickup. Share your 6-digit delivery PIN (' || v_delivery_pin || ') only when your parcel arrives.',
    '/account', 'high'
  );

  SELECT public.dispatch_order_to_agents(p_order_id, 1) INTO v_dispatch_res;

  RETURN jsonb_build_object(
    'assignment_id', v_assignment_id,
    'pickup_handover_code', v_pickup_code,
    'weight_variance_flagged', v_flagged,
    'offers_created', COALESCE((v_dispatch_res ->> 'offers_created')::INT, 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rider_toggle_availability(p_is_available BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_agent FROM public.delivery_agents WHERE user_id = v_uid FOR UPDATE;
  IF v_agent IS NULL OR v_agent.status <> 'active' THEN
    RAISE EXCEPTION 'Only active verified Delivery Agents can toggle online status';
  END IF;

  UPDATE public.delivery_agents
  SET is_available = COALESCE(p_is_available, false), updated_at = now()
  WHERE id = v_agent.id;

  RETURN jsonb_build_object('ok', true, 'is_available', COALESCE(p_is_available, false));
END;
$$;

CREATE OR REPLACE FUNCTION public.rider_respond_dispatch_offer(
  p_offer_id UUID,
  p_action TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
  v_offer RECORD;
  v_accept_res JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_action NOT IN ('accept', 'decline') THEN RAISE EXCEPTION 'Action must be accept or decline'; END IF;

  SELECT * INTO v_agent FROM public.delivery_agents WHERE user_id = v_uid;
  IF v_agent IS NULL OR v_agent.status <> 'active' THEN
    RAISE EXCEPTION 'Only active Delivery Agents can respond to dispatch offers';
  END IF;

  SELECT * INTO v_offer
  FROM public.dispatch_offers
  WHERE id = p_offer_id AND agent_id = v_agent.id
  FOR UPDATE;

  IF v_offer IS NULL THEN RAISE EXCEPTION 'Dispatch offer not found'; END IF;
  IF v_offer.status <> 'pending' THEN RAISE EXCEPTION 'Dispatch offer is already %', v_offer.status; END IF;

  IF p_action = 'decline' THEN
    UPDATE public.dispatch_offers SET status = 'declined', responded_at = now() WHERE id = p_offer_id;
    RETURN jsonb_build_object('ok', true, 'action', 'declined');
  END IF;

  IF v_offer.expires_at < now() THEN
    UPDATE public.dispatch_offers SET status = 'expired', responded_at = now() WHERE id = p_offer_id;
    RAISE EXCEPTION 'Dispatch offer has expired';
  END IF;

  SELECT public.rider_accept_assignment(v_offer.assignment_id) INTO v_accept_res;

  UPDATE public.dispatch_offers SET status = 'accepted', responded_at = now() WHERE id = p_offer_id;
  UPDATE public.dispatch_offers SET status = 'superseded' WHERE assignment_id = v_offer.assignment_id AND id <> p_offer_id AND status = 'pending';

  RETURN v_accept_res;
END;
$$;

CREATE OR REPLACE FUNCTION public.rider_ping_location(
  p_assignment_id UUID,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_accuracy_m NUMERIC DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_assign RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_lat IS NULL OR p_lng IS NULL OR p_lat < -90 OR p_lat > 90 OR p_lng < -180 OR p_lng > 180 THEN
    RAISE EXCEPTION 'Invalid GPS coordinates';
  END IF;

  SELECT da.*
  INTO v_assign
  FROM public.delivery_assignments da
  JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE da.id = p_assignment_id
    AND ag.user_id = v_uid
    AND ag.status = 'active'
    AND da.status IN ('accepted', 'en_route_pickup', 'picked_up', 'in_transit')
  FOR UPDATE OF da;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Active assigned delivery not found for location ping';
  END IF;

  -- Rate limit to 1 ping per 4 seconds per active assignment
  IF v_assign.last_ping_at IS NOT NULL AND v_assign.last_ping_at > (now() - INTERVAL '4 seconds') THEN
    RETURN jsonb_build_object('ok', true, 'rate_limited', true);
  END IF;

  INSERT INTO public.delivery_location_pings (assignment_id, order_id, agent_id, lat, lng, accuracy_m)
  VALUES (v_assign.id, v_assign.order_id, v_assign.agent_id, p_lat, p_lng, p_accuracy_m);

  UPDATE public.delivery_assignments
  SET last_lat = p_lat, last_lng = p_lng, last_ping_at = now()
  WHERE id = v_assign.id;

  RETURN jsonb_build_object('ok', true, 'rate_limited', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_manual_assign_rider(
  p_order_id UUID,
  p_agent_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
  v_assign RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RAISE EXCEPTION 'Forbidden: Ops/Logistics clearance required for manual dispatch';
  END IF;

  SELECT * INTO v_agent FROM public.delivery_agents WHERE id = p_agent_id AND status = 'active';
  IF v_agent IS NULL THEN RAISE EXCEPTION 'Selected delivery agent is not active'; END IF;

  SELECT * INTO v_assign FROM public.delivery_assignments WHERE order_id = p_order_id FOR UPDATE;
  IF v_assign IS NULL THEN RAISE EXCEPTION 'Order does not have an open dispatch assignment yet'; END IF;
  IF v_assign.status IN ('in_transit', 'delivered') THEN
    RAISE EXCEPTION 'Cannot reassign order already in status %', v_assign.status;
  END IF;

  UPDATE public.delivery_assignments
  SET agent_id = p_agent_id,
      dispatch_mode = 'admin_manual',
      status = 'accepted',
      accepted_at = now(),
      override_by = v_uid
  WHERE id = v_assign.id;

  UPDATE public.orders SET status = 'rider_assigned', updated_at = now() WHERE id = p_order_id;
  UPDATE public.dispatch_offers SET status = 'superseded' WHERE assignment_id = v_assign.id AND status = 'pending';

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'admin_manual_assign_rider', 'delivery_assignments', v_assign.id::TEXT, 'Assigned agent ' || v_agent.full_name);

  RETURN jsonb_build_object('ok', true, 'assignment_id', v_assign.id, 'agent_name', v_agent.full_name);
END;
$$;

CREATE OR REPLACE FUNCTION public.send_handoff_message(
  p_order_id UUID,
  p_body TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT;
  v_msg_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF pg_catalog.btrim(COALESCE(p_body, '')) = '' OR pg_catalog.length(pg_catalog.btrim(p_body)) > 1000 THEN
    RAISE EXCEPTION 'Message must be between 1 and 1000 characters';
  END IF;

  IF EXISTS (SELECT 1 FROM public.orders o JOIN public.vendors v ON v.id = o.vendor_id WHERE o.id = p_order_id AND v.owner_user_id = v_uid) THEN
    v_role := 'vendor';
  ELSIF EXISTS (
    SELECT 1 FROM public.delivery_assignments da JOIN public.delivery_agents ag ON ag.id = da.agent_id
    WHERE da.order_id = p_order_id AND ag.user_id = v_uid
  ) THEN
    v_role := 'rider';
  ELSIF (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent'])) THEN
    v_role := 'ops';
  ELSE
    RAISE EXCEPTION 'Forbidden: only assigned vendor, assigned rider, or ops staff may post in handoff chat';
  END IF;

  INSERT INTO public.order_handoff_messages (order_id, sender_user_id, sender_role, body)
  VALUES (p_order_id, v_uid, v_role, pg_catalog.btrim(p_body))
  RETURNING id INTO v_msg_id;

  RETURN jsonb_build_object('ok', true, 'id', v_msg_id, 'sender_role', v_role);
END;
$$;

-- 7. POST ESCROW JOURNAL ON BANK TRANSFER APPROVAL & RELEASE ESCROW / GENERATE PAYOUTS
-- Upgrade verify_payment_proof so approved bank inflows post a balanced Cash/Escrow journal entry!
CREATE OR REPLACE FUNCTION public.post_escrow_funding_journal(p_order_id UUID, p_amount_kobo BIGINT, p_ref TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_privileged_db_role())
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Finance/Owner clearance required';
  END IF;

  RETURN private.post_balanced_journal(
    'escrow-fund-' || p_order_id::TEXT || '-' || pg_catalog.btrim(p_ref),
    'order_payment',
    p_order_id::TEXT,
    'Customer payment received into escrow (' || p_ref || ')',
    jsonb_build_array(
      jsonb_build_object('account_code', '1000_CASH_BANK', 'debit_kobo', p_amount_kobo, 'credit_kobo', 0),
      jsonb_build_object('account_code', '2000_ESCROW_PAYABLE', 'debit_kobo', 0, 'credit_kobo', p_amount_kobo)
    ),
    (SELECT auth.uid())
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.release_escrow_and_generate_payouts(
  p_order_id UUID DEFAULT NULL,
  p_force_immediate BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_ord RECORD;
  v_comm_kobo BIGINT;
  v_vendor_net BIGINT;
  v_delivery_rev BIGINT;
  v_trip_pay BIGINT;
  v_fines_kobo BIGINT;
  v_rider_net BIGINT;
  v_vp_id UUID;
  v_rp_id UUID;
  v_released_cnt INT := 0;
  v_lines JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF NOT (SELECT private.is_privileged_db_role()) THEN
    IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
      RAISE EXCEPTION 'Forbidden: Owner or Finance clearance required to release escrow and generate payouts';
    END IF;
  END IF;

  FOR v_ord IN
    SELECT
      o.*,
      v.commission_pct AS vendor_commission_pct,
      da.agent_id AS assigned_agent_id,
      COALESCE(da.trip_pay_kobo, 0) AS assignment_trip_pay
    FROM public.orders o
    JOIN public.vendors v ON v.id = o.vendor_id
    LEFT JOIN public.delivery_assignments da ON da.order_id = o.id
    WHERE o.status = 'delivered'
      AND o.escrow_status = 'held'
      AND o.vendor_payout_id IS NULL
      AND (p_order_id IS NULL OR o.id = p_order_id)
      AND (p_force_immediate = true OR COALESCE(o.escrow_release_at, o.updated_at) <= now())
      AND NOT EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id AND d.status IN ('open', 'under_review'))
    FOR UPDATE OF o
  LOOP
    -- Ensure escrow funding journal exists (idempotent if already posted on payment approval)
    IF v_ord.paid_kobo > 0 THEN
      PERFORM private.post_balanced_journal(
        'escrow-fund-order-' || v_ord.id::TEXT,
        'order_payment',
        v_ord.id::TEXT,
        'Customer escrow funding for order ' || v_ord.order_number,
        jsonb_build_array(
          jsonb_build_object('account_code', '1000_CASH_BANK', 'debit_kobo', v_ord.paid_kobo, 'credit_kobo', 0),
          jsonb_build_object('account_code', '2000_ESCROW_PAYABLE', 'debit_kobo', 0, 'credit_kobo', v_ord.paid_kobo)
        ),
        v_uid
      );
    END IF;

    v_comm_kobo := LEAST(
      v_ord.subtotal_kobo,
      pg_catalog.round((v_ord.subtotal_kobo * COALESCE(v_ord.vendor_commission_pct, 8.00)) / 100.0)::BIGINT
    );
    v_vendor_net := v_ord.subtotal_kobo - v_comm_kobo;
    v_delivery_rev := GREATEST(0, v_ord.paid_kobo - v_ord.subtotal_kobo);

    -- Create vendor payout row
    INSERT INTO public.vendor_payouts (vendor_id, gross_kobo, commission_kobo, deductions_kobo, net_kobo, status)
    VALUES (v_ord.vendor_id, v_ord.subtotal_kobo, v_comm_kobo, 0, v_vendor_net, 'pending')
    RETURNING id INTO v_vp_id;

    -- Post balanced escrow release journal: DR Escrow = CR Vendor Payable + CR Commission Rev + CR Delivery Rev
    v_lines := jsonb_build_array(
      jsonb_build_object('account_code', '2000_ESCROW_PAYABLE', 'debit_kobo', v_ord.paid_kobo, 'credit_kobo', 0)
    );
    IF v_vendor_net > 0 THEN
      v_lines := v_lines || jsonb_build_object('account_code', '2100_VENDOR_PAYABLE', 'debit_kobo', 0, 'credit_kobo', v_vendor_net);
    END IF;
    IF v_comm_kobo > 0 THEN
      v_lines := v_lines || jsonb_build_object('account_code', '4000_COMMISSION_REVENUE', 'debit_kobo', 0, 'credit_kobo', v_comm_kobo);
    END IF;
    IF v_delivery_rev > 0 THEN
      v_lines := v_lines || jsonb_build_object('account_code', '4100_DELIVERY_REVENUE', 'debit_kobo', 0, 'credit_kobo', v_delivery_rev);
    END IF;

    PERFORM private.post_balanced_journal(
      'escrow-release-' || v_ord.id::TEXT,
      'escrow_release',
      v_ord.id::TEXT,
      'Escrow released & vendor payout created for ' || v_ord.order_number,
      v_lines,
      v_uid
    );

    -- Create rider payout (netting any adjudicated fines not yet deducted)
    v_rp_id := NULL;
    IF v_ord.assigned_agent_id IS NOT NULL AND v_ord.assignment_trip_pay > 0 THEN
      v_trip_pay := v_ord.assignment_trip_pay;

      SELECT COALESCE(SUM(fine_kobo), 0)::BIGINT INTO v_fines_kobo
      FROM public.delivery_agent_queries
      WHERE agent_id = v_ord.assigned_agent_id
        AND status = 'resolved'
        AND fine_kobo > 0
        AND deducted_payout_id IS NULL;

      v_fines_kobo := LEAST(v_trip_pay, v_fines_kobo);
      v_rider_net := v_trip_pay - v_fines_kobo;

      INSERT INTO public.delivery_agent_payouts (agent_id, gross_kobo, fines_deducted_kobo, net_kobo, status)
      VALUES (v_ord.assigned_agent_id, v_trip_pay, v_fines_kobo, v_rider_net, 'pending')
      RETURNING id INTO v_rp_id;

      IF v_fines_kobo > 0 THEN
        UPDATE public.delivery_agent_queries
        SET deducted_payout_id = v_rp_id
        WHERE agent_id = v_ord.assigned_agent_id
          AND status = 'resolved'
          AND fine_kobo > 0
          AND deducted_payout_id IS NULL;
      END IF;

      -- Post balanced rider trip pay journal: DR Rider Pay Expense = CR Rider Payable + CR Rider Fine Revenue
      v_lines := jsonb_build_array(
        jsonb_build_object('account_code', '5000_RIDER_PAY_EXPENSE', 'debit_kobo', v_trip_pay, 'credit_kobo', 0)
      );
      IF v_rider_net > 0 THEN
        v_lines := v_lines || jsonb_build_object('account_code', '2200_RIDER_PAYABLE', 'debit_kobo', 0, 'credit_kobo', v_rider_net);
      END IF;
      IF v_fines_kobo > 0 THEN
        v_lines := v_lines || jsonb_build_object('account_code', '4200_RIDER_FINE_REVENUE', 'debit_kobo', 0, 'credit_kobo', v_fines_kobo);
      END IF;

      PERFORM private.post_balanced_journal(
        'rider-pay-' || v_ord.id::TEXT,
        'rider_payout_accrual',
        v_rp_id::TEXT,
        'Rider trip pay accrued for ' || v_ord.order_number,
        v_lines,
        v_uid
      );
    END IF;

    UPDATE public.orders
    SET status = 'completed',
        escrow_status = 'released',
        vendor_payout_id = v_vp_id,
        rider_payout_id = v_rp_id,
        updated_at = now()
    WHERE id = v_ord.id;

    v_released_cnt := v_released_cnt + 1;
  END LOOP;

  RETURN jsonb_build_object('ok', true, 'orders_released', v_released_cnt);
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_payout_paid(
  p_payout_type TEXT,
  p_payout_id UUID,
  p_payout_reference TEXT,
  p_approval_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_net BIGINT;
  v_acct TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Finance or Owner clearance required';
  END IF;
  IF p_payout_type NOT IN ('vendor', 'rider') THEN RAISE EXCEPTION 'Payout type must be vendor or rider'; END IF;
  IF pg_catalog.btrim(COALESCE(p_payout_reference, '')) = '' THEN RAISE EXCEPTION 'Payout transfer reference is required'; END IF;

  IF p_payout_type = 'vendor' THEN
    SELECT net_kobo INTO v_net FROM public.vendor_payouts WHERE id = p_payout_id AND status IN ('pending', 'approved') FOR UPDATE;
    IF v_net IS NULL THEN RAISE EXCEPTION 'Unpaid vendor payout not found'; END IF;
    IF v_net >= 5000000 THEN
      PERFORM private.consume_maker_checker_approval(p_approval_id, 'high_value_payout', p_payout_id::TEXT);
    END IF;
    UPDATE public.vendor_payouts SET status = 'paid', payout_reference = pg_catalog.btrim(p_payout_reference), approved_by = v_uid, paid_at = now() WHERE id = p_payout_id;
    v_acct := '2100_VENDOR_PAYABLE';
  ELSE
    SELECT net_kobo INTO v_net FROM public.delivery_agent_payouts WHERE id = p_payout_id AND status IN ('pending', 'approved') FOR UPDATE;
    IF v_net IS NULL THEN RAISE EXCEPTION 'Unpaid rider payout not found'; END IF;
    IF v_net >= 5000000 THEN
      PERFORM private.consume_maker_checker_approval(p_approval_id, 'high_value_payout', p_payout_id::TEXT);
    END IF;
    UPDATE public.delivery_agent_payouts SET status = 'paid', payout_reference = pg_catalog.btrim(p_payout_reference), approved_by = v_uid, paid_at = now() WHERE id = p_payout_id;
    v_acct := '2200_RIDER_PAYABLE';
  END IF;

  IF v_net > 0 THEN
    PERFORM private.post_balanced_journal(
      'payout-settled-' || p_payout_type || '-' || p_payout_id::TEXT,
      p_payout_type || '_payout',
      p_payout_id::TEXT,
      'Bank/Transfer payout settled (' || pg_catalog.btrim(p_payout_reference) || ')',
      jsonb_build_array(
        jsonb_build_object('account_code', v_acct, 'debit_kobo', v_net, 'credit_kobo', 0),
        jsonb_build_object('account_code', '1000_CASH_BANK', 'debit_kobo', 0, 'credit_kobo', v_net)
      ),
      v_uid
    );
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'mark_payout_paid_' || p_payout_type, p_payout_type || '_payouts', p_payout_id::TEXT, pg_catalog.btrim(p_payout_reference));

  RETURN jsonb_build_object('ok', true, 'payout_id', p_payout_id, 'net_kobo', v_net, 'status', 'paid');
END;
$$;

CREATE OR REPLACE FUNCTION public.get_ledger_trial_balance()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_accounts JSONB;
  v_total_debit BIGINT;
  v_total_credit BIGINT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Forbidden: Finance or Owner clearance required';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'code', a.code,
        'name', a.name,
        'account_type', a.account_type,
        'debit_kobo', COALESCE(s.debit_kobo, 0),
        'credit_kobo', COALESCE(s.credit_kobo, 0),
        'net_kobo', COALESCE(s.debit_kobo, 0) - COALESCE(s.credit_kobo, 0)
      )
      ORDER BY a.code ASC
    ),
    '[]'::jsonb
  ) INTO v_accounts
  FROM public.ledger_accounts a
  LEFT JOIN (
    SELECT account_code, SUM(debit_kobo)::BIGINT AS debit_kobo, SUM(credit_kobo)::BIGINT AS credit_kobo
    FROM public.ledger_entries
    GROUP BY account_code
  ) s ON s.account_code = a.code;

  SELECT COALESCE(SUM(debit_kobo), 0)::BIGINT, COALESCE(SUM(credit_kobo), 0)::BIGINT
  INTO v_total_debit, v_total_credit
  FROM public.ledger_entries;

  RETURN jsonb_build_object(
    'accounts', v_accounts,
    'total_debit_kobo', v_total_debit,
    'total_credit_kobo', v_total_credit,
    'imbalance_kobo', v_total_debit - v_total_credit
  );
END;
$$;

-- 8. SCOPED DASHBOARD READ RPCs (Rider Portal + Admin Logistics Console)
CREATE OR REPLACE FUNCTION public.get_rider_dashboard()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
  v_offers JSONB;
  v_active JSONB;
  v_queries JSONB;
  v_payouts JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT
    ag.id, ag.full_name, ag.phone, ag.agent_type, ag.vehicle_type, ag.plate_number,
    ag.assigned_zone_codes, ag.status, ag.is_available, ag.is_gift_eligible,
    ag.overall_score, ag.on_time_rate_pct, ag.pod_compliance_pct, ag.active_strikes, ag.rating_count
  INTO v_agent
  FROM public.delivery_agents ag
  WHERE ag.user_id = v_uid;

  IF v_agent IS NULL THEN
    RETURN jsonb_build_object('agent', NULL, 'offers', '[]'::jsonb, 'active_jobs', '[]'::jsonb, 'queries', '[]'::jsonb, 'payouts', '[]'::jsonb);
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'offer_id', d.id,
      'assignment_id', d.assignment_id,
      'order_id', o.id,
      'order_number', o.order_number,
      'vendor_name', v.business_name,
      'pickup_city', v.pickup_city,
      'pickup_state', v.pickup_state,
      'delivery_city', o.delivery_city,
      'delivery_state', o.delivery_state,
      'total_weight_grams', o.total_weight_grams,
      'is_gift_drop', o.hide_prices_from_recipient,
      'offered_pay_kobo', d.offered_pay_kobo,
      'wave', d.wave,
      'expires_at', d.expires_at
    ) ORDER BY d.created_at DESC
  ), '[]'::jsonb) INTO v_offers
  FROM public.dispatch_offers d
  JOIN public.orders o ON o.id = d.order_id
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE d.agent_id = v_agent.id AND d.status = 'pending' AND d.expires_at > now();

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'assignment_id', da.id,
      'order_id', o.id,
      'order_number', o.order_number,
      'status', da.status,
      'order_status', o.status,
      'vendor_name', v.business_name,
      'pickup_address', v.pickup_address,
      'delivery_address', o.delivery_address,
      'delivery_city', o.delivery_city,
      'delivery_state', o.delivery_state,
      'recipient_name', o.recipient_name,
      'recipient_phone', CASE WHEN da.status IN ('accepted', 'en_route_pickup', 'picked_up', 'in_transit') THEN o.recipient_phone ELSE NULL END,
      'total_weight_grams', o.total_weight_grams,
      'is_gift_drop', o.hide_prices_from_recipient,
      'trip_pay_kobo', da.trip_pay_kobo,
      'messages', COALESCE((
        SELECT pg_catalog.jsonb_agg(
          jsonb_build_object('id', m.id, 'sender_role', m.sender_role, 'body', m.body, 'created_at', m.created_at)
          ORDER BY m.created_at ASC
        ) FROM public.order_handoff_messages m WHERE m.order_id = o.id
      ), '[]'::jsonb)
    ) ORDER BY da.created_at DESC
  ), '[]'::jsonb) INTO v_active
  FROM public.delivery_assignments da
  JOIN public.orders o ON o.id = da.order_id
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE da.agent_id = v_agent.id;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', q.id, 'category', q.category, 'summary', q.summary, 'status', q.status,
      'agent_response', q.agent_response, 'verdict', q.verdict, 'fine_kobo', q.fine_kobo, 'created_at', q.created_at
    ) ORDER BY q.created_at DESC
  ), '[]'::jsonb) INTO v_queries
  FROM public.delivery_agent_queries q WHERE q.agent_id = v_agent.id;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', p.id, 'gross_kobo', p.gross_kobo, 'fines_deducted_kobo', p.fines_deducted_kobo,
      'net_kobo', p.net_kobo, 'status', p.status, 'payout_reference', p.payout_reference, 'created_at', p.created_at
    ) ORDER BY p.created_at DESC
  ), '[]'::jsonb) INTO v_payouts
  FROM public.delivery_agent_payouts p WHERE p.agent_id = v_agent.id;

  RETURN jsonb_build_object(
    'agent', to_jsonb(v_agent),
    'offers', v_offers,
    'active_jobs', v_active,
    'queries', v_queries,
    'payouts', v_payouts
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_admin_logistics_console()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agents JSONB;
  v_assignments JSONB;
  v_queries JSONB;
  v_disputes JSONB;
  v_vendor_payouts JSONB;
  v_rider_payouts JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL OR NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Ops, Logistics, or Finance clearance required';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', ag.id, 'full_name', ag.full_name, 'phone', ag.phone, 'agent_type', ag.agent_type,
      'vehicle_type', ag.vehicle_type, 'plate_number', ag.plate_number,
      'assigned_zone_codes', ag.assigned_zone_codes, 'status', ag.status,
      'is_available', ag.is_available, 'is_gift_eligible', ag.is_gift_eligible,
      'overall_score', ag.overall_score, 'active_strikes', ag.active_strikes, 'created_at', ag.created_at
    ) ORDER BY ag.created_at DESC
  ), '[]'::jsonb) INTO v_agents FROM public.delivery_agents ag;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'assignment_id', da.id, 'order_id', o.id, 'order_number', o.order_number,
      'order_status', o.status, 'assignment_status', da.status, 'dispatch_mode', da.dispatch_mode,
      'vendor_name', v.business_name, 'delivery_city', o.delivery_city, 'delivery_state', o.delivery_state,
      'total_weight_grams', o.total_weight_grams, 'trip_pay_kobo', da.trip_pay_kobo,
      'agent_id', da.agent_id, 'agent_name', ag.full_name, 'created_at', da.created_at
    ) ORDER BY da.created_at DESC
  ), '[]'::jsonb) INTO v_assignments
  FROM public.delivery_assignments da
  JOIN public.orders o ON o.id = da.order_id
  JOIN public.vendors v ON v.id = o.vendor_id
  LEFT JOIN public.delivery_agents ag ON ag.id = da.agent_id;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', q.id, 'agent_id', q.agent_id, 'agent_name', ag.full_name, 'order_id', q.order_id,
      'category', q.category, 'summary', q.summary, 'status', q.status,
      'agent_response', q.agent_response, 'verdict', q.verdict, 'fine_kobo', q.fine_kobo, 'created_at', q.created_at
    ) ORDER BY q.created_at DESC
  ), '[]'::jsonb) INTO v_queries
  FROM public.delivery_agent_queries q
  JOIN public.delivery_agents ag ON ag.id = q.agent_id;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', d.id, 'order_id', d.order_id, 'order_number', o.order_number,
      'reason', d.reason, 'status', d.status, 'fault_party', d.fault_party,
      'return_shipping_payer', d.return_shipping_payer, 'return_shipping_kobo', d.return_shipping_kobo,
      'refund_kobo', d.refund_kobo, 'created_at', d.created_at
    ) ORDER BY d.created_at DESC
  ), '[]'::jsonb) INTO v_disputes
  FROM public.disputes d JOIN public.orders o ON o.id = d.order_id;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', vp.id, 'vendor_id', vp.vendor_id, 'vendor_name', v.business_name,
      'gross_kobo', vp.gross_kobo, 'commission_kobo', vp.commission_kobo, 'net_kobo', vp.net_kobo,
      'status', vp.status, 'payout_reference', vp.payout_reference, 'created_at', vp.created_at
    ) ORDER BY vp.created_at DESC
  ), '[]'::jsonb) INTO v_vendor_payouts
  FROM public.vendor_payouts vp JOIN public.vendors v ON v.id = vp.vendor_id;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', rp.id, 'agent_id', rp.agent_id, 'agent_name', ag.full_name,
      'gross_kobo', rp.gross_kobo, 'fines_deducted_kobo', rp.fines_deducted_kobo, 'net_kobo', rp.net_kobo,
      'status', rp.status, 'payout_reference', rp.payout_reference, 'created_at', rp.created_at
    ) ORDER BY rp.created_at DESC
  ), '[]'::jsonb) INTO v_rider_payouts
  FROM public.delivery_agent_payouts rp JOIN public.delivery_agents ag ON ag.id = rp.agent_id;

  RETURN jsonb_build_object(
    'agents', v_agents,
    'assignments', v_assignments,
    'queries', v_queries,
    'disputes', v_disputes,
    'vendor_payouts', v_vendor_payouts,
    'rider_payouts', v_rider_payouts
  );
END;
$$;

-- 9. ENABLE REALTIME PUBLICATION ON DISPATCH & TRACKING TABLES
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'delivery_assignments') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_assignments;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'dispatch_offers') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.dispatch_offers;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'order_handoff_messages') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.order_handoff_messages;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'delivery_location_pings') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.delivery_location_pings;
    END IF;
  END IF;
END $$;

-- 10. EXPLICIT FUNCTION GRANTS (Least Privilege)
REVOKE ALL ON FUNCTION public.admin_manage_delivery_agent(UUID, TEXT, TEXT, TEXT[], BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dispatch_order_to_agents(UUID, INT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rider_toggle_availability(BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rider_respond_dispatch_offer(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rider_ping_location(UUID, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_manual_assign_rider(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_handoff_message(UUID, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_escrow_funding_journal(UUID, BIGINT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_escrow_and_generate_payouts(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_payout_paid(TEXT, UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_ledger_trial_balance() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_rider_dashboard() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_admin_logistics_console() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_manage_delivery_agent(UUID, TEXT, TEXT, TEXT[], BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_order_to_agents(UUID, INT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.rider_toggle_availability(BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_respond_dispatch_offer(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_ping_location(UUID, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_manual_assign_rider(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.send_handoff_message(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_escrow_funding_journal(UUID, BIGINT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.release_escrow_and_generate_payouts(UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.mark_payout_paid(TEXT, UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_ledger_trial_balance() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_rider_dashboard() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_logistics_console() TO authenticated;
