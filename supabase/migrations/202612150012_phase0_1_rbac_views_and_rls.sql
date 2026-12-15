-- =============================================================================
-- BesideMall Migration 0012: Phase 0 Security Hardening ("Stop the Bleeding")
-- Covers audit items S1, S2, S3, S4, S6, S7, S8, S9, S10, S11, S12.
-- Non-destructive & idempotent: runs cleanly on top of migrations 0001-0011.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. DEFAULT FUNCTION PRIVILEGES & BLANKET LOCKDOWN (S1)
-- -----------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA private TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. STAFF MFA (AAL2) & NARROW ROLE HELPERS (S11)
-- -----------------------------------------------------------------------------
ALTER TABLE public.staff
  ALTER COLUMN mfa_enforced SET DEFAULT true;

CREATE OR REPLACE FUNCTION private.is_aal2()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    (NULLIF(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal'),
    'aal1'
  ) = 'aal2';
$$;

CREATE OR REPLACE FUNCTION private.has_any_staff_role(p_roles TEXT[])
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    JOIN public.staff_roles sr ON sr.user_id = s.user_id
    WHERE s.user_id = (SELECT auth.uid())
      AND s.is_active = true
      AND sr.role = ANY(p_roles)
      AND (NOT s.mfa_enforced OR (SELECT private.is_aal2()))
  );
$$;

CREATE OR REPLACE FUNCTION private.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff s
    WHERE s.user_id = (SELECT auth.uid())
      AND s.is_active = true
      AND (NOT s.mfa_enforced OR (SELECT private.is_aal2()))
  );
$$;

CREATE OR REPLACE FUNCTION private.has_staff_role(p_role TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.has_any_staff_role(ARRAY[p_role]);
$$;

CREATE OR REPLACE FUNCTION private.is_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.has_any_staff_role(ARRAY['owner']);
$$;

CREATE OR REPLACE FUNCTION private.is_privileged_db_role()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT
    (
      pg_catalog.current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin')
      OR (
        COALESCE(pg_catalog.current_setting('role', true), 'none') = 'none'
        AND session_user IN ('postgres', 'supabase_admin', 'service_role')
      )
      OR COALESCE(pg_catalog.current_setting('request.jwt.claim.role', true), '') = 'service_role'
    )
    AND COALESCE(pg_catalog.current_setting('role', true), 'none') NOT IN ('anon', 'authenticated');
$$;

-- Non-recursive SECURITY DEFINER ownership helpers (prevent mutual RLS recursion between orders & delivery_assignments)
CREATE OR REPLACE FUNCTION private.is_assigned_rider_for_order(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.delivery_assignments da
    JOIN public.delivery_agents ag ON ag.id = da.agent_id
    WHERE da.order_id = p_order_id
      AND ag.user_id = (SELECT auth.uid())
  );
$$;

CREATE OR REPLACE FUNCTION private.is_buyer_or_vendor_for_order(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.orders o
    LEFT JOIN public.vendors v ON v.id = o.vendor_id
    WHERE o.id = p_order_id
      AND (o.buyer_user_id = (SELECT auth.uid()) OR v.owner_user_id = (SELECT auth.uid()))
  );
$$;

REVOKE ALL ON FUNCTION private.is_aal2() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.has_any_staff_role(TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_staff() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.has_staff_role(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_owner() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_privileged_db_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_assigned_rider_for_order(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.is_buyer_or_vendor_for_order(UUID) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION private.is_aal2() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_any_staff_role(TEXT[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_staff() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.has_staff_role(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_owner() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_privileged_db_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_assigned_rider_for_order(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_buyer_or_vendor_for_order(UUID) TO authenticated, service_role;

-- Safe portal-clearance RPC used by PortalGuard (never relies on broad table exposure)
CREATE OR REPLACE FUNCTION public.get_my_portal_access()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_staff RECORD;
  v_staff_roles TEXT[];
  v_vendor RECORD;
  v_agent RECORD;
  v_aal2 BOOLEAN;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_aal2 := (SELECT private.is_aal2());

  SELECT s.is_active, s.mfa_enforced
  INTO v_staff
  FROM public.staff s
  WHERE s.user_id = v_uid;

  SELECT COALESCE(pg_catalog.array_agg(sr.role), ARRAY[]::TEXT[])
  INTO v_staff_roles
  FROM public.staff_roles sr
  WHERE sr.user_id = v_uid;

  SELECT v.id, v.status, v.business_name, v.slug
  INTO v_vendor
  FROM public.vendors v
  WHERE v.owner_user_id = v_uid;

  SELECT da.id, da.status, da.vehicle_type, da.is_available
  INTO v_agent
  FROM public.delivery_agents da
  WHERE da.user_id = v_uid;

  RETURN jsonb_build_object(
    'user_id', v_uid,
    'is_aal2', v_aal2,
    'is_staff', COALESCE(v_staff.is_active, false) AND (NOT COALESCE(v_staff.mfa_enforced, false) OR v_aal2),
    'staff_active_unverified_mfa', COALESCE(v_staff.is_active, false) AND COALESCE(v_staff.mfa_enforced, false) AND NOT v_aal2,
    'staff_roles', COALESCE(v_staff_roles, ARRAY[]::TEXT[]),
    'vendor_id', v_vendor.id,
    'vendor_status', v_vendor.status,
    'is_vendor', COALESCE(v_vendor.status IN ('active', 'warning'), false),
    'agent_id', v_agent.id,
    'agent_status', v_agent.status,
    'is_rider', COALESCE(v_agent.status = 'active', false)
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. LOCK DOWN PROFILES PRIVILEGED COLUMNS (S6)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.protect_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT private.is_privileged_db_role())
     OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin'])) THEN
    RETURN NEW;
  END IF;

  IF NEW.account_type IS DISTINCT FROM OLD.account_type THEN
    RAISE EXCEPTION 'Forbidden: account_type can only be modified by authorized staff';
  END IF;

  IF NEW.b2b_commission_pct IS DISTINCT FROM OLD.b2b_commission_pct THEN
    RAISE EXCEPTION 'Forbidden: b2b_commission_pct can only be modified by authorized staff';
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Forbidden: email must be changed through Supabase Auth';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_privileged_columns ON public.profiles;
CREATE TRIGGER trg_profiles_protect_privileged_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.protect_profile_privileged_columns();

REVOKE UPDATE ON public.profiles FROM anon, authenticated;
GRANT UPDATE (full_name, phone, default_state, default_city, default_address, business_name, updated_at)
  ON public.profiles TO authenticated;

-- -----------------------------------------------------------------------------
-- 4. SAFE PUBLIC VENDOR VIEW & BASE-TABLE COLUMN LOCKDOWN (S7)
-- -----------------------------------------------------------------------------
REVOKE SELECT ON public.vendors FROM anon, authenticated;

GRANT SELECT (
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
  created_at
) ON public.vendors TO anon, authenticated;

GRANT SELECT (owner_user_id) ON public.vendors TO authenticated;

DROP POLICY IF EXISTS vendors_public_read ON public.vendors;
CREATE POLICY vendors_public_read ON public.vendors
  FOR SELECT TO anon, authenticated
  USING (
    status = 'active'
    OR owner_user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY[
      'owner', 'ops_manager', 'vendor_manager', 'catalog_admin',
      'finance_controller', 'finance_admin', 'logistics_lead', 'support_agent'
    ]))
  );

DROP VIEW IF EXISTS public.vendors_public;
CREATE VIEW public.vendors_public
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
  created_at
FROM public.vendors
WHERE status = 'active';

REVOKE ALL ON public.vendors_public FROM PUBLIC;
GRANT SELECT ON public.vendors_public TO anon, authenticated;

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
    v.neatness_avg, v.timeliness_avg, v.packaging_avg, v.quality_avg, v.rating_count
  INTO v_row
  FROM public.vendors v
  WHERE v.owner_user_id = v_uid;

  IF v_row IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_vendor_private_details(p_vendor_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: authorized vendor/finance staff clearance required';
  END IF;

  SELECT * INTO v_row FROM public.vendors WHERE id = p_vendor_id;
  IF v_row IS NULL THEN
    RETURN NULL;
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. LEAST-PRIVILEGE RLS POLICIES FOR ALL 17 EMPTY TABLES (S4)
-- -----------------------------------------------------------------------------

-- 5.1 staff
DROP POLICY IF EXISTS staff_select_own_or_admin ON public.staff;
CREATE POLICY staff_select_own_or_admin ON public.staff
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager']))
  );

DROP POLICY IF EXISTS staff_owner_manage ON public.staff;
CREATE POLICY staff_owner_manage ON public.staff
  FOR ALL TO authenticated
  USING ((SELECT private.is_owner()))
  WITH CHECK ((SELECT private.is_owner()));

-- 5.2 staff_roles
DROP POLICY IF EXISTS staff_roles_select_own_or_admin ON public.staff_roles;
CREATE POLICY staff_roles_select_own_or_admin ON public.staff_roles
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager']))
  );

DROP POLICY IF EXISTS staff_roles_owner_manage ON public.staff_roles;
CREATE POLICY staff_roles_owner_manage ON public.staff_roles
  FOR ALL TO authenticated
  USING ((SELECT private.is_owner()))
  WITH CHECK ((SELECT private.is_owner()));

-- 5.3 delivery_agents (admin-created only via Edge Function/service_role; zero user INSERT)
CREATE OR REPLACE FUNCTION private.guard_delivery_agent_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT (SELECT private.is_privileged_db_role()) THEN
      RAISE EXCEPTION 'Forbidden: delivery agents can only be created by admin via service role';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (SELECT private.is_privileged_db_role())
       OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
      RETURN NEW;
    END IF;

    IF OLD.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'Forbidden: cannot modify another delivery agent';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.agent_type IS DISTINCT FROM OLD.agent_type
       OR NEW.vehicle_type IS DISTINCT FROM OLD.vehicle_type
       OR NEW.assigned_zone_codes IS DISTINCT FROM OLD.assigned_zone_codes
       OR NEW.is_gift_eligible IS DISTINCT FROM OLD.is_gift_eligible
       OR NEW.overall_score IS DISTINCT FROM OLD.overall_score
       OR NEW.on_time_rate_pct IS DISTINCT FROM OLD.on_time_rate_pct
       OR NEW.pod_compliance_pct IS DISTINCT FROM OLD.pod_compliance_pct
       OR NEW.active_strikes IS DISTINCT FROM OLD.active_strikes
       OR NEW.rating_count IS DISTINCT FROM OLD.rating_count THEN
      RAISE EXCEPTION 'Forbidden: agents may only toggle is_available on their own record';
    END IF;

    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_delivery_agent_mutation ON public.delivery_agents;
CREATE TRIGGER trg_guard_delivery_agent_mutation
  BEFORE INSERT OR UPDATE ON public.delivery_agents
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_delivery_agent_mutation();

DROP POLICY IF EXISTS delivery_agents_select_scoped ON public.delivery_agents;
CREATE POLICY delivery_agents_select_scoped ON public.delivery_agents
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'finance_controller', 'finance_admin', 'support_agent']))
  );

DROP POLICY IF EXISTS delivery_agents_self_toggle_avail ON public.delivery_agents;
CREATE POLICY delivery_agents_self_toggle_avail ON public.delivery_agents
  FOR UPDATE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead']))
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead']))
  );

-- 5.4 delivery_assignments (never expose handoff codes or hashes via SELECT)
ALTER TABLE public.delivery_assignments
  ADD COLUMN IF NOT EXISTS pickup_code_hash TEXT,
  ADD COLUMN IF NOT EXISTS delivery_pin_hash TEXT,
  ADD COLUMN IF NOT EXISTS pickup_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS delivery_pin_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pickup_locked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS delivery_pin_locked_at TIMESTAMPTZ;

ALTER TABLE public.delivery_assignments
  ALTER COLUMN pickup_handover_code DROP NOT NULL,
  ALTER COLUMN delivery_pin DROP NOT NULL;

REVOKE SELECT ON public.delivery_assignments FROM anon, authenticated;
GRANT SELECT (
  id, order_id, agent_id, dispatch_mode, status, pickup_condition, pod_photo_path,
  broadcast_started_at, wave2_starts_at, ops_escalate_at, accepted_at, picked_up_at,
  delivered_at, pickup_attempts, delivery_pin_attempts, pickup_locked_at,
  delivery_pin_locked_at, created_at
) ON public.delivery_assignments TO authenticated;

-- Update orders_scoped_read to use non-recursive rider helper (eliminates orders <-> delivery_assignments RLS cycle)
DROP POLICY IF EXISTS orders_scoped_read ON public.orders;
CREATE POLICY orders_scoped_read ON public.orders
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = orders.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
    OR (SELECT private.is_assigned_rider_for_order(orders.id))
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS delivery_assignments_select_scoped ON public.delivery_assignments;
CREATE POLICY delivery_assignments_select_scoped ON public.delivery_assignments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_agents ag
      WHERE ag.id = delivery_assignments.agent_id AND ag.user_id = (SELECT auth.uid())
    )
    OR (
      delivery_assignments.status = 'broadcasting'
      AND delivery_assignments.agent_id IS NULL
      AND EXISTS (
        SELECT 1 FROM public.delivery_agents ag
        WHERE ag.user_id = (SELECT auth.uid()) AND ag.status = 'active' AND ag.is_available = true
      )
    )
    OR (SELECT private.is_buyer_or_vendor_for_order(delivery_assignments.order_id))
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent']))
  );

-- 5.5 delivery_agent_queries
DROP POLICY IF EXISTS delivery_agent_queries_select_scoped ON public.delivery_agent_queries;
CREATE POLICY delivery_agent_queries_select_scoped ON public.delivery_agent_queries
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_agents ag
      WHERE ag.id = delivery_agent_queries.agent_id AND ag.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent']))
  );

DROP POLICY IF EXISTS delivery_agent_queries_ops_insert ON public.delivery_agent_queries;
CREATE POLICY delivery_agent_queries_ops_insert ON public.delivery_agent_queries
  FOR INSERT TO authenticated
  WITH CHECK ((SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])));

DROP POLICY IF EXISTS delivery_agent_queries_agent_respond ON public.delivery_agent_queries;
CREATE POLICY delivery_agent_queries_agent_respond ON public.delivery_agent_queries
  FOR UPDATE TO authenticated
  USING (
    (
      status = 'issued'
      AND EXISTS (
        SELECT 1 FROM public.delivery_agents ag
        WHERE ag.id = delivery_agent_queries.agent_id AND ag.user_id = (SELECT auth.uid())
      )
    )
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead']))
  )
  WITH CHECK (
    (
      status IN ('issued', 'agent_responded')
      AND verdict IS NULL
      AND fine_kobo = 0
      AND EXISTS (
        SELECT 1 FROM public.delivery_agents ag
        WHERE ag.id = delivery_agent_queries.agent_id AND ag.user_id = (SELECT auth.uid())
      )
    )
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead']))
  );

-- 5.6 delivery_agent_ratings
DROP POLICY IF EXISTS delivery_agent_ratings_select_scoped ON public.delivery_agent_ratings;
CREATE POLICY delivery_agent_ratings_select_scoped ON public.delivery_agent_ratings
  FOR SELECT TO authenticated
  USING (
    rater_user_id = (SELECT auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.delivery_agents ag
      WHERE ag.id = delivery_agent_ratings.agent_id AND ag.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent']))
  );

DROP POLICY IF EXISTS delivery_agent_ratings_buyer_insert ON public.delivery_agent_ratings;
CREATE POLICY delivery_agent_ratings_buyer_insert ON public.delivery_agent_ratings
  FOR INSERT TO authenticated
  WITH CHECK (
    rater_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.orders o
      JOIN public.delivery_assignments da ON da.order_id = o.id
      WHERE o.id = delivery_agent_ratings.order_id
        AND o.buyer_user_id = (SELECT auth.uid())
        AND o.status IN ('delivered', 'completed')
        AND da.agent_id = delivery_agent_ratings.agent_id
    )
  );

-- 5.7 delivery_agent_payouts
DROP POLICY IF EXISTS delivery_agent_payouts_select_scoped ON public.delivery_agent_payouts;
CREATE POLICY delivery_agent_payouts_select_scoped ON public.delivery_agent_payouts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.delivery_agents ag
      WHERE ag.id = delivery_agent_payouts.agent_id AND ag.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin', 'ops_manager']))
  );

-- 5.8 disputes
CREATE OR REPLACE FUNCTION private.guard_dispute_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_privileged_db_role()) THEN
    NEW.status := 'open';
    NEW.fault_party := NULL;
    NEW.return_shipping_kobo := 0;
    NEW.refund_kobo := 0;
    NEW.resolution_note := NULL;
    NEW.resolved_by := NULL;
    NEW.resolved_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_dispute_insert ON public.disputes;
CREATE TRIGGER trg_guard_dispute_insert
  BEFORE INSERT ON public.disputes
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_dispute_insert();

DROP POLICY IF EXISTS disputes_select_scoped ON public.disputes;
CREATE POLICY disputes_select_scoped ON public.disputes
  FOR SELECT TO authenticated
  USING (
    opened_by = (SELECT auth.uid())
    OR (SELECT private.is_buyer_or_vendor_for_order(disputes.order_id))
    OR (SELECT private.is_assigned_rider_for_order(disputes.order_id))
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin', 'support_agent']))
  );

DROP POLICY IF EXISTS disputes_buyer_insert ON public.disputes;
CREATE POLICY disputes_buyer_insert ON public.disputes
  FOR INSERT TO authenticated
  WITH CHECK (
    opened_by = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = disputes.order_id
        AND o.buyer_user_id = (SELECT auth.uid())
        AND o.status IN ('delivered', 'in_transit', 'completed')
    )
  );

-- 5.9 gift_drops
DROP POLICY IF EXISTS gift_drops_select_scoped ON public.gift_drops;
CREATE POLICY gift_drops_select_scoped ON public.gift_drops
  FOR SELECT TO authenticated
  USING (
    sender_user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'support_agent']))
  );

-- 5.10 installment_plans
DROP POLICY IF EXISTS installment_plans_select_scoped ON public.installment_plans;
CREATE POLICY installment_plans_select_scoped ON public.installment_plans
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin', 'support_agent']))
  );

-- 5.11 order_items
DROP POLICY IF EXISTS order_items_select_scoped ON public.order_items;
CREATE POLICY order_items_select_scoped ON public.order_items
  FOR SELECT TO authenticated
  USING (
    (SELECT private.is_buyer_or_vendor_for_order(order_items.order_id))
    OR (SELECT private.is_assigned_rider_for_order(order_items.order_id))
    OR (SELECT private.is_staff())
  );

-- 5.12 pay_for_me_links
DROP POLICY IF EXISTS pay_for_me_links_select_scoped ON public.pay_for_me_links;
CREATE POLICY pay_for_me_links_select_scoped ON public.pay_for_me_links
  FOR SELECT TO authenticated
  USING (
    requester_user_id = (SELECT auth.uid())
    OR paid_by_user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin', 'support_agent']))
  );

-- 5.13 payment_proofs
CREATE OR REPLACE FUNCTION private.guard_payment_proof_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_privileged_db_role()) THEN
    NEW.status := 'pending';
    NEW.reviewed_by := NULL;
    NEW.review_note := NULL;
    NEW.reviewed_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_payment_proof_insert ON public.payment_proofs;
CREATE TRIGGER trg_guard_payment_proof_insert
  BEFORE INSERT ON public.payment_proofs
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_payment_proof_insert();

DROP POLICY IF EXISTS payment_proofs_select_scoped ON public.payment_proofs;
CREATE POLICY payment_proofs_select_scoped ON public.payment_proofs
  FOR SELECT TO authenticated
  USING (
    payer_user_id = (SELECT auth.uid())
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin']))
  );

DROP POLICY IF EXISTS payment_proofs_buyer_insert ON public.payment_proofs;
CREATE POLICY payment_proofs_buyer_insert ON public.payment_proofs
  FOR INSERT TO authenticated
  WITH CHECK (
    payer_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = payment_proofs.order_id
        AND o.buyer_user_id = (SELECT auth.uid())
        AND o.status IN ('awaiting_payment', 'awaiting_verification', 'deposit_paid')
    )
  );

-- 5.14 pre_dispatch_proofs
DROP POLICY IF EXISTS pre_dispatch_proofs_select_scoped ON public.pre_dispatch_proofs;
CREATE POLICY pre_dispatch_proofs_select_scoped ON public.pre_dispatch_proofs
  FOR SELECT TO authenticated
  USING (
    (SELECT private.is_buyer_or_vendor_for_order(pre_dispatch_proofs.order_id))
    OR (SELECT private.is_assigned_rider_for_order(pre_dispatch_proofs.order_id))
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent']))
  );

-- 5.15 stock_holds
DROP POLICY IF EXISTS stock_holds_select_scoped ON public.stock_holds;
CREATE POLICY stock_holds_select_scoped ON public.stock_holds
  FOR SELECT TO authenticated
  USING (
    (SELECT private.is_buyer_or_vendor_for_order(stock_holds.order_id))
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin']))
  );

-- 5.16 vendor_payouts
DROP POLICY IF EXISTS vendor_payouts_select_scoped ON public.vendor_payouts;
CREATE POLICY vendor_payouts_select_scoped ON public.vendor_payouts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vendors v
      WHERE v.id = vendor_payouts.vendor_id AND v.owner_user_id = (SELECT auth.uid())
    )
    OR (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin', 'ops_manager']))
  );

-- 5.17 vendor_ratings
DROP POLICY IF EXISTS vendor_ratings_select_public ON public.vendor_ratings;
CREATE POLICY vendor_ratings_select_public ON public.vendor_ratings
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.vendors v
      WHERE v.id = vendor_ratings.vendor_id AND v.status = 'active'
    )
    OR rater_user_id = (SELECT auth.uid())
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS vendor_ratings_buyer_insert ON public.vendor_ratings;
CREATE POLICY vendor_ratings_buyer_insert ON public.vendor_ratings
  FOR INSERT TO authenticated
  WITH CHECK (
    rater_user_id = (SELECT auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = vendor_ratings.order_id
        AND o.vendor_id = vendor_ratings.vendor_id
        AND o.buyer_user_id = (SELECT auth.uid())
        AND o.status IN ('delivered', 'completed')
    )
  );

-- -----------------------------------------------------------------------------
-- 6. ONBOARDING SELF-APPROVAL & NDPA CONSENT HARDENING (S10)
-- -----------------------------------------------------------------------------
ALTER TABLE public.onboarding_applications
  ADD COLUMN IF NOT EXISTS ndpa_consent_version TEXT NOT NULL DEFAULT 'NDPA-GAID-2026-v1';

CREATE OR REPLACE FUNCTION private.guard_onboarding_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT (SELECT private.is_privileged_db_role())
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])) THEN
    IF NEW.user_id IS NULL OR NEW.user_id IS DISTINCT FROM (SELECT auth.uid()) THEN
      RAISE EXCEPTION 'Onboarding application must be bound to the authenticated caller';
    END IF;

    IF NEW.ndpa_consent_accepted IS NOT TRUE THEN
      RAISE EXCEPTION 'Explicit NDPA data-processing consent is required';
    END IF;

    NEW.status := 'pending_review';
    NEW.approved_commission_pct := NULL;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_note := NULL;
    NEW.ndpa_consent_at := COALESCE(NEW.ndpa_consent_at, now());
    NEW.ndpa_consent_version := COALESCE(NULLIF(pg_catalog.btrim(NEW.ndpa_consent_version), ''), 'NDPA-GAID-2026-v1');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_onboarding_insert ON public.onboarding_applications;
CREATE TRIGGER trg_guard_onboarding_insert
  BEFORE INSERT ON public.onboarding_applications
  FOR EACH ROW
  EXECUTE FUNCTION private.guard_onboarding_insert();

DROP POLICY IF EXISTS "Users submit own onboarding applications" ON public.onboarding_applications;
CREATE POLICY "Users submit own onboarding applications"
  ON public.onboarding_applications FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND ndpa_consent_accepted = true
  );

DROP POLICY IF EXISTS "Staff manage all onboarding applications" ON public.onboarding_applications;
CREATE POLICY "Staff manage all onboarding applications"
  ON public.onboarding_applications FOR ALL
  TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])))
  WITH CHECK ((SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager'])));

-- -----------------------------------------------------------------------------
-- 10. STORAGE BUCKET RLS PATH BINDING & CUSTOMER POD ACCESS (S8)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Authenticated upload scoped BesideMall files" ON storage.objects;
DROP POLICY IF EXISTS "Staff or owner read private documents" ON storage.objects;

DROP POLICY IF EXISTS "Vendors upload scoped product media" ON storage.objects;
CREATE POLICY "Vendors upload scoped product media"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'product-media'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT
    AND (
      EXISTS (
        SELECT 1 FROM public.vendors v
        WHERE v.owner_user_id = (SELECT auth.uid()) AND v.status IN ('active', 'warning')
      )
      OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'vendor_manager', 'catalog_admin']))
    )
  );

DROP POLICY IF EXISTS "Users upload own receipts and kyc" ON storage.objects;
CREATE POLICY "Users upload own receipts and kyc"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('payment-receipts', 'kyc-documents')
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT
  );

DROP POLICY IF EXISTS "Vendors and riders upload scoped dispatch proofs" ON storage.objects;
CREATE POLICY "Vendors and riders upload scoped dispatch proofs"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'dispatch-proofs'
    AND (storage.foldername(name))[1] = (SELECT auth.uid())::TEXT
    AND (
      EXISTS (SELECT 1 FROM public.vendors v WHERE v.owner_user_id = (SELECT auth.uid()) AND v.status IN ('active', 'warning'))
      OR EXISTS (SELECT 1 FROM public.delivery_agents da WHERE da.user_id = (SELECT auth.uid()) AND da.status = 'active')
      OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead']))
    )
  );

DROP POLICY IF EXISTS "Scoped read private documents and customer POD" ON storage.objects;
CREATE POLICY "Scoped read private documents and customer POD"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    (
      bucket_id IN ('payment-receipts', 'kyc-documents')
      AND (
        owner = (SELECT auth.uid())
        OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin', 'vendor_manager']))
      )
    )
    OR (
      bucket_id = 'dispatch-proofs'
      AND (
        owner = (SELECT auth.uid())
        OR (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead', 'support_agent']))
        OR EXISTS (
          SELECT 1
          FROM public.orders o
          LEFT JOIN public.pre_dispatch_proofs pdp ON pdp.order_id = o.id
          LEFT JOIN public.delivery_assignments da ON da.order_id = o.id
          WHERE o.buyer_user_id = (SELECT auth.uid())
            AND (pdp.photo_path = storage.objects.name OR da.pod_photo_path = storage.objects.name)
        )
      )
    )
  );
