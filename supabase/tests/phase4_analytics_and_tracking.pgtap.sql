-- =============================================================================
-- BesideMall Phase 4 pgTAP Verification Suite
-- Verifies: Role scoping on analytics RPCs, exact numeric reconciliation
-- against raw order/payout rows, live GPS tracking privacy (active vs delivered),
-- and one-click reorder lookup.
-- Runs inside a rolled-back transaction (safe on live Supabase & PGlite).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(14);

-- 1. Seed isolated users, 2 vendors, 1 rider, 1 buyer, 1 delivered/paid order & 1 in_transit order with GPS ping
DO $$
DECLARE
  v_owner UUID := '50000000-0000-4000-8000-000000000001';
  v_v1_u  UUID := '50000000-0000-4000-8000-000000000002';
  v_v2_u  UUID := '50000000-0000-4000-8000-000000000003';
  v_rid_u UUID := '50000000-0000-4000-8000-000000000004';
  v_buy_u UUID := '50000000-0000-4000-8000-000000000005';
  v_cat   UUID;
  v_v1    UUID;
  v_v2    UUID;
  v_p1    UUID;
  v_var1  UUID;
  v_ag    UUID;
  v_o1    UUID;
  v_o2    UUID;
  v_a1    UUID;
  v_a2    UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_owner, 'p4-owner@besidemall.test'),
    (v_v1_u, 'p4-v1@besidemall.test'),
    (v_v2_u, 'p4-v2@besidemall.test'),
    (v_rid_u, 'p4-rider@besidemall.test'),
    (v_buy_u, 'p4-buyer@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, account_type) VALUES
    (v_owner, 'p4-owner@besidemall.test', 'P4 Owner', 'individual'),
    (v_v1_u, 'p4-v1@besidemall.test', 'P4 V1', 'trader'),
    (v_v2_u, 'p4-v2@besidemall.test', 'P4 V2', 'farmer'),
    (v_rid_u, 'p4-rider@besidemall.test', 'Musa Rider', 'individual'),
    (v_buy_u, 'p4-buyer@besidemall.test', 'Chidi Buyer', 'individual')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.staff (user_id, is_active, mfa_enforced) VALUES (v_owner, true, true) ON CONFLICT DO NOTHING;
  INSERT INTO public.staff_roles (user_id, role) VALUES (v_owner, 'owner') ON CONFLICT DO NOTHING;

  SELECT id INTO v_cat FROM public.categories WHERE slug = 'grains-swallows' LIMIT 1;

  INSERT INTO public.vendors (owner_user_id, business_name, slug, contact_phone, pickup_state, pickup_city, pickup_address, status, supplier_type)
  VALUES (v_v1_u, 'P4 Store Alpha', 'p4-store-alpha', '08040001001', 'Lagos', 'Yaba', 'Yaba', 'active', 'trader')
  RETURNING id INTO v_v1;

  INSERT INTO public.vendors (owner_user_id, business_name, slug, contact_phone, pickup_state, pickup_city, pickup_address, status, supplier_type)
  VALUES (v_v2_u, 'P4 Store Beta', 'p4-store-beta', '08040001002', 'Lagos', 'Ikeja', 'Ikeja', 'active', 'farmer')
  RETURNING id INTO v_v2;

  INSERT INTO public.products (vendor_id, category_id, slug, title, description, unit_label, solo_price_kobo, weight_grams, is_published, moderation_status, published_at)
  VALUES (v_v1, v_cat, 'p4-beans', 'P4 Honey Beans', 'Clean beans', '2 kg', 500000, 2000, true, 'active', now())
  RETURNING id INTO v_p1;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_p1, 'P4-BEANS-2KG', '2 kg pack', 0, 2000, 3, true)
  RETURNING id INTO v_var1;

  INSERT INTO public.delivery_agents (user_id, agent_type, full_name, phone, vehicle_type, plate_number, status, is_available)
  VALUES (v_rid_u, 'in_house_rider', 'Musa Rider', '08040001003', 'bike', 'LSD-111-XY', 'active', true)
  RETURNING id INTO v_ag;

  -- Order 1: delivered (subtotal 500,000, delivery 250,000, total 750,000)
  INSERT INTO public.orders (order_number, buyer_user_id, vendor_id, order_mode, status, delivery_zone_code, delivery_state, delivery_city, delivery_address, subtotal_kobo, delivery_fee_kobo, total_kobo, paid_kobo, total_weight_grams, payment_reference)
  VALUES ('BM-P4-001', v_buy_u, v_v1, 'solo', 'delivered', 'ZONE_1_METRO', 'Lagos', 'Yaba', '10 Road', 500000, 250000, 750000, 750000, 2000, 'BM-PAY-P4-001')
  RETURNING id INTO v_o1;

  INSERT INTO public.order_items (order_id, product_id, variant_id, title_snapshot, variant_label_snapshot, qty, weight_grams, unit_price_kobo, line_total_kobo)
  VALUES (v_o1, v_p1, v_var1, 'P4 Honey Beans', '2 kg pack', 1, 2000, 500000, 500000);

  INSERT INTO public.delivery_assignments (order_id, agent_id, status, pickup_handover_code, delivery_pin, trip_pay_kobo, last_lat, last_lng, last_ping_at, delivered_at)
  VALUES (v_o1, v_ag, 'delivered', '****', '****', 150000, 6.5095, 3.3711, now(), now())
  RETURNING id INTO v_a1;

  -- Order 2: in_transit with active GPS position
  INSERT INTO public.orders (order_number, buyer_user_id, vendor_id, order_mode, status, delivery_zone_code, delivery_state, delivery_city, delivery_address, subtotal_kobo, delivery_fee_kobo, total_kobo, paid_kobo, total_weight_grams, payment_reference)
  VALUES ('BM-P4-002', v_buy_u, v_v1, 'solo', 'in_transit', 'ZONE_1_METRO', 'Lagos', 'Yaba', '10 Road', 1000000, 250000, 1250000, 1250000, 4000, 'BM-PAY-P4-002')
  RETURNING id INTO v_o2;

  INSERT INTO public.order_items (order_id, product_id, variant_id, title_snapshot, variant_label_snapshot, qty, weight_grams, unit_price_kobo, line_total_kobo)
  VALUES (v_o2, v_p1, v_var1, 'P4 Honey Beans', '2 kg pack', 2, 2000, 500000, 1000000);

  INSERT INTO public.delivery_assignments (order_id, agent_id, status, pickup_handover_code, delivery_pin, trip_pay_kobo, last_lat, last_lng, last_ping_at)
  VALUES (v_o2, v_ag, 'in_transit', '****', '****', 200000, 6.5244, 3.3792, now())
  RETURNING id INTO v_a2;

  PERFORM set_config('pgtap.p4_o1', v_o1::TEXT, true);
  PERFORM set_config('pgtap.p4_o2', v_o2::TEXT, true);
END $$;

-- 2. Anon blocked from all analytics RPCs
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT throws_ok($$ SELECT public.get_admin_analytics() $$, NULL, 'P4-01: anon cannot call get_admin_analytics');
SELECT throws_ok($$ SELECT public.get_vendor_analytics() $$, NULL, 'P4-02: anon cannot call get_vendor_analytics');
SELECT throws_ok($$ SELECT public.get_rider_analytics() $$, NULL, 'P4-03: anon cannot call get_rider_analytics');

RESET ROLE;

-- 3. Buyer blocked from Admin/Vendor analytics, gets exact own Customer Analytics + Live Tracking + Reorder
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok($$ SELECT public.get_admin_analytics() $$, NULL, 'P4-04: buyer cannot call get_admin_analytics');

SELECT is(
  (public.get_customer_analytics() ->> 'lifetime_spend_kobo')::BIGINT,
  2000000::BIGINT,
  'P4-05: customer analytics matches raw paid_kobo sum (750k + 1250k = 2,000,000 kobo)'
);

SELECT is(
  (public.get_order_live_tracking(current_setting('pgtap.p4_o2')::UUID) ->> 'active')::BOOLEAN,
  true,
  'P4-06: buyer receives live GPS tracking for in_transit order'
);

SELECT is(
  (public.get_order_live_tracking(current_setting('pgtap.p4_o1')::UUID) ->> 'active')::BOOLEAN,
  false,
  'P4-07: live GPS coordinates stop once order is delivered (privacy enforced)'
);

SELECT is(
  jsonb_array_length(public.get_reorder_items(current_setting('pgtap.p4_o1')::UUID)),
  1,
  'P4-08: get_reorder_items returns active restockable line items for buyer order'
);

RESET ROLE;

-- 4. Vendor scoping: Vendor 1 sees exact revenue (1,500,000 kobo) & low-stock alert; Vendor 2 sees 0 (isolated!)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.get_vendor_analytics() -> 'kpis' ->> 'gross_revenue_kobo')::BIGINT,
  1500000::BIGINT,
  'P4-09: Vendor 1 gross_revenue_kobo matches exact raw subtotal (500k + 1000k = 1,500,000)'
);

SELECT is(
  jsonb_array_length(public.get_vendor_analytics() -> 'low_stock'),
  1,
  'P4-10: Vendor 1 low_stock flags variant with stock <= 5'
);

SELECT set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.get_vendor_analytics() -> 'kpis' ->> 'gross_revenue_kobo')::BIGINT,
  0::BIGINT,
  'P4-11: Vendor 2 sees 0 revenue (cannot read Vendor 1 analytics)'
);

RESET ROLE;

-- 5. Rider analytics matches exact delivered trip pay (150,000 kobo)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.get_rider_analytics() -> 'kpis' ->> 'earnings_period_kobo')::BIGINT,
  150000::BIGINT,
  'P4-12: Rider earnings_period_kobo matches delivered trip_pay_kobo (150,000)'
);

RESET ROLE;

-- 6. Owner (AAL2) reads Admin Analytics matching raw orders (>= 2,000,000 kobo GMV & funnel)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"50000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

SELECT ok(
  (public.get_admin_analytics() -> 'kpis' ->> 'gmv_kobo')::BIGINT >= 2000000,
  'P4-13: Admin analytics GMV reconciles with raw orders'
);

SELECT is(
  jsonb_array_length(public.get_admin_analytics() -> 'funnel'),
  5,
  'P4-14: Admin analytics returns 5-stage order conversion funnel'
);

RESET ROLE;

SELECT * FROM finish();

ROLLBACK;
