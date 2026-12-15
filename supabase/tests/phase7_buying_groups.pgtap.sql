-- =============================================================================
-- BesideMall Phase 7 pgTAP Verification Suite (WhatsApp-Style Buying Groups)
-- Verifies: Invite-code gating, non-member privacy block, adding ANY product
-- (different from featured product), independent member delivery addresses,
-- live group chat, and starting new reusable rounds.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap;

BEGIN;

SELECT plan(14);

DO $$
DECLARE
  v_host    UUID := '80000000-0000-4000-8000-000000000001';
  v_mem2    UUID := '80000000-0000-4000-8000-000000000002';
  v_outsider UUID := '80000000-0000-4000-8000-000000000003';
  v_vend    UUID := '80000000-0000-4000-8000-000000000004';
  v_cat     UUID;
  v_vid     UUID;
  v_p1      UUID;
  v_p2      UUID;
  v_v1      UUID;
  v_v2      UUID;
BEGIN
  INSERT INTO auth.users (id, email) VALUES
    (v_host, 'p7-host@besidemall.test'),
    (v_mem2, 'p7-mem2@besidemall.test'),
    (v_outsider, 'p7-out@besidemall.test'),
    (v_vend, 'p7-vend@besidemall.test')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.profiles (id, email, full_name, phone, default_state, default_city) VALUES
    (v_host, 'p7-host@besidemall.test', 'Tunde Host', '08080000001', 'Lagos', 'Lekki'),
    (v_mem2, 'p7-mem2@besidemall.test', 'Amina Buyer', '08080000002', 'FCT', 'Wuse'),
    (v_outsider, 'p7-out@besidemall.test', 'Outsider User', '08080000003', 'Lagos', 'Ikeja'),
    (v_vend, 'p7-vend@besidemall.test', 'P7 Vendor', '08080000004', 'Lagos', 'Yaba')
  ON CONFLICT (id) DO NOTHING;

  SELECT id INTO v_cat FROM public.categories LIMIT 1;
  INSERT INTO public.vendors (
    owner_user_id, business_name, slug, contact_phone,
    pickup_state, pickup_city, pickup_address, status
  ) VALUES (
    v_vend, 'P7 Agro Mart', 'p7-agro-mart', '08080000004',
    'Lagos', 'Yaba', '5 Market Way', 'active'
  ) RETURNING id INTO v_vid;

  INSERT INTO public.products (
    vendor_id, category_id, slug, title, description, unit_label,
    solo_price_kobo, group_price_kobo, weight_grams, moderation_status, is_published
  ) VALUES
    (v_vid, v_cat, 'p7-local-rice', 'P7 Local Rice', 'Rice', '25 kg', 5000000, 4600000, 25000, 'active', true)
  RETURNING id INTO v_p1;

  INSERT INTO public.products (
    vendor_id, category_id, slug, title, description, unit_label,
    solo_price_kobo, group_price_kobo, weight_grams, moderation_status, is_published
  ) VALUES
    (v_vid, v_cat, 'p7-palm-oil', 'P7 Pure Palm Oil', 'Oil', '5 L', 1400000, 1250000, 5000, 'active', true)
  RETURNING id INTO v_p2;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_p1, 'P7-R-25', '25 kg sack', 0, 25000, 40, true) RETURNING id INTO v_v1;

  INSERT INTO public.product_variants (product_id, sku, label, price_delta_kobo, weight_grams, stock_qty, is_active)
  VALUES (v_p2, 'P7-O-5L', '5 L keg', 0, 5000, 40, true) RETURNING id INTO v_v2;

  PERFORM set_config('pgtap.p7_p1', v_p1::TEXT, true);
  PERFORM set_config('pgtap.p7_p2', v_p2::TEXT, true);
  PERFORM set_config('pgtap.p7_v1', v_v1::TEXT, true);
  PERFORM set_config('pgtap.p7_v2', v_v2::TEXT, true);
END $$;

-- 1. Host creates a private Buying Group pinned with Local Rice
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"80000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);

DO $$
DECLARE v_g JSONB;
BEGIN
  SELECT public.create_buying_group(
    'Lekki Estate Pantry Club', 'Monthly bulk food run',
    current_setting('pgtap.p7_p1')::UUID, 'split_pay', 'Lagos', 'Lekki', 'Gate 2', '#0F3D3E'
  ) INTO v_g;
  PERFORM set_config('pgtap.p7_gid', v_g ->> 'group_id', true);
  PERFORM set_config('pgtap.p7_code', v_g ->> 'invite_code', true);
END $$;

SELECT ok(current_setting('pgtap.p7_code') LIKE 'BM-GRP-%', 'P7-01: Buying Group generates BM-GRP invite code');
SELECT is(
  (public.add_buying_group_item(current_setting('pgtap.p7_gid')::UUID, current_setting('pgtap.p7_p1')::UUID, current_setting('pgtap.p7_v1')::UUID, 1, 'For Saturday') ->> 'ok')::BOOLEAN,
  true,
  'P7-02: Host adds featured product to group basket'
);

RESET ROLE;

-- 2. Outsider cannot read items or post messages without joining by invite code
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"80000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.get_buying_group_detail(current_setting('pgtap.p7_code')) ->> 'requires_join')::BOOLEAN,
  true,
  'P7-03: non-member sees requires_join=true and cannot read private basket/messages'
);
SELECT throws_ok(
  format($$ SELECT public.send_buying_group_message('%s'::UUID, 'Spam!') $$, current_setting('pgtap.p7_gid')),
  NULL,
  'P7-04: non-member cannot post messages in private group'
);

RESET ROLE;

-- 3. Member 2 joins with invite code, picks a DIFFERENT product (Palm Oil!), sets OWN Abuja address, and chats
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"80000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.join_buying_group_by_code(current_setting('pgtap.p7_code')) ->> 'ok')::BOOLEAN,
  true,
  'P7-05: Member 2 joins Buying Group with invite code'
);
SELECT is(
  (public.add_buying_group_item(current_setting('pgtap.p7_gid')::UUID, current_setting('pgtap.p7_p2')::UUID, current_setting('pgtap.p7_v2')::UUID, 2, 'Deliver to Abuja') ->> 'unit_price_kobo')::BIGINT,
  1250000::BIGINT,
  'P7-06: Member 2 adds a DIFFERENT product (Palm Oil) at group price'
);
SELECT is(
  (public.update_my_group_delivery(current_setting('pgtap.p7_gid')::UUID, 'own_address', 'FCT', 'Wuse II', '14 Aminu Kano Cres', 'Amina Buyer', '08080000002') ->> 'delivery_mode'),
  'own_address',
  'P7-07: Member 2 sets independent delivery address for separate rider dispatch'
);
SELECT is(
  (public.send_buying_group_message(current_setting('pgtap.p7_gid')::UUID, 'Added my 2 kegs of palm oil!') ->> 'ok')::BOOLEAN,
  true,
  'P7-08: Member 2 posts message in group chat'
);
SELECT is(
  jsonb_array_length(public.get_buying_group_detail(current_setting('pgtap.p7_code')) -> 'items'),
  2,
  'P7-09: Group members see all items the group has added together'
);

RESET ROLE;

-- 4. Host starts reusable Round 2 cleanly
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"80000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}', true);

SELECT is(
  (public.start_new_buying_group_round(current_setting('pgtap.p7_gid')::UUID) ->> 'round_number')::INT,
  2,
  'P7-10: Host starts Round 2 cleanly on reusable Buying Group'
);

-- 5. Host switches group to Curated Product List (Rice only) + Equal Quantity (2x per member)
SELECT is(
  (public.update_buying_group_rules(
    current_setting('pgtap.p7_gid')::UUID,
    'curated_list',
    ARRAY[current_setting('pgtap.p7_p1')::UUID],
    'equal_fixed',
    2
  ) ->> 'quantity_rule'),
  'equal_fixed',
  'P7-11: Host locks group to curated product list with equal fixed quantity (2x)'
);

-- Curated product enforcement: Palm Oil (not in allowed_product_ids) must be rejected
SELECT throws_ok(
  format($$ SELECT public.add_buying_group_item('%s'::UUID, '%s'::UUID, '%s'::UUID, 1, NULL) $$,
    current_setting('pgtap.p7_gid'), current_setting('pgtap.p7_p2'), current_setting('pgtap.p7_v2')),
  NULL,
  'P7-12: Curated product group rejects items outside host selected list'
);

-- Equal quantity enforcement: requesting qty=5 is coerced to fixed_qty_per_member=2
SELECT is(
  (public.add_buying_group_item(current_setting('pgtap.p7_gid')::UUID, current_setting('pgtap.p7_p1')::UUID, current_setting('pgtap.p7_v1')::UUID, 5, NULL) ->> 'qty')::INT,
  2,
  'P7-13: Equal quantity rule enforces fixed_qty_per_member (2x) regardless of requested qty'
);

-- Equal quantity enforcement: adding same product a second time in the same round is blocked
SELECT throws_ok(
  format($$ SELECT public.add_buying_group_item('%s'::UUID, '%s'::UUID, '%s'::UUID, 2, NULL) $$,
    current_setting('pgtap.p7_gid'), current_setting('pgtap.p7_p1'), current_setting('pgtap.p7_v1')),
  NULL,
  'P7-14: Equal quantity rule prevents duplicate addition of same product in same round'
);

RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
