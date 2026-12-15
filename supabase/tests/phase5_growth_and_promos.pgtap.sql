-- =============================================================================
-- BesideMall Phase 5 pgTAP Verification Suite
-- Verifies: Promo code admin creation, validation, checkout session discount
-- application, per-user redemption cap, referral code self-referral block &
-- attribution, verified-purchase review derivation, and anon safe reads.
-- Runs inside a rolled-back transaction (safe on live Supabase & PGlite).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(16);

DO $$
DECLARE
  v_owner UUID := '60000000-0000-4000-8000-000000000001';
  v_vend  UUID := '60000000-0000-4000-8000-000000000002';
  v_b1    UUID := '60000000-0000-4000-8000-000000000003';
  v_b2    UUID := '60000000-0000-4000-8000-000000000004';
  v_cat   UUID;
  v_vid   UUID;
  v_pid   UUID;
  v_var   UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_owner, 'p5-owner@besidemall.test'),
    (v_vend, 'p5-vend@besidemall.test'),
    (v_b1, 'p5-b1@besidemall.test'),
    (v_b2, 'p5-b2@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, account_type) VALUES
    (v_owner, 'p5-owner@besidemall.test', 'P5 Owner', 'individual'),
    (v_vend, 'p5-vend@besidemall.test', 'P5 Vendor', 'trader'),
    (v_b1, 'p5-b1@besidemall.test', 'P5 Buyer One', 'individual'),
    (v_b2, 'p5-b2@besidemall.test', 'P5 Buyer Two', 'individual')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.staff (user_id, is_active, mfa_enforced) VALUES (v_owner, true, true) ON CONFLICT DO NOTHING;
  INSERT INTO public.staff_roles (user_id, role) VALUES (v_owner, 'owner') ON CONFLICT DO NOTHING;

  SELECT id INTO v_cat FROM public.categories WHERE slug = 'grains-swallows' LIMIT 1;

  INSERT INTO public.vendors (owner_user_id, business_name, slug, contact_phone, pickup_state, pickup_city, pickup_address, status, supplier_type)
  VALUES (v_vend, 'P5 Pantry Mart', 'p5-pantry-mart', '08050001001', 'Lagos', 'Yaba', 'Yaba', 'active', 'trader')
  RETURNING id INTO v_vid;

  INSERT INTO public.products (vendor_id, category_id, slug, title, description, unit_label, solo_price_kobo, weight_grams, is_published, moderation_status, published_at)
  VALUES (v_vid, v_cat, 'p5-garri-5kg', 'P5 Crispy Garri', 'Dry garri', '5 kg', 1000000, 5000, true, 'active', now())
  RETURNING id INTO v_pid;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_pid, 'P5-GARRI-5KG', '5 kg pack', 0, 5000, 20, true)
  RETURNING id INTO v_var;

  PERFORM set_config('pgtap.p5_pid', v_pid::TEXT, true);
  PERFORM set_config('pgtap.p5_var', v_var::TEXT, true);
END $$;

-- 1. Anon can read published reviews & active ads cleanly, cannot create promo codes
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT lives_ok(
  format($$ SELECT public.get_product_reviews('%s'::uuid) $$, current_setting('pgtap.p5_pid')),
  'P5-01: anon can call get_product_reviews()'
);

SELECT lives_ok(
  $$ SELECT * FROM public.ad_campaigns LIMIT 1 $$,
  'P5-02: anon can read active ad_campaigns without permission error'
);

SELECT throws_ok(
  $$ SELECT public.admin_upsert_promo_code('HACK50', 'Hack', 'percent', 50) $$,
  NULL,
  'P5-03: anon cannot create promo codes'
);

RESET ROLE;

-- 2. Owner (AAL2) creates WELCOME1000 (₦1,000 flat off orders >= ₦5,000, max 1 use per user)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"60000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

SELECT is(
  (public.admin_upsert_promo_code('WELCOME1000', 'Launch ₦1,000 off', 'flat_kobo', 100000, NULL, 500000, 100, 1) ->> 'code'),
  'WELCOME1000',
  'P5-04: Owner creates promo code WELCOME1000 cleanly'
);

RESET ROLE;

-- 3. Buyer 1 validates & applies promo to real checkout session, blocked from double redemption
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"60000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  $$ SELECT public.validate_promo_code('WELCOME1000', 200000) $$,
  NULL,
  'P5-05: promo rejected below minimum order threshold'
);

SELECT is(
  (public.validate_promo_code('WELCOME1000', 1000000) ->> 'discount_kobo')::BIGINT,
  100000::BIGINT,
  'P5-06: validate_promo_code returns exact 100,000 kobo discount'
);

DO $$
DECLARE v_chk JSONB; v_app JSONB;
BEGIN
  SELECT public.create_checkout_session_orders(
    jsonb_build_array(jsonb_build_object('variant_id', current_setting('pgtap.p5_var'), 'qty', 1, 'mode', 'solo')),
    'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '10 Market Rd', 'Buyer One', '08055550001'
  ) INTO v_chk;

  PERFORM set_config('pgtap.p5_sess', v_chk ->> 'checkout_session_id', true);
  PERFORM set_config('pgtap.p5_orig_total', v_chk ->> 'total_kobo', true);

  SELECT public.apply_promo_to_checkout_session((v_chk ->> 'checkout_session_id')::UUID, 'WELCOME1000') INTO v_app;
  PERFORM set_config('pgtap.p5_new_total', v_app ->> 'new_total_kobo', true);
END $$;

SELECT is(
  current_setting('pgtap.p5_new_total')::BIGINT,
  current_setting('pgtap.p5_orig_total')::BIGINT - 100000,
  'P5-07: apply_promo_to_checkout_session deducts exact discount server-side'
);

SELECT throws_ok(
  $$ SELECT public.validate_promo_code('WELCOME1000', 1000000) $$,
  NULL,
  'P5-08: per_user_limit = 1 blocks Buyer 1 from reusing WELCOME1000'
);

-- 4. Referral program is OFF by default; Owner enables with custom reward ₦750 (75,000 kobo)
SELECT is(
  (public.get_or_create_my_referral_code() ->> 'enabled')::BOOLEAN,
  false,
  'P5-09a: referral program is OFF by default until Owner turns it on'
);

SELECT throws_ok(
  $$ SELECT public.apply_referral_code('BM-REF-ANY123') $$,
  NULL,
  'P5-09b: apply_referral_code blocked server-side while referral program is OFF'
);

RESET ROLE;
UPDATE public.platform_settings
SET referral_program_enabled = true, referral_reward_kobo = 75000
WHERE id = 1;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"60000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

-- Buyer 1 generates code, cannot self-refer; Buyer 2 applies it cleanly with exact Owner reward
DO $$
DECLARE v_ref JSONB;
BEGIN
  SELECT public.get_or_create_my_referral_code() INTO v_ref;
  PERFORM set_config('pgtap.p5_refcode', v_ref ->> 'code', true);
END $$;

SELECT ok(
  current_setting('pgtap.p5_refcode') LIKE 'BM-REF-%',
  'P5-09: Buyer 1 generates unique BM-REF referral code once enabled by Owner'
);

SELECT throws_ok(
  format($$ SELECT public.apply_referral_code('%s') $$, current_setting('pgtap.p5_refcode')),
  NULL,
  'P5-10: Buyer 1 cannot self-apply own referral code'
);

-- Unpurchased review is saved with is_verified_purchase = false (never forgeable!)
SELECT is(
  (public.submit_product_review(current_setting('pgtap.p5_pid')::UUID, 5.0, 'Looks great', 'Checking quality before buying', '[]'::jsonb) ->> 'is_verified_purchase')::BOOLEAN,
  false,
  'P5-11: review without delivered/paid order gets server-derived is_verified_purchase = false'
);

RESET ROLE;

-- Buyer 2 applies Buyer 1 referral code
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"60000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.apply_referral_code(current_setting('pgtap.p5_refcode')) ->> 'reward_kobo')::BIGINT,
  75000::BIGINT,
  'P5-12: Buyer 2 applies Buyer 1 referral code cleanly with live Owner-configured reward'
);

SELECT throws_ok(
  format($$ SELECT public.apply_referral_code('%s') $$, current_setting('pgtap.p5_refcode')),
  NULL,
  'P5-13: Buyer 2 cannot apply a second referral attribution'
);

RESET ROLE;

SELECT is(
  (SELECT total_referrals FROM public.referral_codes WHERE code = current_setting('pgtap.p5_refcode')),
  1,
  'P5-14: referral_codes.total_referrals incremented cleanly to 1'
);

SELECT * FROM finish();

ROLLBACK;
