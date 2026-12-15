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
-- 7. ORDER CONSTRAINTS, SERVER-SIDE QUOTE & HARDENED ORDER CREATION (S2)
-- -----------------------------------------------------------------------------
UPDATE public.product_variants
SET price_delta_kobo = 0
WHERE price_delta_kobo < 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_variant_price_delta_non_negative'
      AND conrelid = 'public.product_variants'::regclass
  ) THEN
    ALTER TABLE public.product_variants
      ADD CONSTRAINT chk_variant_price_delta_non_negative CHECK (price_delta_kobo >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_orders_positive_total'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT chk_orders_positive_total CHECK (total_kobo > 0) NOT VALID;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'orders_status_check'
      AND conrelid = 'public.orders'::regclass
  ) THEN
    ALTER TABLE public.orders DROP CONSTRAINT orders_status_check;
  END IF;
END $$;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_status_check CHECK (
    status IN (
      'awaiting_payment', 'awaiting_verification', 'paid', 'deposit_paid', 'pool_waiting',
      'vendor_accepted', 'preparing', 'ready_for_prep', 'ready_for_pickup',
      'rider_assigned', 'picked_up', 'in_transit', 'delivered', 'completed',
      'disputed', 'cancelled', 'vendor_rejected', 'failed_delivery', 'refunded', 'refunded_wallet'
    )
  );

CREATE OR REPLACE FUNCTION public.quote_cart(
  p_items JSONB,
  p_delivery_zone_code TEXT,
  p_delivery_state TEXT,
  p_include_gift_wrap BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_zone RECORD;
  v_plat RECORD;
  v_item JSONB;
  v_variant RECORD;
  v_qty INT;
  v_unit_price_kobo BIGINT;
  v_line_total_kobo BIGINT;
  v_subtotal_kobo BIGINT := 0;
  v_total_weight_grams BIGINT := 0;
  v_extra_grams BIGINT;
  v_delivery_fee_kobo BIGINT := 0;
  v_wrap_fee_kobo BIGINT := 0;
  v_lines JSONB := '[]'::jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_items IS NULL OR pg_catalog.jsonb_typeof(p_items) <> 'array' OR pg_catalog.jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Cart items array is required';
  END IF;

  IF p_delivery_zone_code IS NULL OR pg_catalog.btrim(p_delivery_zone_code) = '' THEN
    RAISE EXCEPTION 'Delivery zone code is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_zone FROM public.delivery_zones WHERE code = p_delivery_zone_code AND is_active = true;
  IF v_zone IS NULL THEN
    RAISE EXCEPTION 'Invalid or inactive delivery zone: %', p_delivery_zone_code;
  END IF;

  IF p_delivery_state IS NULL OR NOT (p_delivery_state = ANY(v_zone.states)) THEN
    RAISE EXCEPTION 'Delivery state % is not served by zone %', p_delivery_state, v_zone.code;
  END IF;

  FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(p_items)
  LOOP
    v_qty := COALESCE((v_item ->> 'qty')::INT, 0);
    IF v_qty < 1 OR v_qty > 100 THEN
      RAISE EXCEPTION 'Each line quantity must be between 1 and 100';
    END IF;

    SELECT pv.*, p.id AS p_id, p.vendor_id AS p_vendor_id, p.title AS p_title,
           p.solo_price_kobo, p.is_perishable, p.allowed_zone_codes,
           p.is_published, p.moderation_status, v.status AS vendor_status
    INTO v_variant
    FROM public.product_variants pv
    JOIN public.products p ON p.id = pv.product_id
    JOIN public.vendors v ON v.id = p.vendor_id
    WHERE pv.id = (v_item ->> 'variant_id')::UUID;

    IF v_variant IS NULL THEN
      RAISE EXCEPTION 'Variant not found';
    END IF;
    IF NOT v_variant.is_active OR NOT v_variant.is_published
       OR v_variant.moderation_status <> 'active' OR v_variant.vendor_status <> 'active' THEN
      RAISE EXCEPTION 'Product % is not currently available', v_variant.p_title;
    END IF;
    IF v_variant.is_perishable AND (
         NOT v_zone.supports_perishables
         OR (v_variant.allowed_zone_codes IS NOT NULL AND NOT (v_zone.code = ANY(v_variant.allowed_zone_codes)))
       ) THEN
      RAISE EXCEPTION 'Perishable item % cannot ship to zone %', v_variant.p_title, v_zone.code;
    END IF;

    v_unit_price_kobo := v_variant.solo_price_kobo + v_variant.price_delta_kobo;
    IF v_unit_price_kobo <= 0 THEN
      RAISE EXCEPTION 'Invalid unit price for product %', v_variant.p_title;
    END IF;

    v_line_total_kobo := v_unit_price_kobo * v_qty;
    v_subtotal_kobo := v_subtotal_kobo + v_line_total_kobo;
    v_total_weight_grams := v_total_weight_grams + (v_variant.weight_grams * v_qty);

    v_lines := v_lines || jsonb_build_object(
      'variant_id', v_variant.id,
      'product_id', v_variant.p_id,
      'vendor_id', v_variant.p_vendor_id,
      'title', v_variant.p_title,
      'label', v_variant.label,
      'qty', v_qty,
      'unit_price_kobo', v_unit_price_kobo,
      'line_total_kobo', v_line_total_kobo,
      'weight_grams', v_variant.weight_grams * v_qty
    );
  END LOOP;

  IF NOT (v_zone.is_hub_pickup AND v_zone.base_fee_kobo = 0 AND v_zone.per_kg_fee_kobo = 0) THEN
    v_extra_grams := GREATEST(0, v_total_weight_grams - 2000);
    v_delivery_fee_kobo := v_zone.base_fee_kobo
      + pg_catalog.round((v_extra_grams * v_zone.per_kg_fee_kobo)::NUMERIC / 1000)::BIGINT;
  END IF;

  IF p_include_gift_wrap THEN
    v_wrap_fee_kobo := COALESCE(v_plat.gift_wrap_fee_kobo, 0);
  END IF;

  RETURN jsonb_build_object(
    'zone_code', v_zone.code,
    'zone_name', v_zone.name,
    'delivery_state', p_delivery_state,
    'subtotal_kobo', v_subtotal_kobo,
    'delivery_fee_kobo', v_delivery_fee_kobo,
    'gift_wrap_fee_kobo', v_wrap_fee_kobo,
    'total_kobo', v_subtotal_kobo + v_delivery_fee_kobo + v_wrap_fee_kobo,
    'total_weight_grams', v_total_weight_grams,
    'vehicle_type', CASE
      WHEN (v_total_weight_grams::NUMERIC / 1000.0) > COALESCE(v_plat.max_bike_weight_kg, 25.00) THEN 'van'
      ELSE 'bike'
    END,
    'lines', v_lines
  );
END;
$$;

-- Drop legacy 13-arg overload so no vulnerable overload remains
DROP FUNCTION IF EXISTS public.create_order_with_stock_hold(
  UUID, UUID, TEXT, UUID, INT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN
);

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
  p_include_gift_wrap BOOLEAN DEFAULT false,
  p_pool_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_variant RECORD;
  v_zone RECORD;
  v_plat RECORD;
  v_inst RECORD;
  v_override RECORD;
  v_pool RECORD;
  v_unit_price_kobo BIGINT;
  v_subtotal_kobo BIGINT;
  v_total_weight_grams BIGINT;
  v_extra_grams BIGINT;
  v_delivery_fee_kobo BIGINT := 0;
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
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_buyer_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])) THEN
    RAISE EXCEPTION 'Unauthorized: buyer user mismatch';
  END IF;

  IF p_qty IS NULL OR p_qty < 1 OR p_qty > 100 THEN
    RAISE EXCEPTION 'Quantity must be between 1 and 100';
  END IF;

  IF p_delivery_zone_code IS NULL OR pg_catalog.btrim(p_delivery_zone_code) = '' THEN
    RAISE EXCEPTION 'Delivery zone code is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_inst FROM public.installment_settings WHERE id = 1;

  SELECT * INTO v_zone
  FROM public.delivery_zones
  WHERE code = p_delivery_zone_code AND is_active = true;

  IF v_zone IS NULL THEN
    RAISE EXCEPTION 'Delivery zone % is invalid or inactive', p_delivery_zone_code;
  END IF;

  IF p_delivery_state IS NULL OR NOT (p_delivery_state = ANY(v_zone.states)) THEN
    RAISE EXCEPTION 'Delivery state % is not supported by zone %', p_delivery_state, v_zone.code;
  END IF;

  SELECT pv.*, p.id AS p_id, p.vendor_id AS p_vendor_id, p.title AS p_title,
         p.solo_price_kobo, p.group_price_kobo, p.allow_lock_pay, p.allow_gift_drop,
         p.is_perishable, p.allowed_zone_codes, p.is_published, p.moderation_status,
         v.status AS vendor_status
  INTO v_variant
  FROM public.product_variants pv
  JOIN public.products p ON p.id = pv.product_id
  JOIN public.vendors v ON v.id = p.vendor_id
  WHERE pv.id = p_variant_id
  FOR UPDATE OF pv;

  IF v_variant IS NULL THEN
    RAISE EXCEPTION 'Product variant not found';
  END IF;

  -- Never trust caller-supplied vendor_id; enforce exact DB match
  IF p_vendor_id IS NOT NULL AND p_vendor_id IS DISTINCT FROM v_variant.p_vendor_id THEN
    RAISE EXCEPTION 'Vendor mismatch for selected product variant';
  END IF;

  IF NOT v_variant.is_active THEN
    RAISE EXCEPTION 'Product variant is inactive';
  END IF;

  IF NOT v_variant.is_published OR v_variant.moderation_status <> 'active' THEN
    RAISE EXCEPTION 'Product is not published and active';
  END IF;

  IF v_variant.vendor_status <> 'active' THEN
    RAISE EXCEPTION 'Vendor is not active';
  END IF;

  IF (v_variant.stock_qty - v_variant.reserved_qty) < p_qty THEN
    RAISE EXCEPTION 'Insufficient available stock';
  END IF;

  IF v_variant.is_perishable THEN
    IF NOT v_zone.supports_perishables THEN
      RAISE EXCEPTION 'Perishable item cannot ship to zone %', v_zone.code;
    END IF;
    IF v_variant.allowed_zone_codes IS NOT NULL
       AND NOT (v_zone.code = ANY(v_variant.allowed_zone_codes)) THEN
      RAISE EXCEPTION 'Perishable item restricted from zone %', v_zone.code;
    END IF;
  END IF;

  -- Validate order-mode permissions strictly from database state
  IF p_order_mode = 'group_buy' THEN
    IF v_variant.group_price_kobo IS NULL THEN
      RAISE EXCEPTION 'Product does not support group buying';
    END IF;
    IF p_pool_id IS NULL THEN
      RAISE EXCEPTION 'Valid open group pool ID is required for group_buy orders';
    END IF;

    SELECT gp.* INTO v_pool
    FROM public.group_buy_pools gp
    JOIN public.group_buy_members gm ON gm.pool_id = gp.id
    WHERE gp.id = p_pool_id
      AND gp.product_id = v_variant.p_id
      AND gp.status = 'open'
      AND gp.expires_at > now()
      AND gm.user_id = p_buyer_user_id;

    IF v_pool IS NULL THEN
      RAISE EXCEPTION 'Active membership in an open group pool for this product is required';
    END IF;
  END IF;

  IF p_order_mode = 'lock_pay' THEN
    IF v_inst IS NULL OR NOT v_inst.is_enabled THEN
      RAISE EXCEPTION 'Lock & Pay installments are currently disabled';
    END IF;
    IF NOT v_variant.allow_lock_pay THEN
      RAISE EXCEPTION 'Selected product does not permit Lock & Pay';
    END IF;
  END IF;

  IF p_order_mode IN ('gift_direct', 'gift_claim', 'chip_in_gift') AND NOT v_variant.allow_gift_drop THEN
    RAISE EXCEPTION 'Selected product does not permit Gift Drop mode';
  END IF;

  v_unit_price_kobo := CASE
    WHEN p_order_mode = 'group_buy' THEN v_variant.group_price_kobo + v_variant.price_delta_kobo
    ELSE v_variant.solo_price_kobo + v_variant.price_delta_kobo
  END;

  IF v_unit_price_kobo <= 0 THEN
    RAISE EXCEPTION 'Invalid computed unit price';
  END IF;

  v_subtotal_kobo := v_unit_price_kobo * p_qty;
  v_total_weight_grams := v_variant.weight_grams * p_qty;

  IF NOT (v_zone.is_hub_pickup AND v_zone.base_fee_kobo = 0 AND v_zone.per_kg_fee_kobo = 0) THEN
    v_extra_grams := GREATEST(0, v_total_weight_grams - 2000);
    v_delivery_fee_kobo := v_zone.base_fee_kobo
      + pg_catalog.round((v_extra_grams * v_zone.per_kg_fee_kobo)::NUMERIC / 1000)::BIGINT;
  END IF;

  IF p_include_gift_wrap THEN
    v_wrap_fee_kobo := COALESCE(v_plat.gift_wrap_fee_kobo, 0);
  END IF;

  v_total_kobo := v_subtotal_kobo + v_delivery_fee_kobo + v_wrap_fee_kobo;
  IF v_total_kobo <= 0 THEN
    RAISE EXCEPTION 'Invalid computed order total';
  END IF;

  IF p_order_mode = 'lock_pay' AND v_total_kobo < COALESCE(v_inst.min_order_amount_kobo, 0) THEN
    RAISE EXCEPTION 'Order total is below the Lock & Pay minimum threshold';
  END IF;

  v_order_number := 'BM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 8));
  v_pay_ref := 'BM-PAY-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 10));
  v_hold_expires := now() + (COALESCE(v_plat.stock_hold_minutes, 60) || ' minutes')::INTERVAL;

  INSERT INTO public.orders (
    order_number, buyer_user_id, vendor_id, order_mode, status,
    delivery_zone_code, delivery_state, delivery_city, delivery_address,
    recipient_name, recipient_phone, hide_prices_from_recipient,
    subtotal_kobo, delivery_fee_kobo, gift_wrap_fee_kobo, total_kobo,
    total_weight_grams, payment_reference
  )
  VALUES (
    v_order_number, p_buyer_user_id, v_variant.p_vendor_id, p_order_mode, 'awaiting_payment',
    v_zone.code, p_delivery_state, p_delivery_city, p_delivery_address,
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

    v_deposit_kobo := pg_catalog.round((v_total_kobo * v_deposit_pct) / 100.0)::BIGINT;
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
    v_gift_code := 'BM-GIFT-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 12));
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
    v_pfm_code := 'BM-PFM-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 12));
    INSERT INTO public.pay_for_me_links (share_code, requester_user_id, order_id, expires_at)
    VALUES (v_pfm_code, p_buyer_user_id, v_order_id, v_hold_expires);
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order_id,
    'order_number', v_order_number,
    'vendor_id', v_variant.p_vendor_id,
    'payment_reference', v_pay_ref,
    'subtotal_kobo', v_subtotal_kobo,
    'delivery_fee_kobo', v_delivery_fee_kobo,
    'gift_wrap_fee_kobo', v_wrap_fee_kobo,
    'total_kobo', v_total_kobo,
    'total_weight_grams', v_total_weight_grams,
    'gift_code', v_gift_code,
    'pay_for_me_code', v_pfm_code
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 8. CRYPTOGRAPHIC 6-DIGIT HANDOFF CODES, LOCKOUT & STATUS GATES (S1 & S9)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.generate_secure_6digit_code()
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_bytes BYTEA;
  v_num BIGINT;
BEGIN
  v_bytes := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
  v_num := (
    (pg_catalog.get_byte(v_bytes, 0)::BIGINT << 24)
    | (pg_catalog.get_byte(v_bytes, 1)::BIGINT << 16)
    | (pg_catalog.get_byte(v_bytes, 2)::BIGINT << 8)
    | pg_catalog.get_byte(v_bytes, 3)::BIGINT
  );
  RETURN pg_catalog.lpad(((v_num % 900000) + 100000)::TEXT, 6, '0');
END;
$$;

CREATE OR REPLACE FUNCTION private.hash_handoff_code(p_assignment_id UUID, p_code TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT pg_catalog.encode(
    pg_catalog.sha256(
      pg_catalog.convert_to(p_assignment_id::TEXT || ':' || pg_catalog.btrim(p_code), 'UTF8')
    ),
    'hex'
  );
$$;

REVOKE ALL ON FUNCTION private.generate_secure_6digit_code() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.hash_handoff_code(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- 8.1 vendor_mark_ready_for_pickup (null-safe auth, status gate, hashed 6-digit codes)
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
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_photo_path IS NULL OR pg_catalog.btrim(p_photo_path) = '' THEN
    RAISE EXCEPTION 'Pre-dispatch photo path is required';
  END IF;

  IF p_measured_weight_grams IS NULL OR p_measured_weight_grams <= 0 THEN
    RAISE EXCEPTION 'Valid positive measured weight in grams is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  SELECT o.*, v.owner_user_id
  INTO v_order
  FROM public.orders o
  JOIN public.vendors v ON v.id = o.vendor_id
  WHERE o.id = p_order_id
  FOR UPDATE OF o;

  IF v_order IS NULL THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  IF v_order.owner_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RAISE EXCEPTION 'Only the assigned vendor or ops staff can mark this order ready';
  END IF;

  IF v_order.status NOT IN ('paid', 'ready_for_prep', 'vendor_accepted', 'preparing') THEN
    RAISE EXCEPTION 'Order status % cannot be marked ready for pickup', v_order.status;
  END IF;

  SELECT * INTO v_existing_assign
  FROM public.delivery_assignments
  WHERE order_id = p_order_id
  FOR UPDATE;

  IF v_existing_assign IS NOT NULL
     AND v_existing_assign.status IN ('accepted', 'en_route_pickup', 'picked_up', 'in_transit', 'delivered') THEN
    RAISE EXCEPTION 'Delivery assignment is already % and cannot be reset', v_existing_assign.status;
  END IF;

  v_shortfall_pct := ((v_order.total_weight_grams - p_measured_weight_grams)::NUMERIC / GREATEST(1, v_order.total_weight_grams)) * 100.0;
  v_flagged := v_shortfall_pct > COALESCE(v_plat.weight_tolerance_pct, 2.00);

  INSERT INTO public.pre_dispatch_proofs (
    order_id, vendor_id, photo_path, measured_weight_grams, weight_variance_flagged, notes
  )
  VALUES (
    p_order_id, v_order.vendor_id, p_photo_path, p_measured_weight_grams, v_flagged, p_notes
  )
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

  UPDATE public.orders
  SET status = 'ready_for_pickup', updated_at = now()
  WHERE id = p_order_id;

  -- Deliver the 6-digit recipient PIN privately to the buyer only (never returned to vendor)
  INSERT INTO public.notifications (
    recipient_user_id, audience_role, channel, title, body, priority
  )
  VALUES (
    v_order.buyer_user_id,
    'direct',
    'in_app',
    'Delivery PIN for Order ' || v_order.order_number,
    'Your order is packed and awaiting rider pickup. Share your 6-digit delivery PIN (' || v_delivery_pin || ') only when your parcel arrives.',
    'high'
  );

  RETURN jsonb_build_object(
    'assignment_id', v_assignment_id,
    'pickup_handover_code', v_pickup_code,
    'weight_variance_flagged', v_flagged
  );
END;
$$;

-- 8.2 rider_accept_assignment (null-safe auth, status gate)
CREATE OR REPLACE FUNCTION public.rider_accept_assignment(p_assignment_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_agent RECORD;
  v_assign RECORD;
  v_order RECORD;
  v_plat RECORD;
  v_total_kg NUMERIC(10,2);
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_agent FROM public.delivery_agents WHERE user_id = v_uid;

  IF v_agent IS NULL OR v_agent.status <> 'active' OR NOT v_agent.is_available THEN
    RAISE EXCEPTION 'Only active available Delivery Agents can accept jobs';
  END IF;

  SELECT * INTO v_assign
  FROM public.delivery_assignments
  WHERE id = p_assignment_id AND status = 'broadcasting' AND agent_id IS NULL
  FOR UPDATE SKIP LOCKED;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Job already claimed by another rider or unavailable';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_assign.order_id FOR UPDATE;
  IF v_order.status <> 'ready_for_pickup' THEN
    RAISE EXCEPTION 'Order status % is not open for rider acceptance', v_order.status;
  END IF;

  v_total_kg := v_order.total_weight_grams::NUMERIC / 1000.0;
  IF v_total_kg > COALESCE(v_plat.max_bike_weight_kg, 25.00) AND v_agent.vehicle_type = 'bike' THEN
    RAISE EXCEPTION 'Order weight (% kg) exceeds max bike limit (% kg); Car/Van required', v_total_kg, v_plat.max_bike_weight_kg;
  END IF;

  IF v_order.hide_prices_from_recipient AND NOT v_agent.is_gift_eligible THEN
    RAISE EXCEPTION 'Gift Drop orders require Gift-Eligible rider status';
  END IF;

  UPDATE public.delivery_assignments
  SET agent_id = v_agent.id,
      status = 'accepted',
      accepted_at = now()
  WHERE id = v_assign.id;

  UPDATE public.orders
  SET status = 'rider_assigned', updated_at = now()
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'assignment_id', v_assign.id,
    'order_id', v_order.id,
    'agent_name', v_agent.full_name,
    'plate_number', v_agent.plate_number
  );
END;
$$;

-- 8.3 rider_confirm_pickup (null-safe auth, status gate, hashed 6-digit code, persistent 5-attempt lockout)
CREATE OR REPLACE FUNCTION public.rider_confirm_pickup(
  p_assignment_id UUID,
  p_pickup_code TEXT,
  p_condition TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_assign RECORD;
  v_expected_hash TEXT;
  v_supplied_hash TEXT;
  v_next_attempts INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_condition NOT IN ('intact', 'minor_issue') THEN
    RAISE EXCEPTION 'Invalid pickup condition';
  END IF;

  SELECT da.* INTO v_assign
  FROM public.delivery_assignments da
  JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE da.id = p_assignment_id
    AND ag.user_id = v_uid
    AND ag.status = 'active'
  FOR UPDATE OF da;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Assigned delivery not found';
  END IF;

  IF v_assign.status NOT IN ('accepted', 'en_route_pickup') THEN
    RAISE EXCEPTION 'Pickup can only be confirmed when status is accepted or en_route_pickup (current: %)', v_assign.status;
  END IF;

  IF v_assign.pickup_locked_at IS NOT NULL OR v_assign.pickup_attempts >= 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'locked', true,
      'attempts_remaining', 0,
      'error', 'Pickup code locked after 5 failed attempts; contact Operations'
    );
  END IF;

  v_expected_hash := v_assign.pickup_code_hash;
  v_supplied_hash := private.hash_handoff_code(v_assign.id, COALESCE(p_pickup_code, ''));

  IF v_expected_hash IS NULL OR v_supplied_hash IS DISTINCT FROM v_expected_hash THEN
    v_next_attempts := v_assign.pickup_attempts + 1;
    UPDATE public.delivery_assignments
    SET pickup_attempts = v_next_attempts,
        pickup_locked_at = CASE WHEN v_next_attempts >= 5 THEN now() ELSE NULL END
    WHERE id = v_assign.id;

    RETURN jsonb_build_object(
      'ok', false,
      'locked', v_next_attempts >= 5,
      'attempts_remaining', GREATEST(0, 5 - v_next_attempts),
      'error', CASE
        WHEN v_next_attempts >= 5 THEN 'Pickup code locked after 5 failed attempts; contact Operations'
        ELSE 'Invalid 6-digit vendor pickup handover code'
      END
    );
  END IF;

  UPDATE public.delivery_assignments
  SET status = 'in_transit',
      pickup_condition = p_condition,
      picked_up_at = now()
  WHERE id = v_assign.id;

  UPDATE public.orders
  SET status = 'in_transit', updated_at = now()
  WHERE id = v_assign.order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'assignment_id', v_assign.id,
    'picked_up_at', now()
  );
END;
$$;

-- 8.4 rider_complete_delivery (null-safe auth, strict in_transit gate, hashed 6-digit PIN, persistent 5-attempt lockout)
CREATE OR REPLACE FUNCTION public.rider_complete_delivery(
  p_assignment_id UUID,
  p_delivery_pin TEXT,
  p_pod_photo_path TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_assign RECORD;
  v_plat RECORD;
  v_escrow_release TIMESTAMPTZ;
  v_expected_hash TEXT;
  v_supplied_hash TEXT;
  v_next_attempts INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_pod_photo_path IS NULL OR pg_catalog.btrim(p_pod_photo_path) = '' THEN
    RAISE EXCEPTION 'Proof-of-delivery photo path is required';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;

  SELECT da.* INTO v_assign
  FROM public.delivery_assignments da
  JOIN public.delivery_agents ag ON ag.id = da.agent_id
  WHERE da.id = p_assignment_id
    AND ag.user_id = v_uid
    AND ag.status = 'active'
  FOR UPDATE OF da;

  IF v_assign IS NULL THEN
    RAISE EXCEPTION 'Assigned delivery not found';
  END IF;

  IF v_assign.status <> 'in_transit' THEN
    RAISE EXCEPTION 'Delivery can only be completed from in_transit status (current: %)', v_assign.status;
  END IF;

  IF v_assign.delivery_pin_locked_at IS NOT NULL OR v_assign.delivery_pin_attempts >= 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'locked', true,
      'attempts_remaining', 0,
      'error', 'Delivery PIN locked after 5 failed attempts; contact Operations'
    );
  END IF;

  v_expected_hash := v_assign.delivery_pin_hash;
  v_supplied_hash := private.hash_handoff_code(v_assign.id, COALESCE(p_delivery_pin, ''));

  IF v_expected_hash IS NULL OR v_supplied_hash IS DISTINCT FROM v_expected_hash THEN
    v_next_attempts := v_assign.delivery_pin_attempts + 1;
    UPDATE public.delivery_assignments
    SET delivery_pin_attempts = v_next_attempts,
        delivery_pin_locked_at = CASE WHEN v_next_attempts >= 5 THEN now() ELSE NULL END
    WHERE id = v_assign.id;

    RETURN jsonb_build_object(
      'ok', false,
      'locked', v_next_attempts >= 5,
      'attempts_remaining', GREATEST(0, 5 - v_next_attempts),
      'error', CASE
        WHEN v_next_attempts >= 5 THEN 'Delivery PIN locked after 5 failed attempts; contact Operations'
        ELSE 'Invalid 6-digit recipient delivery PIN'
      END
    );
  END IF;

  v_escrow_release := now() + (COALESCE(v_plat.escrow_inspection_hours, 24) || ' hours')::INTERVAL;

  UPDATE public.delivery_assignments
  SET status = 'delivered',
      pod_photo_path = p_pod_photo_path,
      delivered_at = now()
  WHERE id = v_assign.id;

  UPDATE public.orders
  SET status = 'delivered',
      escrow_release_at = v_escrow_release,
      updated_at = now()
  WHERE id = v_assign.order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'assignment_id', v_assign.id,
    'escrow_release_at', v_escrow_release
  );
END;
$$;

-- 8.5 claim_gift_drop (authenticated, rate-limited, expiry & paid-order enforced)
CREATE TABLE IF NOT EXISTS public.gift_claim_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gift_claim_attempts_user_time
  ON public.gift_claim_attempts (user_id, attempted_at DESC);

ALTER TABLE public.gift_claim_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gift_claim_attempts_staff_read ON public.gift_claim_attempts;
CREATE POLICY gift_claim_attempts_staff_read ON public.gift_claim_attempts
  FOR SELECT TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager'])));

CREATE OR REPLACE FUNCTION public.claim_gift_drop(
  p_gift_code TEXT,
  p_recipient_name TEXT,
  p_recipient_phone TEXT,
  p_state TEXT,
  p_city TEXT,
  p_address TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_recent_attempts INT;
  v_gift RECORD;
  v_order RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to claim a Gift Drop';
  END IF;

  SELECT COUNT(*) INTO v_recent_attempts
  FROM public.gift_claim_attempts
  WHERE user_id = v_uid
    AND attempted_at > now() - INTERVAL '15 minutes';

  IF v_recent_attempts >= 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Too many gift claim attempts. Please wait 15 minutes and try again.'
    );
  END IF;

  INSERT INTO public.gift_claim_attempts (user_id) VALUES (v_uid);

  SELECT * INTO v_gift
  FROM public.gift_drops
  WHERE gift_code = pg_catalog.upper(pg_catalog.btrim(COALESCE(p_gift_code, '')))
  FOR UPDATE;

  IF v_gift IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Gift code not found');
  END IF;

  IF v_gift.expires_at IS NOT NULL AND v_gift.expires_at <= now() THEN
    UPDATE public.gift_drops
    SET claim_status = 'expired'
    WHERE id = v_gift.id AND claim_status = 'unclaimed';

    RETURN jsonb_build_object('ok', false, 'error', 'Gift code has expired');
  END IF;

  IF v_gift.claim_status <> 'unclaimed' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Gift has already been claimed or expired');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_gift.order_id FOR UPDATE;
  IF v_order IS NULL OR v_order.status IN ('awaiting_payment', 'awaiting_verification', 'cancelled', 'refunded', 'refunded_wallet') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Gift order is not paid and ready to claim');
  END IF;

  UPDATE public.gift_drops
  SET recipient_name = p_recipient_name,
      recipient_phone = p_recipient_phone,
      claim_status = 'claimed',
      claimed_at = now()
  WHERE id = v_gift.id;

  UPDATE public.orders
  SET recipient_name = p_recipient_name,
      recipient_phone = p_recipient_phone,
      delivery_state = p_state,
      delivery_city = p_city,
      delivery_address = p_address,
      updated_at = now()
  WHERE id = v_gift.order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'gift_code', v_gift.gift_code,
    'claim_status', 'claimed',
    'sender_display_name', v_gift.sender_display_name,
    'gift_message', v_gift.gift_message
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. ENFORCEABLE MAKER-CHECKER, HARDENED PAYMENT PROOF & TRANSACTIONAL WEBHOOK (S3, S11, S12)
-- -----------------------------------------------------------------------------
ALTER TABLE public.maker_checker_approvals
  ADD COLUMN IF NOT EXISTS executed_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "Staff manage maker checker queue" ON public.maker_checker_approvals;
DROP POLICY IF EXISTS maker_checker_scoped_select ON public.maker_checker_approvals;
CREATE POLICY maker_checker_scoped_select ON public.maker_checker_approvals
  FOR SELECT TO authenticated
  USING ((SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin'])));

CREATE OR REPLACE FUNCTION public.request_maker_checker_approval(
  p_action_type TEXT,
  p_entity_id TEXT,
  p_summary TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: authorized finance/ops staff required to initiate maker-checker request';
  END IF;

  INSERT INTO public.maker_checker_approvals (
    action_type, entity_id, summary, payload, maker_user_id, status
  )
  VALUES (
    p_action_type, p_entity_id, p_summary, COALESCE(p_payload, '{}'::jsonb), v_uid, 'pending_second_approval'
  )
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'maker_checker_requested_' || p_action_type, 'maker_checker_approval', v_id::TEXT, p_summary);

  RETURN jsonb_build_object('approval_id', v_id, 'status', 'pending_second_approval', 'maker_user_id', v_uid);
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_maker_checker_approval(
  p_approval_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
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

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner or Finance role required to approve maker-checker requests';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision: must be approved or rejected';
  END IF;

  SELECT * INTO v_row
  FROM public.maker_checker_approvals
  WHERE id = p_approval_id
  FOR UPDATE;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Maker-checker approval request not found';
  END IF;

  IF v_row.status <> 'pending_second_approval' THEN
    RAISE EXCEPTION 'Request is already %', v_row.status;
  END IF;

  IF v_row.maker_user_id IS NOT DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Dual-control violation: maker cannot approve or reject their own request';
  END IF;

  UPDATE public.maker_checker_approvals
  SET checker_user_id = v_uid,
      status = p_decision,
      checker_note = p_note,
      decided_at = now()
  WHERE id = p_approval_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'maker_checker_' || p_decision, 'maker_checker_approval', p_approval_id::TEXT, p_note);

  RETURN jsonb_build_object(
    'approval_id', p_approval_id,
    'status', p_decision,
    'checker_user_id', v_uid
  );
END;
$$;

DROP FUNCTION IF EXISTS private.consume_maker_checker_approval(UUID, TEXT, TEXT);
CREATE OR REPLACE FUNCTION private.consume_maker_checker_approval(
  p_approval_id UUID,
  p_expected_action TEXT,
  p_expected_entity_id TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF p_approval_id IS NULL THEN
    RAISE EXCEPTION 'Maker-checker approval_id is required for action %', p_expected_action;
  END IF;

  SELECT * INTO v_row
  FROM public.maker_checker_approvals
  WHERE id = p_approval_id
  FOR UPDATE;

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Maker-checker approval % not found', p_approval_id;
  END IF;

  IF v_row.status <> 'approved' OR v_row.checker_user_id IS NULL OR v_row.checker_user_id IS NOT DISTINCT FROM v_row.maker_user_id THEN
    RAISE EXCEPTION 'Maker-checker approval % is not validly approved by a distinct checker', p_approval_id;
  END IF;

  IF v_row.executed_at IS NOT NULL THEN
    RAISE EXCEPTION 'Maker-checker approval % has already been consumed', p_approval_id;
  END IF;

  IF v_row.action_type IS DISTINCT FROM p_expected_action OR v_row.entity_id IS DISTINCT FROM p_expected_entity_id THEN
    RAISE EXCEPTION 'Maker-checker approval % does not match expected action/entity', p_approval_id;
  END IF;

  UPDATE public.maker_checker_approvals
  SET executed_at = now()
  WHERE id = p_approval_id;
END;
$$;

REVOKE ALL ON FUNCTION private.consume_maker_checker_approval(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.execute_manual_ledger_credit(
  p_approval_id UUID,
  p_user_id UUID,
  p_delta_kobo BIGINT,
  p_note TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_new_balance BIGINT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Forbidden: Owner or Finance role required';
  END IF;

  PERFORM private.consume_maker_checker_approval(p_approval_id, 'manual_ledger_credit', p_user_id::TEXT);

  v_new_balance := public.credit_wallet_ledger(
    p_user_id,
    'mc-credit-' || p_approval_id::TEXT,
    'admin_adjustment',
    p_delta_kobo,
    p_approval_id::TEXT,
    COALESCE(p_note, 'Maker-checker approved wallet adjustment')
  );

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'execute_manual_ledger_credit', 'wallet_ledger', p_user_id::TEXT, 'Approval ' || p_approval_id::TEXT);

  RETURN jsonb_build_object('ok', true, 'user_id', p_user_id, 'balance_after_kobo', v_new_balance);
END;
$$;

-- Drop legacy 6-arg resolve_order_dispute and replace with maker-checker gated version
DROP FUNCTION IF EXISTS public.resolve_order_dispute(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT);

CREATE OR REPLACE FUNCTION public.resolve_order_dispute(
  p_dispute_id UUID,
  p_fault_party TEXT,
  p_return_shipping_payer TEXT,
  p_return_shipping_kobo BIGINT,
  p_refund_kobo BIGINT,
  p_note TEXT,
  p_approval_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_dispute RECORD;
  v_order RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Insufficient permission to resolve dispute';
  END IF;

  SELECT * INTO v_dispute FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF v_dispute IS NULL THEN RAISE EXCEPTION 'Dispute not found'; END IF;
  IF v_dispute.status NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'Dispute is already resolved (%)', v_dispute.status;
  END IF;

  -- High-value refunds (>= NGN 50,000 = 5,000,000 kobo) require distinct maker-checker approval
  IF GREATEST(0, COALESCE(p_refund_kobo, 0)) >= 5000000 THEN
    PERFORM private.consume_maker_checker_approval(p_approval_id, 'high_value_refund', p_dispute_id::TEXT);
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_dispute.order_id FOR UPDATE;

  UPDATE public.disputes
  SET fault_party = p_fault_party,
      return_shipping_payer = p_return_shipping_payer,
      return_shipping_kobo = GREATEST(0, COALESCE(p_return_shipping_kobo, 0)),
      refund_kobo = GREATEST(0, COALESCE(p_refund_kobo, 0)),
      status = CASE WHEN COALESCE(p_refund_kobo, 0) > 0 THEN 'resolved_refund' ELSE 'resolved_released' END,
      resolution_note = p_note,
      resolved_by = v_uid,
      resolved_at = now()
  WHERE id = p_dispute_id;

  IF COALESCE(p_refund_kobo, 0) > 0 THEN
    PERFORM public.credit_wallet_ledger(
      v_order.buyer_user_id,
      'dispute-refund-' || p_dispute_id::TEXT,
      'dispute_refund',
      p_refund_kobo,
      v_order.order_number,
      'Dispute refund (' || p_return_shipping_payer || ' pays return shipping)'
    );
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'resolve_dispute', 'dispute', p_dispute_id::TEXT, p_note);

  RETURN jsonb_build_object('dispute_id', p_dispute_id, 'return_shipping_payer', p_return_shipping_payer);
END;
$$;

-- Harden adjudicate_rider_query with null-safe auth & narrow roles
CREATE OR REPLACE FUNCTION public.adjudicate_rider_query(
  p_query_id UUID,
  p_verdict TEXT,
  p_fine_kobo BIGINT DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_query RECORD;
  v_plat RECORD;
  v_strikes INT;
  v_new_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'logistics_lead'])) THEN
    RAISE EXCEPTION 'Only Owner, Ops Manager, or Logistics Lead can adjudicate rider queries';
  END IF;

  IF p_verdict NOT IN ('cleared', 'warning_strike', 'fine_deducted', 'suspended', 'blacklisted') THEN
    RAISE EXCEPTION 'Invalid query verdict';
  END IF;

  SELECT * INTO v_plat FROM public.platform_settings WHERE id = 1;
  SELECT * INTO v_query FROM public.delivery_agent_queries WHERE id = p_query_id FOR UPDATE;
  IF v_query IS NULL THEN RAISE EXCEPTION 'Query not found'; END IF;
  IF v_query.status = 'resolved' THEN RAISE EXCEPTION 'Query already resolved'; END IF;

  UPDATE public.delivery_agent_queries
  SET status = 'resolved',
      verdict = p_verdict,
      fine_kobo = GREATEST(0, COALESCE(p_fine_kobo, 0)),
      adjudicated_by = v_uid,
      resolved_at = now()
  WHERE id = p_query_id;

  IF p_verdict IN ('warning_strike', 'fine_deducted', 'suspended', 'blacklisted') THEN
    UPDATE public.delivery_agents
    SET active_strikes = active_strikes + 1,
        updated_at = now()
    WHERE id = v_query.agent_id
    RETURNING active_strikes INTO v_strikes;

    v_new_status := CASE
      WHEN p_verdict = 'blacklisted' THEN 'blacklisted'
      WHEN p_verdict = 'suspended' THEN 'suspended'
      WHEN v_strikes >= COALESCE(v_plat.rider_strike_limit, 3) THEN 'paused_strikes'
      ELSE 'active'
    END;

    UPDATE public.delivery_agents SET status = v_new_status WHERE id = v_query.agent_id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'adjudicate_rider_query_' || p_verdict, 'delivery_agent_query', p_query_id::TEXT, 'Fine: ' || COALESCE(p_fine_kobo, 0));

  RETURN jsonb_build_object('query_id', p_query_id, 'verdict', p_verdict, 'agent_status', COALESCE(v_new_status, 'active'));
END;
$$;

-- Helper: consume active stock holds cleanly (decrements both stock_qty and reserved_qty)
CREATE OR REPLACE FUNCTION private.consume_order_stock_holds(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hold RECORD;
BEGIN
  FOR v_hold IN
    SELECT * FROM public.stock_holds
    WHERE order_id = p_order_id AND status = 'active'
    FOR UPDATE
  LOOP
    UPDATE public.product_variants
    SET stock_qty = GREATEST(0, stock_qty - v_hold.qty),
        reserved_qty = GREATEST(0, reserved_qty - v_hold.qty)
    WHERE id = v_hold.variant_id;

    UPDATE public.stock_holds
    SET status = 'consumed'
    WHERE id = v_hold.id;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION private.consume_order_stock_holds(UUID) FROM PUBLIC, anon, authenticated;

-- Harden verify_payment_proof (S12: check order state, cumulative paid >= total, consume stock)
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
  v_uid UUID;
  v_proof RECORD;
  v_order RECORD;
  v_plan RECORD;
  v_new_paid BIGINT;
  v_next_status TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Only Owner or Finance role can verify payment proofs';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  SELECT * INTO v_proof FROM public.payment_proofs WHERE id = p_proof_id FOR UPDATE;
  IF v_proof IS NULL THEN RAISE EXCEPTION 'Payment proof not found'; END IF;
  IF v_proof.status <> 'pending' THEN RAISE EXCEPTION 'Payment proof already reviewed'; END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_proof.order_id FOR UPDATE;
  IF v_order IS NULL THEN RAISE EXCEPTION 'Associated order not found'; END IF;

  IF p_decision = 'approved'
     AND v_order.status NOT IN ('awaiting_payment', 'awaiting_verification', 'deposit_paid') THEN
    RAISE EXCEPTION 'Order status % cannot accept payment approval', v_order.status;
  END IF;

  UPDATE public.payment_proofs
  SET status = p_decision,
      reviewed_by = v_uid,
      review_note = p_note,
      reviewed_at = now()
  WHERE id = p_proof_id;

  IF p_decision = 'approved' THEN
    v_new_paid := v_order.paid_kobo + v_proof.amount_kobo;

    IF v_order.order_mode = 'lock_pay' THEN
      SELECT * INTO v_plan FROM public.installment_plans WHERE order_id = v_order.id FOR UPDATE;
      IF v_new_paid >= v_order.total_kobo THEN
        UPDATE public.installment_plans
        SET status = 'completed', balance_paid_at = now(), updated_at = now()
        WHERE id = v_plan.id;
        PERFORM private.consume_order_stock_holds(v_order.id);
        v_next_status := 'ready_for_prep';
      ELSIF v_plan IS NOT NULL AND v_new_paid >= v_plan.deposit_kobo THEN
        UPDATE public.installment_plans
        SET status = 'deposit_paid', deposit_verified_at = now(), updated_at = now()
        WHERE id = v_plan.id;
        UPDATE public.stock_holds
        SET hold_type = 'installment_reserved', expires_at = v_plan.grace_expires_at
        WHERE order_id = v_order.id AND status = 'active';
        v_next_status := 'deposit_paid';
      ELSE
        v_next_status := 'awaiting_payment';
      END IF;
    ELSE
      IF v_new_paid >= v_order.total_kobo THEN
        PERFORM private.consume_order_stock_holds(v_order.id);
        v_next_status := CASE WHEN v_order.order_mode = 'group_buy' THEN 'pool_waiting' ELSE 'ready_for_prep' END;
      ELSE
        -- Never advance underpaid non-installment orders to prep
        v_next_status := 'awaiting_payment';
      END IF;
    END IF;

    UPDATE public.orders
    SET paid_kobo = v_new_paid,
        status = v_next_status,
        updated_at = now()
    WHERE id = v_order.id;
  END IF;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'verify_payment_proof_' || p_decision, 'payment_proof', p_proof_id::TEXT, p_note);

  RETURN jsonb_build_object(
    'proof_id', p_proof_id,
    'decision', p_decision,
    'order_id', v_order.id,
    'order_status', COALESCE(v_next_status, v_order.status)
  );
END;
$$;

-- S3: Transactional, idempotent payment webhook RPC (service_role ONLY)
CREATE OR REPLACE FUNCTION public.apply_payment_webhook(
  p_provider TEXT,
  p_event_id TEXT,
  p_event_type TEXT,
  p_reference TEXT,
  p_amount_kobo BIGINT,
  p_currency TEXT,
  p_gateway_status TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_event_row_id UUID;
  v_order RECORD;
  v_plan RECORD;
  v_new_paid BIGINT;
  v_next_status TEXT;
BEGIN
  IF NOT (SELECT private.is_privileged_db_role()) THEN
    RAISE EXCEPTION 'Forbidden: apply_payment_webhook is restricted to service_role';
  END IF;

  -- Atomic idempotency guard backed by UNIQUE(event_id)
  INSERT INTO public.payment_webhook_events (
    provider, event_id, event_type, reference, amount_kobo, status, payload
  )
  VALUES (
    p_provider, p_event_id, p_event_type, p_reference, p_amount_kobo, 'received', COALESCE(p_payload, '{}'::jsonb)
  )
  ON CONFLICT (event_id) DO NOTHING
  RETURNING id INTO v_event_row_id;

  IF v_event_row_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'deduplicated', true, 'event_id', p_event_id);
  END IF;

  IF p_event_type <> 'charge.success' THEN
    UPDATE public.payment_webhook_events SET status = 'ignored' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'ignored_event_type');
  END IF;

  IF pg_catalog.upper(COALESCE(p_currency, '')) <> 'NGN'
     OR pg_catalog.lower(COALESCE(p_gateway_status, '')) <> 'success'
     OR COALESCE(p_amount_kobo, 0) <= 0
     OR p_reference IS NULL OR pg_catalog.btrim(p_reference) = '' THEN
    UPDATE public.payment_webhook_events SET status = 'rejected_validation' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', false, 'event_id', p_event_id, 'error', 'Invalid currency, gateway status, amount, or reference');
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE payment_reference = p_reference
  FOR UPDATE;

  IF v_order IS NULL THEN
    UPDATE public.payment_webhook_events SET status = 'order_not_found' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'order_not_found');
  END IF;

  -- Late payment on expired/cancelled order: credit wallet instead of reviving dead order
  IF v_order.status IN ('cancelled', 'refunded', 'refunded_wallet', 'vendor_rejected') THEN
    PERFORM public.credit_wallet_ledger(
      v_order.buyer_user_id,
      'late-pay-' || p_event_id,
      'admin_adjustment',
      p_amount_kobo,
      v_order.order_number,
      'Late payment received after order cancellation; credited to wallet'
    );

    UPDATE public.payment_webhook_events SET status = 'late_credited_wallet' WHERE id = v_event_row_id;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
    VALUES (NULL, 'late_payment_wallet_credit', 'orders', v_order.id::TEXT, 'Event ' || p_event_id || ' (+' || p_amount_kobo || ' kobo)');

    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'late_credited_wallet', 'order_id', v_order.id);
  END IF;

  -- Only advance from payment-eligible states
  IF v_order.status NOT IN ('awaiting_payment', 'awaiting_verification', 'deposit_paid') THEN
    UPDATE public.payment_webhook_events SET status = 'ignored_order_state' WHERE id = v_event_row_id;
    RETURN jsonb_build_object('ok', true, 'event_id', p_event_id, 'action', 'ignored_order_state', 'order_status', v_order.status);
  END IF;

  v_new_paid := v_order.paid_kobo + p_amount_kobo;

  IF v_order.order_mode = 'lock_pay' THEN
    SELECT * INTO v_plan FROM public.installment_plans WHERE order_id = v_order.id FOR UPDATE;
    IF v_new_paid >= v_order.total_kobo THEN
      IF v_plan IS NOT NULL THEN
        UPDATE public.installment_plans
        SET status = 'completed', balance_paid_at = now(), updated_at = now()
        WHERE id = v_plan.id;
      END IF;
      PERFORM private.consume_order_stock_holds(v_order.id);
      v_next_status := 'ready_for_prep';
    ELSIF v_plan IS NOT NULL AND v_new_paid >= v_plan.deposit_kobo THEN
      UPDATE public.installment_plans
      SET status = 'deposit_paid', deposit_verified_at = now(), updated_at = now()
      WHERE id = v_plan.id;
      UPDATE public.stock_holds
      SET hold_type = 'installment_reserved', expires_at = v_plan.grace_expires_at
      WHERE order_id = v_order.id AND status = 'active';
      v_next_status := 'deposit_paid';
    ELSE
      v_next_status := 'awaiting_payment';
    END IF;
  ELSE
    IF v_new_paid >= v_order.total_kobo THEN
      PERFORM private.consume_order_stock_holds(v_order.id);
      v_next_status := CASE WHEN v_order.order_mode = 'group_buy' THEN 'pool_waiting' ELSE 'ready_for_prep' END;
    ELSE
      -- Partial payment on a standard order does NOT become deposit_paid
      v_next_status := 'awaiting_payment';
    END IF;
  END IF;

  UPDATE public.orders
  SET paid_kobo = v_new_paid,
      status = v_next_status,
      payment_provider = CASE WHEN p_provider = 'paystack' THEN 'paystack' ELSE payment_provider END,
      updated_at = now()
  WHERE id = v_order.id;

  UPDATE public.payment_webhook_events SET status = 'processed' WHERE id = v_event_row_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (
    NULL,
    'payment_webhook_settled',
    'orders',
    v_order.id::TEXT,
    'Verified ' || p_provider || ' ' || p_event_id || ' ref=' || p_reference || ' (+' || p_amount_kobo || ' kobo -> ' || v_next_status || ')'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'event_id', p_event_id,
    'order_id', v_order.id,
    'paid_kobo', v_new_paid,
    'order_status', v_next_status
  );
END;
$$;

-- Harden get_wallet_balance_kobo with null-safe auth
CREATE OR REPLACE FUNCTION public.get_wallet_balance_kobo(p_user_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_user_id IS DISTINCT FROM v_uid
     AND NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'finance_controller', 'finance_admin'])) THEN
    RAISE EXCEPTION 'Unauthorized wallet balance lookup';
  END IF;

  RETURN (
    SELECT COALESCE(SUM(delta_kobo), 0)::BIGINT
    FROM public.wallet_ledger_entries
    WHERE user_id = p_user_id
  );
END;
$$;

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

-- -----------------------------------------------------------------------------
-- 11. EXPLICIT LEAST-PRIVILEGE FUNCTION EXECUTION RE-GRANTS (S1)
-- -----------------------------------------------------------------------------
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Authenticated user/vendor/rider/staff RPCs (all self-verify auth.uid() & role)
GRANT EXECUTE ON FUNCTION public.get_my_portal_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_vendor_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_vendor_private_details(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_wallet_balance_kobo(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.quote_cart(JSONB, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_with_stock_hold(
  UUID, UUID, TEXT, UUID, INT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, UUID
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_payment_proof(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_gift_drop(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.vendor_mark_ready_for_pickup(UUID, TEXT, BIGINT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_accept_assignment(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_confirm_pickup(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rider_complete_delivery(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjudicate_rider_query(UUID, TEXT, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_order_dispute(UUID, TEXT, TEXT, BIGINT, BIGINT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_maker_checker_approval(TEXT, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_maker_checker_approval(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.execute_manual_ledger_credit(UUID, UUID, BIGINT, TEXT) TO authenticated;

-- Service-role ONLY RPCs (never executable by anon or authenticated)
GRANT EXECUTE ON FUNCTION public.credit_wallet_ledger(UUID, TEXT, TEXT, BIGINT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_expired_holds_and_plans() TO service_role;
GRANT EXECUTE ON FUNCTION public.apply_payment_webhook(TEXT, TEXT, TEXT, TEXT, BIGINT, TEXT, TEXT, JSONB) TO service_role;
