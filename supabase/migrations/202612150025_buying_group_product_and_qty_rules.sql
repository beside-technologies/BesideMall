-- =============================================================================
-- Migration 0025: Buying Group Host Controls — Curated Product Set & Quantity Rules
-- =============================================================================
-- Allows a Buying Group host to configure:
--   1. product_scope: 'any_catalog' (members pick anything) OR 'curated_list'
--      (tied to 1 product or a specific set of products the host selects).
--   2. quantity_rule: 'member_choice' (each member picks their own qty) OR
--      'equal_fixed' (every member gets the exact same fixed quantity per product).
-- =============================================================================

ALTER TABLE public.buying_groups
  ADD COLUMN IF NOT EXISTS product_scope TEXT NOT NULL DEFAULT 'any_catalog'
    CHECK (product_scope IN ('any_catalog', 'curated_list')),
  ADD COLUMN IF NOT EXISTS allowed_product_ids UUID[] NOT NULL DEFAULT '{}'::uuid[],
  ADD COLUMN IF NOT EXISTS quantity_rule TEXT NOT NULL DEFAULT 'member_choice'
    CHECK (quantity_rule IN ('member_choice', 'equal_fixed')),
  ADD COLUMN IF NOT EXISTS fixed_qty_per_member INT NOT NULL DEFAULT 1
    CHECK (fixed_qty_per_member BETWEEN 1 AND 50);

-- Backfill featured_product_id into allowed_product_ids if a group is ever switched to curated_list
UPDATE public.buying_groups
SET allowed_product_ids = ARRAY[featured_product_id]
WHERE product_scope = 'curated_list'
  AND COALESCE(pg_catalog.array_length(allowed_product_ids, 1), 0) = 0
  AND featured_product_id IS NOT NULL;

-- Drop old 8-arg create_buying_group signature cleanly before replacing with 12-arg default-compatible version
DROP FUNCTION IF EXISTS public.create_buying_group(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.create_buying_group(
  p_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_featured_product_id UUID DEFAULT NULL,
  p_billing_mode TEXT DEFAULT 'split_pay',
  p_shared_drop_state TEXT DEFAULT 'Lagos',
  p_shared_drop_city TEXT DEFAULT NULL,
  p_shared_drop_address TEXT DEFAULT NULL,
  p_accent_hex TEXT DEFAULT '#0F3D3E',
  p_product_scope TEXT DEFAULT 'any_catalog',
  p_allowed_product_ids UUID[] DEFAULT NULL,
  p_quantity_rule TEXT DEFAULT 'member_choice',
  p_fixed_qty_per_member INT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_name TEXT := LEFT(pg_catalog.btrim(COALESCE(p_name, '')), 80);
  v_accent TEXT := COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_accent_hex, '')), ''), '#0F3D3E');
  v_scope TEXT := CASE WHEN p_product_scope = 'curated_list' THEN 'curated_list' ELSE 'any_catalog' END;
  v_qty_rule TEXT := CASE WHEN p_quantity_rule = 'equal_fixed' THEN 'equal_fixed' ELSE 'member_choice' END;
  v_fixed_qty INT := GREATEST(1, LEAST(COALESCE(p_fixed_qty_per_member, 1), 50));
  v_allowed UUID[] := COALESCE(p_allowed_product_ids, '{}'::uuid[]);
  v_featured UUID := p_featured_product_id;
  v_code TEXT;
  v_group_id UUID;
  v_profile RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF pg_catalog.length(v_name) < 2 THEN RAISE EXCEPTION 'Enter a buying group name'; END IF;
  IF v_accent !~ '^#[0-9A-Fa-f]{6}$' THEN v_accent := '#0F3D3E'; END IF;

  -- Deduplicate and validate curated product list when scope = 'curated_list'
  IF v_scope = 'curated_list' THEN
    IF COALESCE(pg_catalog.array_length(v_allowed, 1), 0) = 0 AND v_featured IS NOT NULL THEN
      v_allowed := ARRAY[v_featured];
    END IF;
    SELECT COALESCE(pg_catalog.array_agg(DISTINCT p.id), '{}'::uuid[])
    INTO v_allowed
    FROM public.products p
    WHERE p.id = ANY(v_allowed)
      AND p.is_published = true
      AND p.moderation_status = 'active';

    IF COALESCE(pg_catalog.array_length(v_allowed, 1), 0) = 0 THEN
      RAISE EXCEPTION 'Select at least one active product for a curated buying group';
    END IF;

    IF v_featured IS NULL THEN
      v_featured := v_allowed[1];
    END IF;
  ELSE
    v_allowed := '{}'::uuid[];
  END IF;

  SELECT full_name, phone, default_state, default_city, default_address
  INTO v_profile
  FROM public.profiles WHERE id = v_uid;

  v_code := 'BM-GRP-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  INSERT INTO public.buying_groups (
    invite_code, name, description, accent_hex, creator_user_id,
    featured_product_id, billing_mode,
    shared_drop_state, shared_drop_city, shared_drop_address,
    product_scope, allowed_product_ids, quantity_rule, fixed_qty_per_member
  )
  VALUES (
    v_code, v_name, LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_description, '')), ''), 240),
    v_accent, v_uid, v_featured,
    CASE WHEN p_billing_mode = 'host_pays_all' THEN 'host_pays_all' ELSE 'split_pay' END,
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_state, '')), ''), COALESCE(v_profile.default_state, 'Lagos')),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_city, '')), ''), COALESCE(v_profile.default_city, '')),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_address, '')), ''), COALESCE(v_profile.default_address, '')),
    v_scope, v_allowed, v_qty_rule, v_fixed_qty
  )
  RETURNING id INTO v_group_id;

  INSERT INTO public.buying_group_members (
    group_id, user_id, role, delivery_mode,
    delivery_state, delivery_city, delivery_address, recipient_name, recipient_phone
  )
  VALUES (
    v_group_id, v_uid, 'host', 'shared_drop',
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_state, '')), ''), v_profile.default_state),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_city, '')), ''), v_profile.default_city),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_address, '')), ''), v_profile.default_address),
    NULLIF(v_profile.full_name, ''),
    v_profile.phone
  );

  INSERT INTO public.buying_group_messages (group_id, sender_user_id, message_type, body)
  VALUES (
    v_group_id, v_uid, 'system',
    COALESCE(NULLIF(v_profile.full_name, ''), 'Group Host') || ' created "' || v_name || '". Share invite code ' || v_code || ' to add members.'
  );

  RETURN jsonb_build_object(
    'ok', true,
    'group_id', v_group_id,
    'invite_code', v_code,
    'name', v_name,
    'product_scope', v_scope,
    'quantity_rule', v_qty_rule,
    'fixed_qty_per_member', v_fixed_qty
  );
END;
$$;

-- Host can update product scope & quantity rules anytime
CREATE OR REPLACE FUNCTION public.update_buying_group_rules(
  p_group_id UUID,
  p_product_scope TEXT,
  p_allowed_product_ids UUID[] DEFAULT NULL,
  p_quantity_rule TEXT DEFAULT 'member_choice',
  p_fixed_qty_per_member INT DEFAULT 1
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_grp RECORD;
  v_scope TEXT := CASE WHEN p_product_scope = 'curated_list' THEN 'curated_list' ELSE 'any_catalog' END;
  v_qty_rule TEXT := CASE WHEN p_quantity_rule = 'equal_fixed' THEN 'equal_fixed' ELSE 'member_choice' END;
  v_fixed_qty INT := GREATEST(1, LEAST(COALESCE(p_fixed_qty_per_member, 1), 50));
  v_allowed UUID[] := COALESCE(p_allowed_product_ids, '{}'::uuid[]);
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_grp FROM public.buying_groups WHERE id = p_group_id FOR UPDATE;
  IF v_grp IS NULL OR v_grp.creator_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only the group host can update group rules';
  END IF;

  IF v_scope = 'curated_list' THEN
    SELECT COALESCE(pg_catalog.array_agg(DISTINCT p.id), '{}'::uuid[])
    INTO v_allowed
    FROM public.products p
    WHERE p.id = ANY(v_allowed)
      AND p.is_published = true
      AND p.moderation_status = 'active';

    IF COALESCE(pg_catalog.array_length(v_allowed, 1), 0) = 0 THEN
      RAISE EXCEPTION 'Select at least one active product for a curated buying group';
    END IF;
  ELSE
    v_allowed := '{}'::uuid[];
  END IF;

  UPDATE public.buying_groups
  SET product_scope = v_scope,
      allowed_product_ids = v_allowed,
      featured_product_id = CASE WHEN v_scope = 'curated_list' THEN v_allowed[1] ELSE featured_product_id END,
      quantity_rule = v_qty_rule,
      fixed_qty_per_member = v_fixed_qty,
      updated_at = now()
  WHERE id = p_group_id;

  INSERT INTO public.buying_group_messages (group_id, sender_user_id, message_type, body)
  VALUES (
    p_group_id, v_uid, 'system',
    'Host updated group rules: ' ||
    CASE WHEN v_scope = 'curated_list' THEN pg_catalog.array_length(v_allowed, 1)::TEXT || ' selected product(s)' ELSE 'Any catalog foodstuff' END ||
    ' · ' ||
    CASE WHEN v_qty_rule = 'equal_fixed' THEN 'Equal quantity (' || v_fixed_qty::TEXT || 'x per member)' ELSE 'Members choose own quantity' END
  );

  RETURN jsonb_build_object(
    'ok', true,
    'product_scope', v_scope,
    'allowed_product_ids', v_allowed,
    'quantity_rule', v_qty_rule,
    'fixed_qty_per_member', v_fixed_qty
  );
END;
$$;

-- Update get_buying_group_detail to return product_scope, quantity_rule, fixed_qty_per_member, and full allowed_products cards
CREATE OR REPLACE FUNCTION public.get_buying_group_detail(p_invite_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_invite_code, '')));
  v_grp RECORD;
  v_is_member BOOLEAN;
  v_featured JSONB := NULL;
  v_allowed_products JSONB := '[]'::jsonb;
  v_members JSONB;
  v_items JSONB;
  v_messages JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_grp FROM public.buying_groups WHERE pg_catalog.upper(invite_code) = v_norm;
  IF v_grp IS NULL THEN RETURN NULL; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.buying_group_members WHERE group_id = v_grp.id AND user_id = v_uid
  ) INTO v_is_member;

  IF NOT v_is_member THEN
    RETURN jsonb_build_object(
      'requires_join', true,
      'id', v_grp.id,
      'invite_code', v_grp.invite_code,
      'name', v_grp.name,
      'description', v_grp.description,
      'accent_hex', v_grp.accent_hex,
      'member_count', (SELECT COUNT(*) FROM public.buying_group_members WHERE group_id = v_grp.id)
    );
  END IF;

  IF v_grp.featured_product_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'id', p.id,
      'slug', p.slug,
      'title', p.title,
      'unit_label', p.unit_label,
      'solo_price_kobo', p.solo_price_kobo,
      'group_price_kobo', p.group_price_kobo,
      'image_urls', p.image_urls,
      'vendor_name', v.business_name,
      'default_variant_id', (SELECT pv.id FROM public.product_variants pv WHERE pv.product_id = p.id AND pv.is_active = true ORDER BY pv.price_delta_kobo ASC LIMIT 1)
    )
    INTO v_featured
    FROM public.products p
    JOIN public.vendors v ON v.id = p.vendor_id
    WHERE p.id = v_grp.featured_product_id;
  END IF;

  IF v_grp.product_scope = 'curated_list' AND COALESCE(pg_catalog.array_length(v_grp.allowed_product_ids, 1), 0) > 0 THEN
    SELECT COALESCE(pg_catalog.jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'slug', p.slug,
        'title', p.title,
        'unit_label', p.unit_label,
        'solo_price_kobo', p.solo_price_kobo,
        'group_price_kobo', p.group_price_kobo,
        'image_urls', p.image_urls,
        'vendor_name', v.business_name,
        'variants', COALESCE((
          SELECT pg_catalog.jsonb_agg(
            jsonb_build_object(
              'id', pv.id,
              'label', pv.label,
              'price_delta_kobo', pv.price_delta_kobo,
              'weight_grams', pv.weight_grams,
              'stock_qty', GREATEST(0, pv.stock_qty - pv.reserved_qty)
            ) ORDER BY pv.price_delta_kobo ASC
          )
          FROM public.product_variants pv
          WHERE pv.product_id = p.id AND pv.is_active = true
        ), '[]'::jsonb)
      )
    ), '[]'::jsonb)
    INTO v_allowed_products
    FROM public.products p
    JOIN public.vendors v ON v.id = p.vendor_id
    WHERE p.id = ANY(v_grp.allowed_product_ids)
      AND p.is_published = true
      AND p.moderation_status = 'active';
  END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'user_id', m.user_id,
      'display_name', COALESCE(NULLIF(pr.full_name, ''), pg_catalog.split_part(COALESCE(pr.email, 'Member'), '@', 1)),
      'initials', pg_catalog.upper(SUBSTRING(COALESCE(NULLIF(pr.full_name, ''), COALESCE(pr.email, 'BM')) FROM 1 FOR 2)),
      'role', m.role,
      'delivery_mode', m.delivery_mode,
      'delivery_state', m.delivery_state,
      'delivery_city', m.delivery_city,
      'delivery_address', CASE WHEN m.user_id = v_uid OR m.delivery_mode = 'shared_drop' THEN m.delivery_address ELSE NULL END,
      'recipient_name', CASE WHEN m.user_id = v_uid THEN m.recipient_name ELSE NULL END,
      'recipient_phone', CASE WHEN m.user_id = v_uid THEN m.recipient_phone ELSE NULL END,
      'is_me', (m.user_id = v_uid),
      'joined_at', m.joined_at
    ) ORDER BY (m.role = 'host') DESC, m.joined_at ASC
  ), '[]'::jsonb)
  INTO v_members
  FROM public.buying_group_members m
  LEFT JOIN public.profiles pr ON pr.id = m.user_id
  WHERE m.group_id = v_grp.id;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', bi.id,
      'member_user_id', bi.member_user_id,
      'member_name', COALESCE(NULLIF(pr.full_name, ''), pg_catalog.split_part(COALESCE(pr.email, 'Member'), '@', 1)),
      'is_mine', (bi.member_user_id = v_uid),
      'product_id', bi.product_id,
      'product_slug', p.slug,
      'product_title', p.title,
      'vendor_name', v.business_name,
      'image_urls', p.image_urls,
      'variant_id', bi.variant_id,
      'variant_label', pv.label,
      'qty', bi.qty,
      'unit_price_kobo', bi.unit_price_snapshot_kobo,
      'line_total_kobo', bi.qty * bi.unit_price_snapshot_kobo,
      'weight_grams', bi.qty * bi.weight_grams_snapshot,
      'note', bi.note,
      'payment_status', bi.payment_status,
      'created_at', bi.created_at
    ) ORDER BY bi.created_at DESC
  ), '[]'::jsonb)
  INTO v_items
  FROM public.buying_group_items bi
  JOIN public.products p ON p.id = bi.product_id
  JOIN public.vendors v ON v.id = p.vendor_id
  JOIN public.product_variants pv ON pv.id = bi.variant_id
  LEFT JOIN public.profiles pr ON pr.id = bi.member_user_id
  WHERE bi.group_id = v_grp.id AND bi.round_number = v_grp.round_number;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', msg.id,
      'sender_user_id', msg.sender_user_id,
      'sender_name', COALESCE(NULLIF(pr.full_name, ''), pg_catalog.split_part(COALESCE(pr.email, 'System'), '@', 1)),
      'is_mine', (msg.sender_user_id = v_uid),
      'message_type', msg.message_type,
      'body', msg.body,
      'created_at', msg.created_at
    ) ORDER BY msg.created_at ASC
  ), '[]'::jsonb)
  INTO v_messages
  FROM (
    SELECT * FROM public.buying_group_messages
    WHERE group_id = v_grp.id
    ORDER BY created_at DESC
    LIMIT 60
  ) msg
  LEFT JOIN public.profiles pr ON pr.id = msg.sender_user_id;

  RETURN jsonb_build_object(
    'requires_join', false,
    'id', v_grp.id,
    'invite_code', v_grp.invite_code,
    'name', v_grp.name,
    'description', v_grp.description,
    'accent_hex', v_grp.accent_hex,
    'billing_mode', v_grp.billing_mode,
    'shared_drop_state', v_grp.shared_drop_state,
    'shared_drop_city', v_grp.shared_drop_city,
    'shared_drop_address', v_grp.shared_drop_address,
    'round_number', v_grp.round_number,
    'status', v_grp.status,
    'is_host', (v_grp.creator_user_id = v_uid),
    'product_scope', v_grp.product_scope,
    'allowed_product_ids', v_grp.allowed_product_ids,
    'allowed_products', v_allowed_products,
    'quantity_rule', v_grp.quantity_rule,
    'fixed_qty_per_member', v_grp.fixed_qty_per_member,
    'featured_product', v_featured,
    'members', v_members,
    'items', v_items,
    'messages', v_messages
  );
END;
$$;

-- Enforce product_scope & quantity_rule server-side inside add_buying_group_item
CREATE OR REPLACE FUNCTION public.add_buying_group_item(
  p_group_id UUID,
  p_product_id UUID,
  p_variant_id UUID,
  p_qty INT DEFAULT 1,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_grp RECORD;
  v_prod RECORD;
  v_var RECORD;
  v_effective_qty INT;
  v_unit_price BIGINT;
  v_item_id UUID;
  v_sender_name TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.is_buying_group_member(p_group_id)) THEN
    RAISE EXCEPTION 'Join this buying group with an invite code first';
  END IF;

  SELECT * INTO v_grp FROM public.buying_groups WHERE id = p_group_id;
  IF v_grp IS NULL OR v_grp.status <> 'open' THEN
    RAISE EXCEPTION 'This buying group round is not open for new items';
  END IF;

  -- Enforce Host's curated product scope when set
  IF v_grp.product_scope = 'curated_list' AND NOT (p_product_id = ANY(v_grp.allowed_product_ids)) THEN
    RAISE EXCEPTION 'This group only allows items from the host''s selected product list';
  END IF;

  -- Enforce Host's quantity rule (equal fixed quantity vs member choice)
  IF v_grp.quantity_rule = 'equal_fixed' THEN
    v_effective_qty := v_grp.fixed_qty_per_member;
    IF EXISTS (
      SELECT 1 FROM public.buying_group_items
      WHERE group_id = p_group_id
        AND round_number = v_grp.round_number
        AND member_user_id = v_uid
        AND product_id = p_product_id
    ) THEN
      RAISE EXCEPTION 'Equal quantity rule: you already added your %x share of this product in Round %',
        v_effective_qty, v_grp.round_number;
    END IF;
  ELSE
    v_effective_qty := GREATEST(1, LEAST(COALESCE(p_qty, 1), 100));
  END IF;

  SELECT id, title, solo_price_kobo, group_price_kobo, is_published, moderation_status
  INTO v_prod FROM public.products WHERE id = p_product_id;
  IF v_prod IS NULL OR NOT v_prod.is_published OR v_prod.moderation_status <> 'active' THEN
    RAISE EXCEPTION 'Product is unavailable';
  END IF;

  SELECT id, label, price_delta_kobo, weight_grams, stock_qty, reserved_qty
  INTO v_var FROM public.product_variants WHERE id = p_variant_id AND product_id = p_product_id AND is_active = true;
  IF v_var IS NULL THEN RAISE EXCEPTION 'Selected pack variant not found'; END IF;
  IF GREATEST(0, v_var.stock_qty - v_var.reserved_qty) < v_effective_qty THEN
    RAISE EXCEPTION 'Insufficient stock for selected quantity';
  END IF;

  v_unit_price := COALESCE(v_prod.group_price_kobo, v_prod.solo_price_kobo) + COALESCE(v_var.price_delta_kobo, 0);

  INSERT INTO public.buying_group_items (
    group_id, round_number, member_user_id, product_id, variant_id,
    qty, unit_price_snapshot_kobo, weight_grams_snapshot, note
  )
  VALUES (
    p_group_id, v_grp.round_number, v_uid, p_product_id, p_variant_id,
    v_effective_qty, v_unit_price, COALESCE(v_var.weight_grams, 1000),
    LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), ''), 160)
  )
  RETURNING id INTO v_item_id;

  SELECT COALESCE(NULLIF(full_name, ''), 'A member') INTO v_sender_name FROM public.profiles WHERE id = v_uid;

  INSERT INTO public.buying_group_messages (group_id, sender_user_id, message_type, body)
  VALUES (
    p_group_id, v_uid, 'system',
    v_sender_name || ' added ' || v_effective_qty::TEXT || 'x ' || v_prod.title || ' (' || v_var.label || ')'
  );

  UPDATE public.buying_groups SET updated_at = now() WHERE id = p_group_id;

  RETURN jsonb_build_object(
    'ok', true,
    'item_id', v_item_id,
    'qty', v_effective_qty,
    'unit_price_kobo', v_unit_price
  );
END;
$$;

-- Least-privilege grants
REVOKE ALL ON FUNCTION public.create_buying_group(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_buying_group(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID[], TEXT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.update_buying_group_rules(UUID, TEXT, UUID[], TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_buying_group_rules(UUID, TEXT, UUID[], TEXT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_buying_group_detail(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_buying_group_detail(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.add_buying_group_item(UUID, UUID, UUID, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_buying_group_item(UUID, UUID, UUID, INT, TEXT) TO authenticated;
