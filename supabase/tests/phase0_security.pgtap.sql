-- =============================================================================
-- BesideMall Phase 0 pgTAP Security Test Suite
-- Run against a Supabase / Postgres database with pgTAP enabled after applying
-- migrations 0001 through 0012:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/phase0_security.pgtap.sql
-- Wrapped in BEGIN / ROLLBACK so zero test records persist.
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;
SELECT plan(26);

-- -----------------------------------------------------------------------------
-- 1. Function Execution Privilege Lockdown (S1)
-- -----------------------------------------------------------------------------
SELECT ok(
  NOT has_function_privilege('anon', 'public.vendor_mark_ready_for_pickup(uuid,text,bigint,text)', 'EXECUTE'),
  'anon cannot execute vendor_mark_ready_for_pickup'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.rider_confirm_pickup(uuid,text,text)', 'EXECUTE'),
  'anon cannot execute rider_confirm_pickup'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.rider_complete_delivery(uuid,text,text)', 'EXECUTE'),
  'anon cannot execute rider_complete_delivery'
);

SELECT ok(
  NOT has_function_privilege('anon', 'public.claim_gift_drop(text,text,text,text,text,text)', 'EXECUTE'),
  'anon cannot execute claim_gift_drop'
);

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.credit_wallet_ledger(uuid,text,text,bigint,text,text)', 'EXECUTE'),
  'authenticated cannot execute credit_wallet_ledger directly'
);

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.apply_payment_webhook(text,text,text,text,bigint,text,text,jsonb)', 'EXECUTE'),
  'authenticated cannot execute apply_payment_webhook directly'
);

-- -----------------------------------------------------------------------------
-- 2. All 17 Previously Empty Tables Have RLS Enabled + Policies (S4)
-- -----------------------------------------------------------------------------
SELECT is(
  (
    SELECT count(*)::INT
    FROM unnest(ARRAY[
      'staff', 'staff_roles', 'delivery_agents', 'delivery_assignments',
      'delivery_agent_queries', 'delivery_agent_ratings', 'delivery_agent_payouts',
      'disputes', 'gift_drops', 'installment_plans', 'order_items',
      'pay_for_me_links', 'payment_proofs', 'pre_dispatch_proofs',
      'stock_holds', 'vendor_payouts', 'vendor_ratings'
    ]) AS t(tbl)
    WHERE NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = t.tbl
    )
  ),
  0,
  'all 17 previously policy-less tables now have explicit RLS policies'
);

-- -----------------------------------------------------------------------------
-- 3. Vendor Bank Details Locked Down & vendors_public View Safe (S7)
-- -----------------------------------------------------------------------------
SELECT ok(
  NOT has_column_privilege('anon', 'public.vendors', 'settlement_account_number', 'SELECT'),
  'anon cannot SELECT settlement_account_number from public.vendors'
);

SELECT ok(
  NOT has_column_privilege('authenticated', 'public.vendors', 'settlement_account_number', 'SELECT'),
  'authenticated cannot SELECT settlement_account_number directly from public.vendors'
);

SELECT ok(
  has_table_privilege('anon', 'public.vendors_public', 'SELECT'),
  'anon can SELECT from safe public.vendors_public view'
);

-- -----------------------------------------------------------------------------
-- 4. Seed Isolated Fixtures (Rolled Back at End of Test)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_owner_id UUID := '11111111-1111-4111-8111-111111111111';
  v_finance_id UUID := '22222222-2222-4222-8222-222222222222';
  v_vendor_uid UUID := '33333333-3333-4333-8333-333333333333';
  v_other_vendor_uid UUID := '44444444-4444-4444-8444-444444444444';
  v_buyer_uid UUID := '55555555-5555-4555-8555-555555555555';
  v_rider_uid UUID := '66666666-6666-4666-8666-666666666666';
  v_cat_id UUID;
BEGIN
  INSERT INTO auth.users (id, email)
  VALUES
    (v_owner_id, 'pgtap-owner@besidemall.test'),
    (v_finance_id, 'pgtap-finance@besidemall.test'),
    (v_vendor_uid, 'pgtap-vendor@besidemall.test'),
    (v_other_vendor_uid, 'pgtap-vendor2@besidemall.test'),
    (v_buyer_uid, 'pgtap-buyer@besidemall.test'),
    (v_rider_uid, 'pgtap-rider@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, full_name, email)
  VALUES
    (v_owner_id, 'Owner Test', 'pgtap-owner@besidemall.test'),
    (v_finance_id, 'Finance Test', 'pgtap-finance@besidemall.test'),
    (v_vendor_uid, 'Vendor Test', 'pgtap-vendor@besidemall.test'),
    (v_other_vendor_uid, 'Vendor Two', 'pgtap-vendor2@besidemall.test'),
    (v_buyer_uid, 'Buyer Test', 'pgtap-buyer@besidemall.test'),
    (v_rider_uid, 'Rider Test', 'pgtap-rider@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.staff (user_id, is_active, mfa_enforced)
  VALUES (v_owner_id, true, true), (v_finance_id, true, true)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.staff_roles (user_id, role)
  VALUES (v_owner_id, 'owner'), (v_finance_id, 'finance_controller')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.vendors (
    id, owner_user_id, business_name, slug, contact_phone,
    pickup_state, pickup_city, pickup_address, status, settlement_account_number
  ) VALUES (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', v_vendor_uid, 'Test Agro Store', 'pgtap-agro-store', '08000000001',
    'Lagos', 'Yaba', '10 Market Road', 'active', '0123456789'
  ), (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', v_other_vendor_uid, 'Other Agro Store', 'pgtap-other-store', '08000000002',
    'Lagos', 'Ikeja', '20 Allen Ave', 'active', '9876543210'
  ) ON CONFLICT (id) DO NOTHING;

  SELECT id INTO v_cat_id FROM public.categories LIMIT 1;

  INSERT INTO public.products (
    id, vendor_id, category_id, slug, title, solo_price_kobo, group_price_kobo,
    allow_lock_pay, allow_gift_drop, is_perishable, moderation_status, is_published
  ) VALUES (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', v_cat_id,
    'pgtap-rice-50kg', 'Test Parboiled Rice', 5000000, 4500000,
    true, true, false, 'active', true
  ) ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.product_variants (
    id, product_id, sku, label, price_delta_kobo, stock_qty, reserved_qty, weight_grams, is_active
  ) VALUES (
    'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'PGTAP-RICE-25', '25kg Bag', 0, 20, 0, 25000, true
  ) ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.delivery_agents (
    id, user_id, agent_type, full_name, phone, vehicle_type, status, is_available, is_gift_eligible
  ) VALUES (
    'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', v_rider_uid, 'in_house_rider', 'Test Rider', '08000000003',
    'van', 'active', true, true
  ) ON CONFLICT (id) DO NOTHING;
END $$;

-- -----------------------------------------------------------------------------
-- 5. Profile Privilege Escalation & Delivery Agent Creation Blocked (S6 & Agent Rule)
-- -----------------------------------------------------------------------------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  $$ UPDATE public.profiles SET b2b_commission_pct = 0.00 WHERE id = '55555555-5555-4555-8555-555555555555' $$,
  NULL,
  'buyer cannot modify own b2b_commission_pct'
);

SELECT lives_ok(
  $$ UPDATE public.profiles SET default_address = '12 Herbert Macaulay Way' WHERE id = '55555555-5555-4555-8555-555555555555' $$,
  'buyer can update own default_address'
);

SELECT throws_ok(
  $$ INSERT INTO public.delivery_agents (user_id, agent_type, full_name, phone, vehicle_type, status)
     VALUES ('55555555-5555-4555-8555-555555555555', 'freelance_rider', 'Rogue', '080', 'bike', 'active') $$,
  NULL,
  'authenticated user cannot self-create a delivery_agents row'
);

-- -----------------------------------------------------------------------------
-- 6. Onboarding Self-Approval & Consent Guards (S10)
-- -----------------------------------------------------------------------------
SELECT throws_ok(
  $$ INSERT INTO public.onboarding_applications (
       user_id, role_type, applicant_name, business_or_farm_name, proposed_slug,
       email, phone, state, lga_or_market, primary_items, status, ndpa_consent_accepted
     ) VALUES (
       '55555555-5555-4555-8555-555555555555', 'trader', 'Buyer', 'My Shop', 'my-shop',
       'pgtap-buyer@besidemall.test', '0801', 'Lagos', 'Yaba', 'Rice', 'approved', false
     ) $$,
  NULL,
  'onboarding insert without NDPA consent is rejected'
);

INSERT INTO public.onboarding_applications (
  id, user_id, role_type, applicant_name, business_or_farm_name, proposed_slug,
  email, phone, state, lga_or_market, primary_items, status, approved_commission_pct, ndpa_consent_accepted
) VALUES (
  '99999999-9999-4999-8999-999999999999', '55555555-5555-4555-8555-555555555555', 'trader',
  'Buyer', 'My Shop', 'my-shop-pgtap', 'pgtap-buyer@besidemall.test', '0801', 'Lagos', 'Yaba',
  'Rice', 'approved', 0.00, true
);

SELECT is(
  (SELECT status FROM public.onboarding_applications WHERE id = '99999999-9999-4999-8999-999999999999'),
  'pending_review',
  'onboarding insert trying to self-approve is forced to pending_review'
);

-- -----------------------------------------------------------------------------
-- 7. Order Creation Guards (S2)
-- -----------------------------------------------------------------------------
SELECT throws_ok(
  $$ SELECT public.create_order_with_stock_hold(
       '55555555-5555-4555-8555-555555555555',
       'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
       'solo', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 1,
       'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Way'
     ) $$,
  NULL,
  'create_order_with_stock_hold rejects mismatched vendor_id'
);

SELECT throws_ok(
  $$ SELECT public.create_order_with_stock_hold(
       '55555555-5555-4555-8555-555555555555',
       NULL, 'solo', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 1,
       NULL, 'Lagos', 'Yaba', '12 Way'
     ) $$,
  NULL,
  'create_order_with_stock_hold rejects NULL delivery zone'
);

SELECT throws_ok(
  $$ SELECT public.create_order_with_stock_hold(
       '55555555-5555-4555-8555-555555555555',
       NULL, 'group_buy', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 1,
       'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Way'
     ) $$,
  NULL,
  'create_order_with_stock_hold rejects group_buy without open pool membership'
);

-- Create valid solo order as buyer
SELECT set_config(
  'pgtap.ord_res',
  public.create_order_with_stock_hold(
    '55555555-5555-4555-8555-555555555555',
    NULL, 'solo', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 1,
    'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Way'
  )::TEXT,
  true
);

-- Vendor cannot mark unpaid order ready_for_pickup (S1)
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","aal":"aal1"}', true);
SELECT throws_ok(
  $$ SELECT public.vendor_mark_ready_for_pickup(
       (current_setting('pgtap.ord_res')::jsonb ->> 'order_id')::uuid,
       'besidemall/dispatch-proofs/33333333-3333-4333-8333-333333333333/scale.jpg',
       25000
     ) $$,
  NULL,
  'vendor_mark_ready_for_pickup rejects unpaid order'
);

-- -----------------------------------------------------------------------------
-- 8. Transactional Idempotent Webhook + Dispatch Lockout & Status Machine (S3, S9)
-- -----------------------------------------------------------------------------
RESET ROLE;

-- Partial payment on solo order must NOT become deposit_paid
SELECT is(
  (
    SELECT public.apply_payment_webhook(
      'paystack', 'evt-pgtap-partial-1', 'charge.success',
      (current_setting('pgtap.ord_res')::jsonb ->> 'payment_reference'),
      100000, 'NGN', 'success', '{}'::jsonb
    ) ->> 'order_status'
  ),
  'awaiting_payment',
  'partial payment on solo order stays awaiting_payment'
);

-- Full remaining payment moves order to ready_for_prep and replay is deduplicated
SELECT is(
  (
    SELECT public.apply_payment_webhook(
      'paystack', 'evt-pgtap-full-2', 'charge.success',
      (current_setting('pgtap.ord_res')::jsonb ->> 'payment_reference'),
      ((current_setting('pgtap.ord_res')::jsonb ->> 'total_kobo')::bigint - 100000),
      'NGN', 'success', '{}'::jsonb
    ) ->> 'order_status'
  ),
  'ready_for_prep',
  'full verified webhook advances order to ready_for_prep'
);

SELECT is(
  (
    SELECT public.apply_payment_webhook(
      'paystack', 'evt-pgtap-full-2', 'charge.success',
      (current_setting('pgtap.ord_res')::jsonb ->> 'payment_reference'),
      ((current_setting('pgtap.ord_res')::jsonb ->> 'total_kobo')::bigint - 100000),
      'NGN', 'success', '{}'::jsonb
    ) ->> 'deduplicated'
  ),
  'true',
  'duplicate webhook event_id is safely deduplicated'
);

-- Vendor marks ready -> rider accepts -> 5 invalid pickup codes lock out -> skip-to-deliver rejected
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated","aal":"aal1"}', true);
SELECT set_config(
  'pgtap.assign_res',
  public.vendor_mark_ready_for_pickup(
    (current_setting('pgtap.ord_res')::jsonb ->> 'order_id')::uuid,
    'besidemall/dispatch-proofs/33333333-3333-4333-8333-333333333333/scale.jpg',
    25000
  )::TEXT,
  true
);

SELECT set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated","aal":"aal1"}', true);
SELECT public.rider_accept_assignment((current_setting('pgtap.assign_res')::jsonb ->> 'assignment_id')::uuid);

SELECT throws_ok(
  $$ SELECT public.rider_complete_delivery(
       (current_setting('pgtap.assign_res')::jsonb ->> 'assignment_id')::uuid,
       '000000',
       'besidemall/dispatch-proofs/66666666-6666-4666-8666-666666666666/pod.jpg'
     ) $$,
  NULL,
  'rider_complete_delivery rejects completion before in_transit'
);

-- 5 failed pickup attempts trigger persistent lockout
SELECT public.rider_confirm_pickup((current_setting('pgtap.assign_res')::jsonb ->> 'assignment_id')::uuid, '000001', 'intact');
SELECT public.rider_confirm_pickup((current_setting('pgtap.assign_res')::jsonb ->> 'assignment_id')::uuid, '000002', 'intact');
SELECT public.rider_confirm_pickup((current_setting('pgtap.assign_res')::jsonb ->> 'assignment_id')::uuid, '000003', 'intact');
SELECT public.rider_confirm_pickup((current_setting('pgtap.assign_res')::jsonb ->> 'assignment_id')::uuid, '000004', 'intact');
SELECT is(
  (SELECT public.rider_confirm_pickup((current_setting('pgtap.assign_res')::jsonb ->> 'assignment_id')::uuid, '000005', 'intact') ->> 'locked'),
  'true',
  'rider_confirm_pickup locks out after 5 wrong attempts'
);

-- -----------------------------------------------------------------------------
-- 9. Staff MFA (aal2) & Distinct Maker-Checker Enforcement (S11)
-- -----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal1"}', true);
SELECT throws_ok(
  $$ SELECT public.request_maker_checker_approval('manual_ledger_credit', '55555555-5555-4555-8555-555555555555', 'Test credit', '{}'::jsonb) $$,
  NULL,
  'staff with mfa_enforced=true is blocked at aal1'
);

SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated","aal":"aal2"}', true);
SELECT set_config(
  'pgtap.mc_res',
  public.request_maker_checker_approval(
    'manual_ledger_credit',
    '55555555-5555-4555-8555-555555555555',
    'Test manual credit',
    '{"delta_kobo":100000}'::jsonb
  )::TEXT,
  true
);

SELECT throws_ok(
  $$ SELECT public.decide_maker_checker_approval((current_setting('pgtap.mc_res')::jsonb ->> 'approval_id')::uuid, 'approved', 'Self') $$,
  NULL,
  'maker cannot approve own maker-checker request'
);

RESET ROLE;
SELECT * FROM finish();
ROLLBACK;
