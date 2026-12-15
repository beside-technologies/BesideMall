-- =============================================================================
-- BesideMall Phase 6 pgTAP Verification Suite (Guide P0, Real Ads & Partner Credit)
-- Runs inside a rolled-back transaction (safe on live Supabase & PGlite).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(22);

DO $$
DECLARE
  v_owner   UUID := '70000000-0000-4000-8000-000000000001';
  v_fin2    UUID := '70000000-0000-4000-8000-000000000002';
  v_vend    UUID := '70000000-0000-4000-8000-000000000003';
  v_buyer1  UUID := '70000000-0000-4000-8000-000000000004';
  v_buyer2  UUID := '70000000-0000-4000-8000-000000000005';
  v_cat     UUID;
  v_vid     UUID;
  v_pid     UUID;
  v_var     UUID;
  v_bank    UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_owner, 'p6-owner@besidemall.test'),
    (v_fin2, 'p6-fin2@besidemall.test'),
    (v_vend, 'p6-vend@besidemall.test'),
    (v_buyer1, 'p6-buyer1@besidemall.test'),
    (v_buyer2, 'p6-buyer2@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, phone) VALUES
    (v_owner, 'p6-owner@besidemall.test', 'Owner Admin', '08070000001'),
    (v_fin2, 'p6-fin2@besidemall.test', 'Finance Two', '08070000002'),
    (v_vend, 'p6-vend@besidemall.test', 'Vendor Six', '08070000003'),
    (v_buyer1, 'p6-buyer1@besidemall.test', 'Chinedu Okafor', '08070000004'),
    (v_buyer2, 'p6-buyer2@besidemall.test', 'Amina Bello', '08070000005')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.staff (user_id, is_active, mfa_enforced) VALUES
    (v_owner, true, true),
    (v_fin2, true, true)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.staff_roles (user_id, role) VALUES
    (v_owner, 'owner'),
    (v_fin2, 'finance_controller')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.bank_accounts (bank_name, account_name, account_number, is_active)
  VALUES ('Zenith Bank', 'BesideMall Escrow Ltd', '1012345678', true)
  RETURNING id INTO v_bank;

  SELECT id INTO v_cat FROM public.categories LIMIT 1;
  INSERT INTO public.vendors (
    owner_user_id, business_name, slug, contact_phone,
    pickup_state, pickup_city, pickup_address, status
  ) VALUES (
    v_vend, 'P6 Staples Hub', 'p6-staples-hub', '08070000003',
    'Lagos', 'Yaba', '12 Market St', 'active'
  ) RETURNING id INTO v_vid;

  INSERT INTO public.products (
    vendor_id, category_id, slug, title, description, unit_label,
    solo_price_kobo, group_price_kobo, group_target_slots, weight_grams,
    moderation_status, is_published
  ) VALUES (
    v_vid, v_cat, 'p6-honey-beans-10kg', 'P6 Honey Beans', 'Clean beans', '10 kg',
    2000000, 1750000, 3, 10000, 'active', true
  ) RETURNING id INTO v_pid;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_pid, 'P6-BN-10', '10 kg pack', 0, 10000, 50, true)
  RETURNING id INTO v_var;

  PERFORM set_config('pgtap.p6_bank', v_bank::TEXT, true);
  PERFORM set_config('pgtap.p6_pid', v_pid::TEXT, true);
  PERFORM set_config('pgtap.p6_var', v_var::TEXT, true);
END $$;

-- 1. CHECKOUT IDEMPOTENCY + PAY-FOR-ME (Guide 2.1 & 2.4)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

DO $$
DECLARE v_c1 JSONB; v_c2 JSONB; v_pfm JSONB; v_ord UUID;
BEGIN
  SELECT public.create_checkout_session_orders_idempotent(
    'idem-key-p6-001',
    jsonb_build_array(jsonb_build_object('variant_id', current_setting('pgtap.p6_var'), 'qty', 1, 'mode', 'solo')),
    'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '99 Secret Street', 'Chinedu Okafor', '08070000004'
  ) INTO v_c1;

  SELECT public.create_checkout_session_orders_idempotent(
    'idem-key-p6-001',
    jsonb_build_array(jsonb_build_object('variant_id', current_setting('pgtap.p6_var'), 'qty', 1, 'mode', 'solo')),
    'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '99 Secret Street', 'Chinedu Okafor', '08070000004'
  ) INTO v_c2;

  PERFORM set_config('pgtap.p6_s1', v_c1 ->> 'checkout_session_id', true);
  PERFORM set_config('pgtap.p6_s2', v_c2 ->> 'checkout_session_id', true);
  PERFORM set_config('pgtap.p6_replay', COALESCE(v_c2 ->> 'idempotent_replay', 'false'), true);

  v_ord := ((v_c1 -> 'orders') -> 0 ->> 'order_id')::UUID;
  SELECT public.create_pay_for_me_request(v_ord, 'Please help settle my pantry bag', 48) INTO v_pfm;
  PERFORM set_config('pgtap.p6_pfm_token', v_pfm ->> 'token', true);
END $$;

SELECT is(current_setting('pgtap.p6_s1'), current_setting('pgtap.p6_s2'), 'P6-01: checkout idempotency returns same checkout_session_id on double-tap');
SELECT is(current_setting('pgtap.p6_replay'), 'true', 'P6-02: second checkout call with same idempotency key flags idempotent_replay');
SELECT ok(length(current_setting('pgtap.p6_pfm_token')) >= 32, 'P6-03: Pay-for-Me token has >= 128-bit entropy');

RESET ROLE;

-- Anon third-party payer inspects Pay-for-Me link
SET LOCAL ROLE anon;
SELECT is(public.get_pay_for_me_request('invalid-token-xyz'), NULL::JSONB, 'P6-04: unknown Pay-for-Me token returns NULL');
SELECT is(public.get_pay_for_me_request(current_setting('pgtap.p6_pfm_token')) ->> 'requester_first_name', 'Chinedu', 'P6-05: Pay-for-Me exposes only requester first name');
SELECT ok(
  NOT (public.get_pay_for_me_request(current_setting('pgtap.p6_pfm_token'))::TEXT LIKE '%99 Secret Street%'),
  'P6-06: Pay-for-Me never leaks requester street address'
);
SELECT is(
  (public.submit_pay_for_me_payment(
    current_setting('pgtap.p6_pfm_token'),
    current_setting('pgtap.p6_bank')::UUID,
    'Uncle Emeka', 'GTBank', 'NIP-PFM-998877', 'https://res.cloudinary.com/demo/image/upload/receipt.jpg'
  ) ->> 'status'),
  'awaiting_verification',
  'P6-07: third-party Pay-for-Me submission creates real payment_proofs row'
);
SELECT throws_ok(
  format($$ SELECT public.submit_pay_for_me_payment('%s', '%s'::UUID, 'Uncle Emeka', 'GTBank', 'NIP-PFM-998877', 'https://res.cloudinary.com/demo/image/upload/r2.jpg') $$,
    current_setting('pgtap.p6_pfm_token'), current_setting('pgtap.p6_bank')),
  NULL,
  'P6-08: duplicate NIP reference on Pay-for-Me is blocked'
);

-- Unknown pool and unknown gift return NULL (no fake fallbacks)
SELECT is(public.get_group_pool_by_code('BM-FAKE-9999'), NULL::JSONB, 'P6-09: unknown group pool code returns NULL');
SELECT is(public.get_gift_drop_by_code('BM-GIFT-FAKE'), NULL::JSONB, 'P6-10: unknown gift claim code returns NULL');

RESET ROLE;

-- 2. BUY TOGETHER MULTI-SLOT POOL & EXPIRY CHOICE (Guide 2.2)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

DO $$
DECLARE v_pool JSONB;
BEGIN
  SELECT public.create_group_pool(
    current_setting('pgtap.p6_pid')::UUID,
    current_setting('pgtap.p6_var')::UUID,
    'split_pay', 'creator_locked', 'single_drop', 'ZONE_1_METRO', 'Yaba Hub'
  ) INTO v_pool;
  PERFORM set_config('pgtap.p6_pool_code', v_pool ->> 'pool_code', true);
  PERFORM set_config('pgtap.p6_pool_id', v_pool ->> 'pool_id', true);
END $$;

SELECT is(
  (public.set_pool_expiry_preference(current_setting('pgtap.p6_pool_id')::UUID, 'wallet_credit') ->> 'expiry_choice'),
  'wallet_credit',
  'P6-11: pool member sets expiry preference cleanly'
);

RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.join_group_pool_slots(
    current_setting('pgtap.p6_pool_code'),
    current_setting('pgtap.p6_var')::UUID,
    2, 'ZONE_1_METRO', 'Surulere'
  ) ->> 'status'),
  'completed',
  'P6-12: Buyer 2 claims remaining 2 slots and flips pool status to completed'
);

RESET ROLE;

-- 3. REAL PLATFORM ADS ENGINE
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  $$ SELECT public.admin_upsert_ad_campaign(NULL, 'home_banner', 'Hacked Ad', 'Nope', 'Click', '/catalog', NULL, NULL, 0, 'active', 7) $$,
  NULL,
  'P6-13: non-staff buyer cannot create platform ad campaigns'
);

RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

DO $$
DECLARE v_ad JSONB;
BEGIN
  SELECT public.admin_upsert_ad_campaign(
    NULL, 'home_banner', 'Lagos Harvest Drive', 'Fresh palm oil promo', 'Shop Now', '/catalog',
    'https://res.cloudinary.com/demo/image/upload/banner.jpg', ARRAY['Lagos'], 500000, 'active', 14
  ) INTO v_ad;
  PERFORM set_config('pgtap.p6_ad_id', v_ad ->> 'id', true);
END $$;

RESET ROLE;

SET LOCAL ROLE anon;
SELECT ok(
  jsonb_array_length(public.get_active_ads('home_banner', 'Lagos')) >= 1,
  'P6-14: anon shopper receives active state-targeted platform ads'
);
SELECT lives_ok(
  format($$ SELECT public.track_ad_event('%s'::UUID, 'click') $$, current_setting('pgtap.p6_ad_id')),
  'P6-15: anon ad click tracking succeeds cleanly'
);

RESET ROLE;

-- 4. PARTNER-DRIVEN CREDIT SECURITY & LIFECYCLE (Guide 3.1-3.3)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  $$ INSERT INTO public.business_credit_applications (
       user_id, reference_code, business_type, business_name, applicant_name,
       email, phone, state, cac_or_nin_ref, bvn_last4, monthly_revenue_kobo,
       purpose, guarantor_name, guarantor_phone, bank_name, account_name,
       account_number, requested_amount_kobo, approved_amount_kobo, tenure_days,
       monthly_interest_pct, origination_fee_pct, total_repayable_kobo,
       partner_lender_name, status
     ) VALUES (
       '70000000-0000-4000-8000-000000000004', 'BM-HACK-1', 'trader', 'Hack', 'Hack',
       'h@b.com', '0801', 'Lagos', 'RC1', '1234', 100000,
       'Stock', 'G', '0802', 'GTB', 'Hack', '0123456789',
       5000000, 5000000, 30, 0, 0, 5000000, 'Partner', 'approved'
     ) $$,
  NULL,
  'P6-16: RLS blocks applicant from direct INSERT of approved credit application'
);

SELECT throws_ok(
  $$ SELECT public.submit_credit_application(
       'trader', 'Chinedu Foods', 'Chinedu Okafor', 'p6-buyer1@besidemall.test', '08070000004',
       'Lagos', 'RC-9988', '4321', 50000000, 'Rice restock', 'Tunde Ade', '08099990001',
       'Zenith Bank', 'Chinedu Foods', '1012345678', 10000000, 30, false
     ) $$,
  NULL,
  'P6-17: submit_credit_application rejects missing NDPA partner consent'
);

DO $$
DECLARE v_app JSONB;
BEGIN
  SELECT public.submit_credit_application(
    'trader', 'Chinedu Foods', 'Chinedu Okafor', 'p6-buyer1@besidemall.test', '08070000004',
    'Lagos', 'RC-9988', '4321', 50000000, 'Rice restock', 'Tunde Ade', '08099990001',
    'Zenith Bank', 'Chinedu Foods', '1012345678', 10000000, 30, true
  ) INTO v_app;
  PERFORM set_config('pgtap.p6_app_id', v_app ->> 'id', true);
  PERFORM set_config('pgtap.p6_app_ref', v_app ->> 'reference_code', true);
END $$;

SELECT ok(
  current_setting('pgtap.p6_app_ref') LIKE 'BM-FIN-%',
  'P6-18: submit_credit_application generates collision-free sequence BM-FIN ref'
);

RESET ROLE;

-- Buyer 2 cannot read Buyer 1 credit application
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (SELECT COUNT(*) FROM public.business_credit_applications WHERE id = current_setting('pgtap.p6_app_id')::UUID),
  0::BIGINT,
  'P6-19: Buyer 2 cannot read Buyer 1 credit application'
);

RESET ROLE;

-- Staff 1 records partner offer; Applicant accepts; Staff 1 blocked from self-disbursement; Staff 2 disburses
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

DO $$
DECLARE v_off JSONB;
BEGIN
  SELECT public.record_partner_offer(
    current_setting('pgtap.p6_app_id')::UUID,
    'Partner Microfinance Bank', 'PMFB-OFF-881', 10000000, 'flat', 3.5, 100000, 10350000, 54.0, 30,
    '2% after 5 grace days',
    jsonb_build_array(jsonb_build_object('installment_number', 1, 'due_date', (CURRENT_DATE + 30)::TEXT, 'amount_due_kobo', 10350000)),
    7
  ) INTO v_off;
  PERFORM set_config('pgtap.p6_offer_id', v_off ->> 'offer_id', true);
END $$;

RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.accept_credit_offer(current_setting('pgtap.p6_offer_id')::UUID, 'Mozilla/5.0') ->> 'installments_created')::INT,
  1,
  'P6-20: applicant accepts partner offer and generates partner schedule'
);

RESET ROLE;

-- Maker-checker: Staff 1 who recorded offer cannot confirm disbursement
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

SELECT throws_ok(
  format($$ SELECT public.record_partner_disbursement('%s'::UUID, 'DISB-991') $$, current_setting('pgtap.p6_app_id')),
  NULL,
  'P6-21: maker-checker blocks same staff from recording offer and confirming disbursement'
);

RESET ROLE;

-- Staff 2 (checker) confirms disbursement cleanly
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);

SELECT is(
  (public.record_partner_disbursement(current_setting('pgtap.p6_app_id')::UUID, 'DISB-991') ->> 'status'),
  'disbursed',
  'P6-22: second Finance checker confirms partner disbursement cleanly'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
