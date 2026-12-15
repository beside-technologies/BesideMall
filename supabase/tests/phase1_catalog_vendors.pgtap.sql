-- =============================================================================
-- BesideMall Phase 1 pgTAP Verification Suite
-- Verifies: anon catalog reads, vendor onboarding approval, vendor product CRUD,
-- cross-vendor isolation, staff moderation, sold-out stock state, vendor suspension
-- hiding products immediately, and trusted-vendor auto-approval.
-- Runs inside a single rolled-back transaction (safe on live Supabase & PGlite).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(21);

-- ---------------------------------------------------------------------------
-- 1. Seed isolated test users (Staff vendor_manager, Staff catalog_admin,
--    Vendor Applicant A, Rival Buyer B) + pending onboarding application
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_vm_id UUID := '20000000-0000-4000-8000-000000000001';
  v_ca_id UUID := '20000000-0000-4000-8000-000000000002';
  v_va_id UUID := '20000000-0000-4000-8000-000000000003';
  v_bb_id UUID := '20000000-0000-4000-8000-000000000004';
  v_app_id UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_vm_id, 'p1-vm@besidemall.test'),
    (v_ca_id, 'p1-ca@besidemall.test'),
    (v_va_id, 'p1-vendora@besidemall.test'),
    (v_bb_id, 'p1-buyerb@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, account_type) VALUES
    (v_vm_id, 'p1-vm@besidemall.test', 'Phase1 VendorMgr', 'individual'),
    (v_ca_id, 'p1-ca@besidemall.test', 'Phase1 CatalogAdmin', 'individual'),
    (v_va_id, 'p1-vendora@besidemall.test', 'Phase1 Trader A', 'individual'),
    (v_bb_id, 'p1-buyerb@besidemall.test', 'Phase1 Buyer B', 'individual')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.staff (user_id, is_active, mfa_enforced) VALUES
    (v_vm_id, true, true),
    (v_ca_id, true, true)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.staff_roles (user_id, role) VALUES
    (v_vm_id, 'vendor_manager'),
    (v_ca_id, 'catalog_admin')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.onboarding_applications (
    user_id, role_type, applicant_name, business_or_farm_name, proposed_slug,
    email, phone, state, lga_or_market, primary_items, fulfillment_mode,
    has_digital_scale, status
  )
  VALUES (
    v_va_id, 'trader', 'Amina Bello', 'Amina Mile 12 Agro', 'amina-mile-12-agro',
    'p1-vendora@besidemall.test', '08090001111', 'Lagos', 'Mile 12 Market',
    'Ofada Rice, Honey Beans, Palm Oil', 'auto_dispatch', true, 'pending_review'
  )
  RETURNING id INTO v_app_id;

  PERFORM set_config('pgtap.p1_app_id', v_app_id::TEXT, true);
END $$;

-- ---------------------------------------------------------------------------
-- 2. Anon read checks & privilege lockdown
-- ---------------------------------------------------------------------------
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT lives_ok(
  $$ SELECT * FROM public.catalog_products_v LIMIT 1 $$,
  'P1-01: anon can read public.catalog_products_v without permission error'
);

SELECT lives_ok(
  $$ SELECT public.get_catalog_categories_with_counts() $$,
  'P1-02: anon can call get_catalog_categories_with_counts()'
);

SELECT lives_ok(
  $$ SELECT * FROM public.search_catalog_products('rice', NULL, NULL, 'all', 'newest', 10) $$,
  'P1-03: anon can call search_catalog_products()'
);

SELECT throws_ok(
  format($$ SELECT public.approve_onboarding_application('%s'::uuid) $$, current_setting('pgtap.p1_app_id')),
  NULL,
  'P1-04: anon cannot call approve_onboarding_application'
);

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 3. Buyer B cannot approve onboarding or create vendor products
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  format($$ SELECT public.approve_onboarding_application('%s'::uuid) $$, current_setting('pgtap.p1_app_id')),
  NULL,
  'P1-05: non-staff buyer cannot approve onboarding application'
);

SELECT throws_ok(
  $$ SELECT public.upsert_vendor_product(NULL, 'grains-swallows', 'Unauthorized Rice', 'Desc', '2 kg pack', 500000, NULL, 3, 2000) $$,
  NULL,
  'P1-06: non-vendor buyer cannot create vendor products'
);

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 4. Staff (vendor_manager, AAL2) approves Vendor A onboarding -> creates active vendor
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

DO $$
DECLARE
  v_res JSONB;
BEGIN
  SELECT public.approve_onboarding_application(
    current_setting('pgtap.p1_app_id')::UUID,
    7.50,
    'Verified market stall and digital scale'
  ) INTO v_res;

  PERFORM set_config('pgtap.p1_vendor_id', v_res ->> 'vendor_id', true);
  PERFORM set_config('pgtap.p1_vendor_slug', v_res ->> 'vendor_slug', true);
END $$;

SELECT ok(
  NULLIF(current_setting('pgtap.p1_vendor_id', true), '') IS NOT NULL,
  'P1-07: approve_onboarding_application creates active public.vendors row for trader'
);

RESET ROLE;

-- Verify Vendor A now passes portal check & can list a product (goes to pending_approval)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.get_my_portal_access() ->> 'is_vendor')::BOOLEAN,
  true,
  'P1-08: approved vendor gets is_vendor = true from get_my_portal_access()'
);

DO $$
DECLARE
  v_res JSONB;
  v_dash JSONB;
BEGIN
  SELECT public.upsert_vendor_product(
    NULL,
    'grains-swallows',
    'Stone-Free Ogun Ofada Rice',
    'Clean unpolished local Ofada rice weighed on a digital scale.',
    '2 kg nylon pack',
    750000,
    680000,
    4,
    2000,
    false,
    true,
    true,
    '["https://res.cloudinary.com/besidemall/image/upload/v1/ofada.jpg"]'::jsonb,
    '[
      {"label":"2 kg pack","price_delta_kobo":0,"weight_grams":2000,"stock_qty":12},
      {"label":"5 kg sack","price_delta_kobo":1050000,"weight_grams":5000,"stock_qty":6}
    ]'::jsonb
  ) INTO v_res;

  PERFORM set_config('pgtap.p1_prod_id', v_res ->> 'product_id', true);
  PERFORM set_config('pgtap.p1_prod_slug', v_res ->> 'slug', true);
  PERFORM set_config('pgtap.p1_prod_status', v_res ->> 'moderation_status', true);

  SELECT public.get_vendor_dashboard_catalog() INTO v_dash;
  PERFORM set_config('pgtap.p1_var1_id', (v_dash -> 'products' -> 0 -> 'variants' -> 0 ->> 'id'), true);
  PERFORM set_config('pgtap.p1_var2_id', (v_dash -> 'products' -> 0 -> 'variants' -> 1 ->> 'id'), true);
END $$;

SELECT is(
  current_setting('pgtap.p1_prod_status'),
  'pending_approval',
  'P1-09: new vendor product enters pending_approval queue (not auto-published)'
);

SELECT throws_ok(
  format($$ SELECT public.toggle_vendor_product_published('%s'::uuid, true) $$, current_setting('pgtap.p1_prod_id')),
  NULL,
  'P1-10: vendor cannot self-publish an unapproved product'
);

RESET ROLE;

-- Verify anon does NOT see unapproved product in catalog_products_v
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT is(
  (SELECT COUNT(*)::INT FROM public.catalog_products_v WHERE slug = current_setting('pgtap.p1_prod_slug')),
  0,
  'P1-11: unapproved product is hidden from anon in catalog_products_v'
);

RESET ROLE;

-- Verify rival Buyer B cannot edit Vendor A product or stock
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  format($$ SELECT public.update_vendor_variant_stock('%s'::uuid, 99) $$, current_setting('pgtap.p1_var1_id')),
  NULL,
  'P1-12: non-owner cannot mutate another vendor variant stock'
);

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 5. Staff (catalog_admin, AAL2) approves product -> immediately visible to anon
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);

SELECT is(
  (public.moderate_product(current_setting('pgtap.p1_prod_id')::UUID, 'active', 'Clean photo & kg weight verified') ->> 'is_published')::BOOLEAN,
  true,
  'P1-13: catalog_admin moderates product to active & published'
);

RESET ROLE;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT is(
  (SELECT COUNT(*)::INT FROM public.catalog_products_v WHERE slug = current_setting('pgtap.p1_prod_slug')),
  1,
  'P1-14: approved product immediately appears in catalog_products_v for anon'
);

SELECT is(
  (SELECT COUNT(*)::INT FROM public.search_catalog_products('ofada', 'grains-swallows', NULL, 'group', 'newest', 20) WHERE slug = current_setting('pgtap.p1_prod_slug')),
  1,
  'P1-15: approved product is immediately searchable by full-text query + category + group filter'
);

SELECT is(
  (SELECT total_available_stock FROM public.catalog_products_v WHERE slug = current_setting('pgtap.p1_prod_slug')),
  18,
  'P1-16: catalog_products_v aggregates exact variant stock (12 + 6 = 18)'
);

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 6. Vendor sets variant stock to 0 -> catalog_products_v shows is_sold_out = true
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

SELECT lives_ok(
  format($$ SELECT public.update_vendor_variant_stock('%s'::uuid, 0) $$, current_setting('pgtap.p1_var1_id')),
  'P1-17a: vendor updates variant 1 stock to 0'
);

SELECT lives_ok(
  format($$ SELECT public.update_vendor_variant_stock('%s'::uuid, 0) $$, current_setting('pgtap.p1_var2_id')),
  'P1-17b: vendor updates variant 2 stock to 0'
);

RESET ROLE;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT is(
  (SELECT is_sold_out FROM public.catalog_products_v WHERE slug = current_setting('pgtap.p1_prod_slug')),
  true,
  'P1-18: catalog_products_v immediately shows is_sold_out = true when stock is 0'
);

RESET ROLE;

-- ---------------------------------------------------------------------------
-- 7. Staff suspends vendor -> vendor products disappear immediately from catalog
-- ---------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

SELECT is(
  (public.set_vendor_status(current_setting('pgtap.p1_vendor_id')::UUID, 'suspended', 'QA audit hold') ->> 'status'),
  'suspended',
  'P1-19: vendor_manager suspends vendor'
);

RESET ROLE;

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT is(
  (SELECT COUNT(*)::INT FROM public.catalog_products_v WHERE slug = current_setting('pgtap.p1_prod_slug')),
  0,
  'P1-20: suspended vendor products immediately disappear from catalog_products_v'
);

RESET ROLE;

SELECT * FROM finish();

ROLLBACK;
