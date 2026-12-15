-- =============================================================================
-- BesideMall Phase 3 pgTAP Verification Suite
-- Verifies: Admin-only delivery_agents guard, dispatch offers, rider accept,
-- GPS location ping + rate limit, handoff chat, 6-digit pickup & delivery PIN,
-- escrow release -> vendor & rider payouts, payout settlement, and double-entry
-- ledger trial balance = ZERO imbalance!
-- Runs inside a single rolled-back transaction (safe on live Supabase & PGlite).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(18);

-- 1. Seed isolated pilot users, active vendor, active product, corporate bank & pending delivery agent
DO $$
DECLARE
  v_owner_id UUID := '40000000-0000-4000-8000-000000000001';
  v_fin_id UUID   := '40000000-0000-4000-8000-000000000002';
  v_vend_uid UUID := '40000000-0000-4000-8000-000000000003';
  v_rider_uid UUID := '40000000-0000-4000-8000-000000000004';
  v_buyer_uid UUID := '40000000-0000-4000-8000-000000000005';
  v_cat_id UUID;
  v_vendor_id UUID;
  v_prod_id UUID;
  v_var_id UUID;
  v_bank_id UUID;
  v_agent_id UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_owner_id, 'p3-owner@besidemall.test'),
    (v_fin_id, 'p3-fin@besidemall.test'),
    (v_vend_uid, 'p3-vendor@besidemall.test'),
    (v_rider_uid, 'p3-rider@besidemall.test'),
    (v_buyer_uid, 'p3-buyer@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, account_type) VALUES
    (v_owner_id, 'p3-owner@besidemall.test', 'P3 Owner', 'individual'),
    (v_fin_id, 'p3-fin@besidemall.test', 'P3 Finance', 'individual'),
    (v_vend_uid, 'p3-vendor@besidemall.test', 'P3 Vendor', 'trader'),
    (v_rider_uid, 'p3-rider@besidemall.test', 'P3 Rider', 'individual'),
    (v_buyer_uid, 'p3-buyer@besidemall.test', 'P3 Buyer', 'individual')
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

  INSERT INTO public.vendors (owner_user_id, business_name, slug, contact_phone, pickup_state, pickup_city, pickup_address, status, supplier_type, commission_pct)
  VALUES (v_vend_uid, 'P3 Yaba Depot', 'p3-yaba-depot', '08020001001', 'Lagos', 'Yaba', '14 Sabo Yaba', 'active', 'trader', 8.00)
  RETURNING id INTO v_vendor_id;

  INSERT INTO public.products (vendor_id, category_id, slug, title, description, unit_label, solo_price_kobo, weight_grams, is_published, moderation_status, published_at)
  VALUES (v_vendor_id, v_cat_id, 'p3-pilot-rice', 'P3 Pilot 5kg Rice', 'Sealed local rice', '5 kg pack', 1000000, 5000, true, 'active', now())
  RETURNING id INTO v_prod_id;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_prod_id, 'P3-RICE-5KG', '5 kg pack', 0, 5000, 10, true)
  RETURNING id INTO v_var_id;

  INSERT INTO public.bank_accounts (bank_name, account_name, account_number, is_active, created_by)
  VALUES ('Providus Bank', 'BesideMall Ltd', '1300011223', true, v_owner_id)
  RETURNING id INTO v_bank_id;

  -- Simulate admin-create-agent (service_role) creating pending_review agent
  INSERT INTO public.delivery_agents (user_id, agent_type, full_name, phone, vehicle_type, plate_number, assigned_zone_codes, status, is_available, is_gift_eligible, overall_score)
  VALUES (v_rider_uid, 'in_house_rider', 'Sadiq Pilot Rider', '08030001001', 'bike', 'KJA-404-BM', ARRAY['ZONE_1_METRO'], 'pending_review', true, true, 4.95)
  RETURNING id INTO v_agent_id;

  PERFORM set_config('pgtap.p3_var', v_var_id::TEXT, true);
  PERFORM set_config('pgtap.p3_bank', v_bank_id::TEXT, true);
  PERFORM set_config('pgtap.p3_agent', v_agent_id::TEXT, true);
END $$;

-- 2. Enforce admin-only delivery_agents protection (users cannot insert or self-activate)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  $$ INSERT INTO public.delivery_agents (user_id, agent_type, full_name, phone, vehicle_type) VALUES ('40000000-0000-4000-8000-000000000005', 'freelance_rider', 'Hacker', '080', 'bike') $$,
  NULL,
  'P3-01: normal authenticated user cannot insert into delivery_agents'
);

SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT throws_ok(
  format($$ UPDATE public.delivery_agents SET status = 'active' WHERE id = '%s'::uuid $$, current_setting('pgtap.p3_agent')),
  NULL,
  'P3-02: pending delivery agent cannot self-activate status'
);

RESET ROLE;

-- 3. Owner (AAL2) activates the delivery agent
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal2"}', true);

SELECT is(
  (public.admin_manage_delivery_agent(current_setting('pgtap.p3_agent')::UUID, 'active', 'bike', ARRAY['ZONE_1_METRO'], true, 'Docs verified') ->> 'status'),
  'active',
  'P3-03: Owner (AAL2) activates delivery agent cleanly'
);

RESET ROLE;

-- 4. Full pilot checkout -> bank proof -> Finance approval -> Vendor accept & mark ready
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000005","role":"authenticated","aal":"aal1"}', true);

DO $$
DECLARE v_chk JSONB; v_prf JSONB;
BEGIN
  SELECT public.create_checkout_session_orders(
    jsonb_build_array(jsonb_build_object('variant_id', current_setting('pgtap.p3_var'), 'qty', 1, 'mode', 'solo')),
    'bank_transfer', 'ZONE_1_METRO', 'Lagos', 'Yaba', '10 Commercial Ave', 'Tolu Buyer', '08055551212'
  ) INTO v_chk;

  PERFORM set_config('pgtap.p3_ord', v_chk -> 'orders' -> 0 ->> 'order_id', true);

  SELECT public.submit_bank_transfer_proof(
    (v_chk -> 'orders' -> 0 ->> 'order_id')::UUID, NULL, current_setting('pgtap.p3_bank')::UUID,
    'Tolu Buyer', 'Kuda', 'NIP-P3-PILOT-9001', 'receipts/p3.jpg', 'full'
  ) INTO v_prf;

  PERFORM set_config('pgtap.p3_proof', v_prf -> 'proof_ids' ->> 0, true);
END $$;

RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);

SELECT is(
  (public.verify_payment_proof(current_setting('pgtap.p3_proof')::UUID, 'approved', 'Matched NIP') ->> 'order_status'),
  'ready_for_prep',
  'P3-04: Finance approves pilot bank transfer -> ready_for_prep'
);

RESET ROLE;

-- Vendor accepts, prepares, and marks ready -> generates pickup code + dispatch offer
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.vendor_decide_order(current_setting('pgtap.p3_ord')::UUID, 'accept') ->> 'status'),
  'vendor_accepted',
  'P3-05: Vendor accepts paid pilot order'
);

DO $$
DECLARE v_ready JSONB;
BEGIN
  SELECT public.vendor_mark_ready_for_pickup(
    current_setting('pgtap.p3_ord')::UUID,
    'dispatch-proofs/p3-pack.jpg',
    5000,
    'Scale verified 5.0 kg'
  ) INTO v_ready;

  PERFORM set_config('pgtap.p3_assign', v_ready ->> 'assignment_id', true);
  PERFORM set_config('pgtap.p3_pcode', v_ready ->> 'pickup_handover_code', true);
  PERFORM set_config('pgtap.p3_offers', v_ready ->> 'offers_created', true);
END $$;

SELECT ok(
  current_setting('pgtap.p3_offers')::INT >= 1,
  'P3-06: vendor_mark_ready_for_pickup automatically creates targeted dispatch offer(s)'
);

RESET ROLE;

-- Grab the private 6-digit buyer delivery PIN from the buyer notification (as superuser for test verification)
DO $$
DECLARE v_body TEXT; v_pin TEXT; v_offer_id UUID;
BEGIN
  SELECT body INTO v_body FROM public.notifications
  WHERE recipient_user_id = '40000000-0000-4000-8000-000000000005'::UUID
    AND title LIKE 'Delivery PIN for Order%'
  ORDER BY created_at DESC LIMIT 1;

  v_pin := substring(v_body FROM '\(([0-9]{6})\)');
  PERFORM set_config('pgtap.p3_dpin', COALESCE(v_pin, ''), true);

  SELECT id INTO v_offer_id FROM public.dispatch_offers
  WHERE assignment_id = current_setting('pgtap.p3_assign')::UUID
    AND agent_id = current_setting('pgtap.p3_agent')::UUID
    AND status = 'pending'
  LIMIT 1;
  PERFORM set_config('pgtap.p3_offer_id', COALESCE(v_offer_id::TEXT, ''), true);
END $$;

SELECT ok(
  length(current_setting('pgtap.p3_dpin')) = 6 AND current_setting('pgtap.p3_offer_id') <> '',
  'P3-07: buyer received private 6-digit PIN and rider received targeted dispatch offer'
);

-- 5. Rider accepts offer, pings GPS location, sends handoff chat, confirms pickup & completes delivery
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000004","role":"authenticated","aal":"aal1"}', true);

SELECT ok(
  (public.rider_respond_dispatch_offer(current_setting('pgtap.p3_offer_id')::UUID, 'accept') ->> 'assignment_id') IS NOT NULL,
  'P3-08: rider accepts targeted dispatch offer cleanly'
);

SELECT is(
  (public.rider_ping_location(current_setting('pgtap.p3_assign')::UUID, 6.5095, 3.3711, 12.5) ->> 'rate_limited')::BOOLEAN,
  false,
  'P3-09: rider records initial live GPS ping on active assignment'
);

SELECT is(
  (public.rider_ping_location(current_setting('pgtap.p3_assign')::UUID, 6.5100, 3.3715, 10.0) ->> 'rate_limited')::BOOLEAN,
  true,
  'P3-10: immediate duplicate GPS ping within 4s is rate-limited'
);

SELECT is(
  (public.send_handoff_message(current_setting('pgtap.p3_ord')::UUID, 'At Sabo gate now') ->> 'sender_role'),
  'rider',
  'P3-11: assigned rider posts message in scoped handoff chat'
);

SELECT is(
  (public.rider_confirm_pickup(current_setting('pgtap.p3_assign')::UUID, current_setting('pgtap.p3_pcode'), 'intact') ->> 'ok')::BOOLEAN,
  true,
  'P3-12: rider confirms pickup using vendor 6-digit code -> in_transit'
);

SELECT is(
  (public.rider_complete_delivery(current_setting('pgtap.p3_assign')::UUID, current_setting('pgtap.p3_dpin'), 'dispatch-proofs/p3-pod.jpg') ->> 'ok')::BOOLEAN,
  true,
  'P3-13: rider completes delivery using buyer 6-digit PIN + POD photo -> delivered'
);

RESET ROLE;

-- 6. Finance releases escrow, generates vendor & rider payouts, settles both, and checks Trial Balance = 0
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"40000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal2"}', true);

SELECT is(
  (public.release_escrow_and_generate_payouts(current_setting('pgtap.p3_ord')::UUID, true) ->> 'orders_released')::INT,
  1,
  'P3-14: Finance releases escrow and creates vendor + rider payouts'
);

DO $$
DECLARE v_vp UUID; v_rp UUID;
BEGIN
  SELECT vendor_payout_id, rider_payout_id INTO v_vp, v_rp FROM public.orders WHERE id = current_setting('pgtap.p3_ord')::UUID;
  PERFORM set_config('pgtap.p3_vp', COALESCE(v_vp::TEXT, ''), true);
  PERFORM set_config('pgtap.p3_rp', COALESCE(v_rp::TEXT, ''), true);
END $$;

SELECT is(
  (public.mark_payout_paid('vendor', current_setting('pgtap.p3_vp')::UUID, 'NIP-VEND-SETTLE-01') ->> 'status'),
  'paid',
  'P3-15: Finance marks vendor payout paid and posts settlement journal'
);

SELECT is(
  (public.mark_payout_paid('rider', current_setting('pgtap.p3_rp')::UUID, 'NIP-RIDER-SETTLE-01') ->> 'status'),
  'paid',
  'P3-16: Finance marks rider payout paid and posts settlement journal'
);

SELECT is(
  (public.get_ledger_trial_balance() ->> 'imbalance_kobo')::BIGINT,
  0::BIGINT,
  'P3-17: double-entry ledger trial balance has ZERO kobo imbalance after full pilot lifecycle'
);

RESET ROLE;

-- 7. Verify unbalanced journal entry is blocked at the database level
SELECT throws_ok(
  $$ SELECT private.post_balanced_journal('bad-journal-test', 'test', '1', 'Unbalanced', '[{"account_code":"1000_CASH_BANK","debit_kobo":1000,"credit_kobo":0},{"account_code":"2000_ESCROW_PAYABLE","debit_kobo":0,"credit_kobo":999}]'::jsonb) $$,
  NULL,
  'P3-18: private.post_balanced_journal blocks unbalanced entries (even 1 kobo off)'
);

SELECT * FROM finish();

ROLLBACK;
