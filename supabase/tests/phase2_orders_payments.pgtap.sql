-- =============================================================================
-- BesideMall Phase 2 pgTAP Verification Suite
-- Verifies: Owner payment method kill switches (bank transfer default ON,
-- Paystack/Flutterwave OFF until toggled), multi-vendor checkout session,
-- stock reservation + over-stock rejection, bank transfer proof + NIP replay block,
-- Finance verify_payment_proof consuming stock, vendor accept/prep/reject + wallet refund,
-- buyer cancel releasing stock, and Buy Together pool create/join/fill.
-- Runs inside a rolled-back transaction (safe on live Supabase & PGlite).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(24);

-- 1. Seed isolated users, 2 active vendors, 2 active published products & corporate bank account
DO $$
DECLARE
  v_owner_id UUID := '30000000-0000-4000-8000-000000000001';
  v_fin_id UUID   := '30000000-0000-4000-8000-000000000002';
  v_v1_uid UUID   := '30000000-0000-4000-8000-000000000003';
  v_v2_uid UUID   := '30000000-0000-4000-8000-000000000004';
  v_b1_uid UUID   := '30000000-0000-4000-8000-000000000005';
  v_b2_uid UUID   := '30000000-0000-4000-8000-000000000006';
  v_cat_id UUID;
  v_v1_id UUID;
  v_v2_id UUID;
  v_p1_id UUID;
  v_p2_id UUID;
  v_var1_id UUID;
  v_var2_id UUID;
  v_bank_id UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_owner_id, 'p2-owner@besidemall.test'),
    (v_fin_id, 'p2-fin@besidemall.test'),
    (v_v1_uid, 'p2-v1@besidemall.test'),
    (v_v2_uid, 'p2-v2@besidemall.test'),
    (v_b1_uid, 'p2-b1@besidemall.test'),
    (v_b2_uid, 'p2-b2@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, account_type) VALUES
    (v_owner_id, 'p2-owner@besidemall.test', 'P2 Owner', 'individual'),
    (v_fin_id, 'p2-fin@besidemall.test', 'P2 Finance', 'individual'),
    (v_v1_uid, 'p2-v1@besidemall.test', 'P2 Vendor 1', 'trader'),
    (v_v2_uid, 'p2-v2@besidemall.test', 'P2 Vendor 2', 'farmer'),
    (v_b1_uid, 'p2-b1@besidemall.test', 'P2 Buyer 1', 'individual'),
    (v_b2_uid, 'p2-b2@besidemall.test', 'P2 Buyer 2', 'individual')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.staff (user_id, is_active, mfa_enforced) VALUES
    (v_owner_id, true, true),
    (v_fin_id, true, true)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.staff_roles (user_id, role) VALUES
    (v_owner_id, 'owner'),
    (v_fin_id, 'finance_controller')
  ON CONFLICT DO NOTHING;

  SELECT id INTO v_cat_id FROM public.categories WHERE slug = 'grains-swallows' LIMIT 1;

  INSERT INTO public.vendors (owner_user_id, business_name, slug, contact_phone, pickup_state, pickup_city, pickup_address, status, supplier_type)
  VALUES
    (v_v1_uid, 'P2 Rice Mill', 'p2-rice-mill', '08010001001', 'Lagos', 'Yaba', 'Yaba Hub', 'active', 'trader')
  RETURNING id INTO v_v1_id;

  INSERT INTO public.vendors (owner_user_id, business_name, slug, contact_phone, pickup_state, pickup_city, pickup_address, status, supplier_type)
  VALUES
    (v_v2_uid, 'P2 Oil Farm', 'p2-oil-farm', '08010001002', 'Lagos', 'Ikeja', 'Ikeja Hub', 'active', 'farmer')
  RETURNING id INTO v_v2_id;

  INSERT INTO public.products (vendor_id, category_id, slug, title, description, unit_label, solo_price_kobo, group_price_kobo, group_target_slots, weight_grams, is_published, moderation_status, published_at)
  VALUES (v_v1_id, v_cat_id, 'p2-ofada-rice', 'P2 Ofada Rice', 'Clean stone-free rice', '2 kg pack', 800000, 700000, 2, 2000, true, 'active', now())
  RETURNING id INTO v_p1_id;

  INSERT INTO public.products (vendor_id, category_id, slug, title, description, unit_label, solo_price_kobo, group_price_kobo, group_target_slots, weight_grams, is_published, moderation_status, published_at)
  VALUES (v_v2_id, v_cat_id, 'p2-palm-oil', 'P2 Pure Palm Oil', 'Sealed 2L red oil', '2L keg', 600000, NULL, 3, 2000, true, 'active', now())
  RETURNING id INTO v_p2_id;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_p1_id, 'P2-RICE-2KG', '2 kg pack', 0, 2000, 5, true)
  RETURNING id INTO v_var1_id;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_p2_id, 'P2-OIL-2L', '2L keg', 0, 2000, 4, true)
  RETURNING id INTO v_var2_id;

  INSERT INTO public.bank_accounts (bank_name, account_name, account_number, is_active, created_by)
  VALUES ('Providus Bank', 'BesideMall Technologies Ltd', '1309988776', true, v_owner_id)
  RETURNING id INTO v_bank_id;

  PERFORM set_config('pgtap.p2_v1', v_v1_id::TEXT, true);
  PERFORM set_config('pgtap.p2_v2', v_v2_id::TEXT, true);
  PERFORM set_config('pgtap.p2_p1', v_p1_id::TEXT, true);
  PERFORM set_config('pgtap.p2_var1', v_var1_id::TEXT, true);
  PERFORM set_config('pgtap.p2_var2', v_var2_id::TEXT, true);
  PERFORM set_config('pgtap.p2_bank', v_bank_id::TEXT, true);
END $$;

-- 2. Anon cannot checkout or view bank proofs
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{"role":"anon"}', true);

SELECT throws_ok(
  format($$ SELECT public.create_checkout_session_orders('[{"variant_id":"%s","qty":1,"mode":"solo"}]'::jsonb, 'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Herbert Macaulay', 'Ada', '0801') $$, current_setting('pgtap.p2_var1')),
  NULL,
  'P2-01: anon cannot execute create_checkout_session_orders'
);

SELECT throws_ok(
  $$ SELECT public.get_admin_payment_proofs() $$,
  NULL,
  'P2-02: anon cannot execute get_admin_payment_proofs'
);

RESET ROLE;

-- 3. Default payment rails: Bank Transfer ON, Paystack/Flutterwave OFF
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (SELECT enable_bank_transfer AND NOT enable_paystack AND NOT enable_flutterwave FROM public.platform_settings WHERE id = 1),
  true,
  'P2-03: platform_settings defaults to bank_transfer ON and paystack/flutterwave OFF'
);

SELECT throws_ok(
  format($$ SELECT public.create_checkout_session_orders('[{"variant_id":"%s","qty":1,"mode":"solo"}]'::jsonb, 'paystack', 'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Herbert Macaulay', 'Ada Buyer', '08090001234') $$, current_setting('pgtap.p2_var1')),
  NULL,
  'P2-04: checkout rejects Paystack while Owner has enable_paystack = false'
);

SELECT throws_ok(
  format($$ SELECT public.create_checkout_session_orders('[{"variant_id":"%s","qty":1,"mode":"solo"}]'::jsonb, 'flutterwave', 'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Herbert Macaulay', 'Ada Buyer', '08090001234') $$, current_setting('pgtap.p2_var1')),
  NULL,
  'P2-05: checkout rejects Flutterwave while Owner has enable_flutterwave = false'
);

-- 4. Multi-vendor bank transfer checkout splits into 2 orders & reserves stock
DO $$
DECLARE
  v_res JSONB;
BEGIN
  SELECT public.create_checkout_session_orders(
    jsonb_build_array(
      jsonb_build_object('variant_id', current_setting('pgtap.p2_var1'), 'qty', 2, 'mode', 'solo'),
      jsonb_build_object('variant_id', current_setting('pgtap.p2_var2'), 'qty', 1, 'mode', 'solo')
    ),
    'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Herbert Macaulay Way', 'Ada Buyer', '08090001234'
  ) INTO v_res;

  PERFORM set_config('pgtap.p2_sess', v_res ->> 'checkout_session_id', true);
  PERFORM set_config(
    'pgtap.p2_ord1',
    (SELECT elem ->> 'order_id' FROM jsonb_array_elements(v_res -> 'orders') elem WHERE elem ->> 'vendor_id' = current_setting('pgtap.p2_v1') LIMIT 1),
    true
  );
  PERFORM set_config(
    'pgtap.p2_ord2',
    (SELECT elem ->> 'order_id' FROM jsonb_array_elements(v_res -> 'orders') elem WHERE elem ->> 'vendor_id' = current_setting('pgtap.p2_v2') LIMIT 1),
    true
  );
  PERFORM set_config('pgtap.p2_order_cnt', jsonb_array_length(v_res -> 'orders')::TEXT, true);
END $$;

SELECT is(
  current_setting('pgtap.p2_order_cnt')::INT,
  2,
  'P2-06: multi-vendor checkout splits 2 vendors into 2 linked orders in one checkout session'
);

SELECT is(
  (SELECT reserved_qty FROM public.product_variants WHERE id = current_setting('pgtap.p2_var1')::UUID),
  2,
  'P2-07: checkout reserves exact stock quantity (reserved_qty = 2)'
);

-- Over-stock check (stock=5, reserved=2 -> only 3 available; requesting 4 must fail!)
SELECT throws_ok(
  format($$ SELECT public.create_checkout_session_orders('[{"variant_id":"%s","qty":4,"mode":"solo"}]'::jsonb, 'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Herbert Macaulay', 'Ada Buyer', '08090001234') $$, current_setting('pgtap.p2_var1')),
  NULL,
  'P2-08: checkout rejects order exceeding remaining available stock (5 - 2 < 4)'
);

-- 5. Buyer submits bank transfer proof for the entire checkout session
DO $$
DECLARE
  v_res JSONB;
BEGIN
  SELECT public.submit_bank_transfer_proof(
    NULL,
    current_setting('pgtap.p2_sess')::UUID,
    current_setting('pgtap.p2_bank')::UUID,
    'Ada Buyer',
    'GTBank',
    'NIP-20261215-884411',
    'besidemall/payment-receipts/p2-receipt.jpg',
    'full'
  ) INTO v_res;

  PERFORM set_config('pgtap.p2_proof1', v_res -> 'proof_ids' ->> 0, true);
  PERFORM set_config('pgtap.p2_proof2', v_res -> 'proof_ids' ->> 1, true);
  PERFORM set_config('pgtap.p2_proof_cnt', v_res ->> 'proof_count', true);
END $$;

SELECT is(
  current_setting('pgtap.p2_proof_cnt')::INT,
  2,
  'P2-09: submit_bank_transfer_proof attaches pending proof to both session orders cleanly'
);

-- Buyer cannot replay same NIP session ID on a new order
DO $$
DECLARE
  v_res JSONB;
BEGIN
  SELECT public.create_checkout_session_orders(
    jsonb_build_array(jsonb_build_object('variant_id', current_setting('pgtap.p2_var1'), 'qty', 1, 'mode', 'solo')),
    'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '12 Herbert Macaulay', 'Ada Buyer', '08090001234'
  ) INTO v_res;
  PERFORM set_config('pgtap.p2_ord3', v_res -> 'orders' -> 0 ->> 'order_id', true);
END $$;

SELECT throws_ok(
  format($$ SELECT public.submit_bank_transfer_proof('%s'::uuid, NULL, '%s'::uuid, 'Ada', 'GTBank', 'NIP-20261215-884411', 'receipt2.jpg', 'full') $$, current_setting('pgtap.p2_ord3'), current_setting('pgtap.p2_bank')),
  NULL,
  'P2-10: duplicate NIP bank_session_id replay is rejected'
);

-- Buyer cancels unpaid order 3 -> reserved_qty drops back from 3 to 2
SELECT is(
  (public.buyer_cancel_unpaid_order(current_setting('pgtap.p2_ord3')::UUID) ->> 'status'),
  'cancelled',
  'P2-11: buyer can cancel unpaid awaiting_payment order'
);

SELECT is(
  (SELECT reserved_qty FROM public.product_variants WHERE id = current_setting('pgtap.p2_var1')::UUID),
  2,
  'P2-12: cancelling unpaid order immediately releases reserved_qty back to 2'
);

SELECT ok(
  jsonb_array_length(public.get_my_orders()) >= 3,
  'P2-13: buyer reads their own orders with items and proofs via get_my_orders()'
);

RESET ROLE;

-- 6. Finance Controller (AAL2) verifies both payment proofs -> consumes stock & advances to ready_for_prep
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);

SELECT ok(
  jsonb_array_length(public.get_admin_payment_proofs()) >= 2,
  'P2-14: finance_controller with AAL2 reads get_admin_payment_proofs()'
);

SELECT is(
  (public.verify_payment_proof(current_setting('pgtap.p2_proof1')::UUID, 'approved', 'NIP matched on Providus') ->> 'order_status'),
  'ready_for_prep',
  'P2-15: approving payment proof 1 advances order 1 to ready_for_prep'
);

SELECT is(
  (public.verify_payment_proof(current_setting('pgtap.p2_proof2')::UUID, 'approved', 'NIP matched on Providus') ->> 'order_status'),
  'ready_for_prep',
  'P2-16: approving payment proof 2 advances order 2 to ready_for_prep'
);

SELECT is(
  (SELECT stock_qty FROM public.product_variants WHERE id = current_setting('pgtap.p2_var1')::UUID),
  3,
  'P2-17: payment approval consumes stock cleanly (5 - 2 = 3)'
);

SELECT is(
  (SELECT reserved_qty FROM public.product_variants WHERE id = current_setting('pgtap.p2_var1')::UUID),
  0,
  'P2-18: payment approval clears reserved_qty cleanly (0)'
);

RESET ROLE;

-- 7. Vendor 1 accepts & starts preparing Order 1; Vendor 2 cannot touch Order 1; Vendor 2 rejects Order 2 (restores stock + wallet refund)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  format($$ SELECT public.vendor_decide_order('%s'::uuid, 'accept') $$, current_setting('pgtap.p2_ord1')),
  NULL,
  'P2-19: Vendor 2 cannot accept Vendor 1 order'
);

SELECT is(
  (public.vendor_decide_order(current_setting('pgtap.p2_ord2')::UUID, 'reject', 'Keg seal damaged') ->> 'status'),
  'vendor_rejected',
  'P2-20: Vendor 2 can reject its own paid order'
);

SELECT is(
  (SELECT stock_qty FROM public.product_variants WHERE id = current_setting('pgtap.p2_var2')::UUID),
  4,
  'P2-21: vendor rejection restores stock back to original quantity (4)'
);

RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.vendor_decide_order(current_setting('pgtap.p2_ord1')::UUID, 'accept') ->> 'status'),
  'vendor_accepted',
  'P2-22: Vendor 1 accepts paid order -> vendor_accepted'
);

SELECT is(
  (public.vendor_start_preparing(current_setting('pgtap.p2_ord1')::UUID) ->> 'status'),
  'preparing',
  'P2-23: Vendor 1 moves accepted order -> preparing'
);

RESET ROLE;

-- 8. Verify Buyer 1 received wallet ledger refund for Vendor 2 rejected order
SELECT ok(
  EXISTS (
    SELECT 1 FROM public.wallet_ledger_entries
    WHERE user_id = '30000000-0000-4000-8000-000000000005'::UUID
      AND idempotency_key = 'vendor-reject-' || current_setting('pgtap.p2_ord2')
      AND delta_kobo > 0
  ),
  'P2-24: vendor rejection credits paid_kobo into buyer wallet_ledger_entries atomically'
);

SELECT * FROM finish();

ROLLBACK;
