-- =============================================================================
-- BesideMall Migration 0002: Least-Privilege RLS, RBAC Helpers & Seed Defaults
-- Idempotent migration (safe to re-run in Supabase SQL Editor).
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS private;

-- Private SECURITY DEFINER helpers (never exposed on public REST)
CREATE OR REPLACE FUNCTION private.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff s
    WHERE s.user_id = (SELECT auth.uid())
      AND s.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.has_staff_role(p_role TEXT)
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
      AND sr.role = p_role
  );
$$;

CREATE OR REPLACE FUNCTION private.is_owner()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.has_staff_role('owner');
$$;

-- Enable Row-Level Security on ALL public tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_installment_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_buy_pools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_buy_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.installment_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gift_drops ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pay_for_me_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pre_dispatch_proofs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_agents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_handoff_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_agent_ratings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_agent_queries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_agent_payouts ENABLE ROW LEVEL SECURITY;

-- Profiles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated
  USING (id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (id = (SELECT auth.uid()));

-- Owner-only Dynamic Settings (Public read for non-sensitive checkout display; strict owner write)
DROP POLICY IF EXISTS platform_settings_read ON public.platform_settings;
CREATE POLICY platform_settings_read ON public.platform_settings
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS platform_settings_owner_write ON public.platform_settings;
CREATE POLICY platform_settings_owner_write ON public.platform_settings
  FOR ALL TO authenticated
  USING ((SELECT private.is_owner()))
  WITH CHECK ((SELECT private.is_owner()));

DROP POLICY IF EXISTS installment_settings_read ON public.installment_settings;
CREATE POLICY installment_settings_read ON public.installment_settings
  FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS installment_settings_owner_write ON public.installment_settings;
CREATE POLICY installment_settings_owner_write ON public.installment_settings
  FOR ALL TO authenticated
  USING ((SELECT private.is_owner()))
  WITH CHECK ((SELECT private.is_owner()));

DROP POLICY IF EXISTS client_overrides_read ON public.client_installment_overrides;
CREATE POLICY client_overrides_read ON public.client_installment_overrides
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS client_overrides_admin_write ON public.client_installment_overrides;
CREATE POLICY client_overrides_admin_write ON public.client_installment_overrides
  FOR ALL TO authenticated
  USING ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('ops_manager')))
  WITH CHECK ((SELECT private.is_owner()) OR (SELECT private.has_staff_role('ops_manager')));

-- Corporate Bank Accounts (Owner-only write; authenticated checkout read of active accounts)
DROP POLICY IF EXISTS bank_accounts_read ON public.bank_accounts;
CREATE POLICY bank_accounts_read ON public.bank_accounts
  FOR SELECT TO authenticated
  USING (is_active = true OR (SELECT private.is_owner()) OR (SELECT private.has_staff_role('finance_controller')));

DROP POLICY IF EXISTS bank_accounts_owner_write ON public.bank_accounts;
CREATE POLICY bank_accounts_owner_write ON public.bank_accounts
  FOR ALL TO authenticated
  USING ((SELECT private.is_owner()))
  WITH CHECK ((SELECT private.is_owner()));

-- Public Catalog, Zones, Categories & Active Vendors
DROP POLICY IF EXISTS zones_read ON public.delivery_zones;
CREATE POLICY zones_read ON public.delivery_zones
  FOR SELECT TO anon, authenticated USING (is_active = true OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS categories_read ON public.categories;
CREATE POLICY categories_read ON public.categories
  FOR SELECT TO anon, authenticated USING (is_active = true OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS vendors_public_read ON public.vendors;
CREATE POLICY vendors_public_read ON public.vendors
  FOR SELECT TO anon, authenticated
  USING (status = 'active' OR owner_user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS products_public_read ON public.products;
CREATE POLICY products_public_read ON public.products
  FOR SELECT TO anon, authenticated
  USING (
    (is_published = true AND moderation_status = 'active')
    OR EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = products.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
    OR (SELECT private.is_staff())
  );

DROP POLICY IF EXISTS variants_public_read ON public.product_variants;
CREATE POLICY variants_public_read ON public.product_variants
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR (SELECT private.is_staff()));

-- Orders (Buyer, Assigned Vendor, Assigned Rider, or Staff)
DROP POLICY IF EXISTS orders_scoped_read ON public.orders;
CREATE POLICY orders_scoped_read ON public.orders
  FOR SELECT TO authenticated
  USING (
    buyer_user_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = orders.vendor_id AND v.owner_user_id = (SELECT auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.delivery_assignments da
      JOIN public.delivery_agents ag ON ag.id = da.agent_id
      WHERE da.order_id = orders.id AND ag.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.is_staff())
  );

-- Group Buy Pools (Public open pools visible; full members scoped)
DROP POLICY IF EXISTS pools_public_read ON public.group_buy_pools;
CREATE POLICY pools_public_read ON public.group_buy_pools
  FOR SELECT TO anon, authenticated
  USING ((is_public = true AND status = 'open') OR creator_user_id = (SELECT auth.uid()) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS pool_members_scoped_read ON public.group_buy_members;
CREATE POLICY pool_members_scoped_read ON public.group_buy_members
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR EXISTS (SELECT 1 FROM public.group_buy_pools p WHERE p.id = group_buy_members.pool_id AND p.creator_user_id = (SELECT auth.uid()))
    OR (SELECT private.is_staff())
  );

-- Scoped Handoff Chat (Assigned Vendor <-> Assigned Rider <-> Ops/Support ONLY)
DROP POLICY IF EXISTS handoff_chat_read ON public.order_handoff_messages;
CREATE POLICY handoff_chat_read ON public.order_handoff_messages
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      JOIN public.vendors v ON v.id = o.vendor_id
      WHERE o.id = order_handoff_messages.order_id AND v.owner_user_id = (SELECT auth.uid())
    )
    OR EXISTS (
      SELECT 1 FROM public.delivery_assignments da
      JOIN public.delivery_agents ag ON ag.id = da.agent_id
      WHERE da.order_id = order_handoff_messages.order_id AND ag.user_id = (SELECT auth.uid())
    )
    OR (SELECT private.has_staff_role('ops_manager'))
    OR (SELECT private.has_staff_role('support_agent'))
    OR (SELECT private.is_owner())
  );

-- Wallet Ledger (Owner / Buyer / Finance read-only; mutations strictly via SECURITY DEFINER RPC)
DROP POLICY IF EXISTS wallet_read ON public.wallet_ledger_entries;
CREATE POLICY wallet_read ON public.wallet_ledger_entries
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT private.has_staff_role('finance_controller')) OR (SELECT private.is_owner()));

-- Audit Logs (Staff read-only)
DROP POLICY IF EXISTS audit_logs_staff_read ON public.audit_logs;
CREATE POLICY audit_logs_staff_read ON public.audit_logs
  FOR SELECT TO authenticated
  USING ((SELECT private.is_staff()));

-- -----------------------------------------------------------------------------
-- SEED DEFAULTS (Idempotent)
-- -----------------------------------------------------------------------------
INSERT INTO public.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
INSERT INTO public.installment_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

INSERT INTO public.delivery_zones (code, name, states, base_fee_kobo, per_kg_fee_kobo, eta_min_days, eta_max_days, supports_perishables, is_hub_pickup)
VALUES
  ('HUB_PICKUP', 'BesideMall Hub Pickup', ARRAY['Lagos', 'Abuja (FCT)', 'Oyo', 'Rivers'], 0, 0, 0, 1, true, true),
  ('ZONE_1_METRO', 'Zone 1 · Metro Hubs', ARRAY['Lagos', 'Abuja (FCT)', 'Oyo', 'Rivers'], 250000, 30000, 1, 2, true, false),
  ('ZONE_2_SW_SS', 'Zone 2 · South-West & South-South', ARRAY['Ogun', 'Osun', 'Ondo', 'Ekiti', 'Edo', 'Delta', 'Akwa Ibom', 'Cross River', 'Bayelsa'], 380000, 45000, 2, 4, false, false),
  ('ZONE_3_SE_NC', 'Zone 3 · South-East & North-Central', ARRAY['Enugu', 'Anambra', 'Imo', 'Abia', 'Ebonyi', 'Kwara', 'Kogi', 'Niger', 'Nasarawa', 'Benue', 'Plateau'], 450000, 55000, 3, 5, false, false),
  ('ZONE_4_NORTH', 'Zone 4 · Northern Corridor', ARRAY['Kano', 'Kaduna', 'Katsina', 'Sokoto', 'Kebbi', 'Zamfara', 'Jigawa', 'Bauchi', 'Gombe', 'Yobe', 'Borno', 'Adamawa', 'Taraba'], 550000, 65000, 4, 6, false, false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.categories (slug, name, is_perishable_default, sort_order)
VALUES
  ('grains-swallows', 'Grains & Swallows', false, 1),
  ('fresh-produce', 'Fresh Produce', true, 2),
  ('oils-condiments', 'Oils & Condiments', false, 3),
  ('proteins-seafood', 'Proteins & Seafood', false, 4),
  ('food-gift-boxes', 'Food Gift Boxes', false, 5)
ON CONFLICT (slug) DO NOTHING;
