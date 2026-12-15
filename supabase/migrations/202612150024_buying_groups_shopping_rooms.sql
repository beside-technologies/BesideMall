-- =============================================================================
-- BesideMall Migration 0024: WhatsApp-Style Buying Groups (Shared Shopping Rooms)
-- - Private invite-code-gated groups (BM-GRP-XXXXXX)
-- - Optional General/Featured item + freedom for any member to add ANY product
-- - Per-member delivery mode (Shared Drop Hub OR Own Address -> independent rider)
-- - Live Shared Basket + Group Chat Feed + Individual Escrow Checkout per member
-- Idempotent migration (runs cleanly on top of migrations 0001-0023).
-- =============================================================================

-- 1. TABLES
CREATE TABLE IF NOT EXISTS public.buying_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invite_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  accent_hex TEXT NOT NULL DEFAULT '#0F3D3E' CHECK (accent_hex ~ '^#[0-9A-Fa-f]{6}$'),
  creator_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  featured_product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
  billing_mode TEXT NOT NULL DEFAULT 'split_pay' CHECK (billing_mode IN ('split_pay', 'host_pays_all')),
  shared_drop_state TEXT DEFAULT 'Lagos',
  shared_drop_city TEXT DEFAULT '',
  shared_drop_address TEXT DEFAULT '',
  round_number INT NOT NULL DEFAULT 1 CHECK (round_number >= 1),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'locked', 'completed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.buying_group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.buying_groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('host', 'member')),
  delivery_mode TEXT NOT NULL DEFAULT 'shared_drop' CHECK (delivery_mode IN ('shared_drop', 'own_address')),
  delivery_state TEXT,
  delivery_city TEXT,
  delivery_address TEXT,
  recipient_name TEXT,
  recipient_phone TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.buying_group_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.buying_groups(id) ON DELETE CASCADE,
  round_number INT NOT NULL DEFAULT 1 CHECK (round_number >= 1),
  member_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  variant_id UUID NOT NULL REFERENCES public.product_variants(id) ON DELETE RESTRICT,
  qty INT NOT NULL DEFAULT 1 CHECK (qty >= 1 AND qty <= 100),
  unit_price_snapshot_kobo BIGINT NOT NULL CHECK (unit_price_snapshot_kobo > 0),
  weight_grams_snapshot INT NOT NULL DEFAULT 1000 CHECK (weight_grams_snapshot > 0),
  note TEXT,
  checkout_session_id UUID REFERENCES public.checkout_sessions(id) ON DELETE SET NULL,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'pending_verification', 'paid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.buying_group_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.buying_groups(id) ON DELETE CASCADE,
  sender_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  message_type TEXT NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'system')),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bg_members_user ON public.buying_group_members (user_id, joined_at DESC);
CREATE INDEX IF NOT EXISTS idx_bg_items_group_round ON public.buying_group_items (group_id, round_number, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bg_messages_group ON public.buying_group_messages (group_id, created_at ASC);

-- 2. RLS (Strictly invite-code-gated: ONLY group members or staff can read group data!)
ALTER TABLE public.buying_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buying_group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buying_group_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buying_group_messages ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.is_buying_group_member(p_group_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.buying_group_members
    WHERE group_id = p_group_id AND user_id = (SELECT auth.uid())
  );
$$;

DROP POLICY IF EXISTS bg_select_member ON public.buying_groups;
CREATE POLICY bg_select_member ON public.buying_groups
  FOR SELECT TO authenticated
  USING ((SELECT private.is_buying_group_member(id)) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS bg_members_select_member ON public.buying_group_members;
CREATE POLICY bg_members_select_member ON public.buying_group_members
  FOR SELECT TO authenticated
  USING ((SELECT private.is_buying_group_member(group_id)) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS bg_items_select_member ON public.buying_group_items;
CREATE POLICY bg_items_select_member ON public.buying_group_items
  FOR SELECT TO authenticated
  USING ((SELECT private.is_buying_group_member(group_id)) OR (SELECT private.is_staff()));

DROP POLICY IF EXISTS bg_messages_select_member ON public.buying_group_messages;
CREATE POLICY bg_messages_select_member ON public.buying_group_messages
  FOR SELECT TO authenticated
  USING ((SELECT private.is_buying_group_member(group_id)) OR (SELECT private.is_staff()));

GRANT SELECT ON public.buying_groups, public.buying_group_members, public.buying_group_items, public.buying_group_messages TO authenticated;

-- Enable Supabase Realtime for live WhatsApp-like sync
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'buying_group_items') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.buying_group_items;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'buying_group_messages') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.buying_group_messages;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'buying_group_members') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.buying_group_members;
    END IF;
  END IF;
END $$;

-- 3. RPCs
CREATE OR REPLACE FUNCTION public.create_buying_group(
  p_name TEXT,
  p_description TEXT DEFAULT NULL,
  p_featured_product_id UUID DEFAULT NULL,
  p_billing_mode TEXT DEFAULT 'split_pay',
  p_shared_drop_state TEXT DEFAULT 'Lagos',
  p_shared_drop_city TEXT DEFAULT '',
  p_shared_drop_address TEXT DEFAULT '',
  p_accent_hex TEXT DEFAULT '#0F3D3E'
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
  v_code TEXT;
  v_group_id UUID;
  v_profile RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF pg_catalog.length(v_name) < 2 THEN RAISE EXCEPTION 'Enter a buying group name'; END IF;
  IF v_accent !~ '^#[0-9A-Fa-f]{6}$' THEN v_accent := '#0F3D3E'; END IF;

  SELECT full_name, phone, default_state, default_city, default_address
  INTO v_profile
  FROM public.profiles WHERE id = v_uid;

  v_code := 'BM-GRP-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));

  INSERT INTO public.buying_groups (
    invite_code, name, description, accent_hex, creator_user_id,
    featured_product_id, billing_mode,
    shared_drop_state, shared_drop_city, shared_drop_address
  )
  VALUES (
    v_code, v_name, LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_description, '')), ''), 240),
    v_accent, v_uid, p_featured_product_id,
    CASE WHEN p_billing_mode = 'host_pays_all' THEN 'host_pays_all' ELSE 'split_pay' END,
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_state, '')), ''), COALESCE(v_profile.default_state, 'Lagos')),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_city, '')), ''), COALESCE(v_profile.default_city, '')),
    COALESCE(NULLIF(pg_catalog.btrim(COALESCE(p_shared_drop_address, '')), ''), COALESCE(v_profile.default_address, ''))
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

  RETURN jsonb_build_object('ok', true, 'group_id', v_group_id, 'invite_code', v_code, 'name', v_name);
END;
$$;

CREATE OR REPLACE FUNCTION public.join_buying_group_by_code(p_invite_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_invite_code, '')));
  v_grp RECORD;
  v_profile RECORD;
  v_already BOOLEAN;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF pg_catalog.length(v_norm) < 6 THEN RAISE EXCEPTION 'Enter a valid group invite code (e.g. BM-GRP-XXXXXX)'; END IF;

  SELECT * INTO v_grp FROM public.buying_groups WHERE pg_catalog.upper(invite_code) = v_norm;
  IF v_grp IS NULL THEN RAISE EXCEPTION 'Buying group not found for invite code %', v_norm; END IF;
  IF v_grp.status = 'archived' THEN RAISE EXCEPTION 'This buying group has been archived'; END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.buying_group_members WHERE group_id = v_grp.id AND user_id = v_uid
  ) INTO v_already;

  IF NOT v_already THEN
    SELECT full_name, phone, default_state, default_city, default_address
    INTO v_profile FROM public.profiles WHERE id = v_uid;

    INSERT INTO public.buying_group_members (
      group_id, user_id, role, delivery_mode,
      delivery_state, delivery_city, delivery_address, recipient_name, recipient_phone
    )
    VALUES (
      v_grp.id, v_uid, 'member', 'shared_drop',
      v_profile.default_state, v_profile.default_city, v_profile.default_address,
      NULLIF(v_profile.full_name, ''), v_profile.phone
    );

    INSERT INTO public.buying_group_messages (group_id, sender_user_id, message_type, body)
    VALUES (
      v_grp.id, v_uid, 'system',
      COALESCE(NULLIF(v_profile.full_name, ''), 'A new member') || ' joined the buying group.'
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'group_id', v_grp.id,
    'invite_code', v_grp.invite_code,
    'name', v_grp.name,
    'already_member', v_already
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_buying_groups()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', g.id,
      'invite_code', g.invite_code,
      'name', g.name,
      'description', g.description,
      'accent_hex', g.accent_hex,
      'billing_mode', g.billing_mode,
      'round_number', g.round_number,
      'status', g.status,
      'my_role', m.role,
      'member_count', (SELECT COUNT(*) FROM public.buying_group_members bm WHERE bm.group_id = g.id),
      'round_item_count', (SELECT COALESCE(SUM(bi.qty), 0) FROM public.buying_group_items bi WHERE bi.group_id = g.id AND bi.round_number = g.round_number),
      'round_total_kobo', (SELECT COALESCE(SUM(bi.qty * bi.unit_price_snapshot_kobo), 0) FROM public.buying_group_items bi WHERE bi.group_id = g.id AND bi.round_number = g.round_number),
      'updated_at', g.updated_at
    ) AS row_obj
    FROM public.buying_group_members m
    JOIN public.buying_groups g ON g.id = m.group_id
    WHERE m.user_id = v_uid
    ORDER BY g.updated_at DESC
  ) sub;

  RETURN v_rows;
END;
$$;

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
    -- Privacy: non-members only see basic group card + prompt to join with invite code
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
    'featured_product', v_featured,
    'members', v_members,
    'items', v_items,
    'messages', v_messages
  );
END;
$$;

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

  SELECT id, title, solo_price_kobo, group_price_kobo, is_published, moderation_status
  INTO v_prod FROM public.products WHERE id = p_product_id;
  IF v_prod IS NULL OR NOT v_prod.is_published OR v_prod.moderation_status <> 'active' THEN
    RAISE EXCEPTION 'Product is unavailable';
  END IF;

  SELECT id, label, price_delta_kobo, weight_grams, stock_qty, reserved_qty
  INTO v_var FROM public.product_variants WHERE id = p_variant_id AND product_id = p_product_id AND is_active = true;
  IF v_var IS NULL THEN RAISE EXCEPTION 'Selected pack variant not found'; END IF;
  IF GREATEST(0, v_var.stock_qty - v_var.reserved_qty) < GREATEST(1, COALESCE(p_qty, 1)) THEN
    RAISE EXCEPTION 'Insufficient stock for selected quantity';
  END IF;

  -- Members in a Buying Group unlock group_price_kobo when offered, otherwise solo_price_kobo
  v_unit_price := COALESCE(v_prod.group_price_kobo, v_prod.solo_price_kobo) + COALESCE(v_var.price_delta_kobo, 0);

  INSERT INTO public.buying_group_items (
    group_id, round_number, member_user_id, product_id, variant_id,
    qty, unit_price_snapshot_kobo, weight_grams_snapshot, note
  )
  VALUES (
    p_group_id, v_grp.round_number, v_uid, p_product_id, p_variant_id,
    GREATEST(1, LEAST(COALESCE(p_qty, 1), 100)), v_unit_price, COALESCE(v_var.weight_grams, 1000),
    LEFT(NULLIF(pg_catalog.btrim(COALESCE(p_note, '')), ''), 160)
  )
  RETURNING id INTO v_item_id;

  SELECT COALESCE(NULLIF(full_name, ''), 'A member') INTO v_sender_name FROM public.profiles WHERE id = v_uid;

  INSERT INTO public.buying_group_messages (group_id, sender_user_id, message_type, body)
  VALUES (
    p_group_id, v_uid, 'system',
    v_sender_name || ' added ' || GREATEST(1, COALESCE(p_qty, 1))::TEXT || 'x ' || v_prod.title || ' (' || v_var.label || ')'
  );

  UPDATE public.buying_groups SET updated_at = now() WHERE id = p_group_id;

  RETURN jsonb_build_object('ok', true, 'item_id', v_item_id, 'unit_price_kobo', v_unit_price);
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_buying_group_item(p_item_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_item RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_item FROM public.buying_group_items WHERE id = p_item_id;
  IF v_item IS NULL THEN RAISE EXCEPTION 'Item not found'; END IF;
  IF v_item.member_user_id <> v_uid THEN RAISE EXCEPTION 'You can only remove your own unpaid items'; END IF;
  IF v_item.payment_status <> 'unpaid' THEN RAISE EXCEPTION 'Cannot remove an item already submitted for payment'; END IF;

  DELETE FROM public.buying_group_items WHERE id = p_item_id;
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_my_group_delivery(
  p_group_id UUID,
  p_delivery_mode TEXT,
  p_delivery_state TEXT DEFAULT NULL,
  p_delivery_city TEXT DEFAULT NULL,
  p_delivery_address TEXT DEFAULT NULL,
  p_recipient_name TEXT DEFAULT NULL,
  p_recipient_phone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_delivery_mode NOT IN ('shared_drop', 'own_address') THEN
    RAISE EXCEPTION 'Invalid delivery mode';
  END IF;

  UPDATE public.buying_group_members
  SET delivery_mode = p_delivery_mode,
      delivery_state = NULLIF(pg_catalog.btrim(COALESCE(p_delivery_state, '')), ''),
      delivery_city = NULLIF(pg_catalog.btrim(COALESCE(p_delivery_city, '')), ''),
      delivery_address = NULLIF(pg_catalog.btrim(COALESCE(p_delivery_address, '')), ''),
      recipient_name = NULLIF(pg_catalog.btrim(COALESCE(p_recipient_name, '')), ''),
      recipient_phone = NULLIF(pg_catalog.btrim(COALESCE(p_recipient_phone, '')), '')
  WHERE group_id = p_group_id AND user_id = v_uid;

  RETURN jsonb_build_object('ok', true, 'delivery_mode', p_delivery_mode);
END;
$$;

CREATE OR REPLACE FUNCTION public.send_buying_group_message(
  p_group_id UUID,
  p_body TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_clean TEXT := LEFT(pg_catalog.btrim(COALESCE(p_body, '')), 500);
  v_msg_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.is_buying_group_member(p_group_id)) THEN
    RAISE EXCEPTION 'Forbidden: not a member of this buying group';
  END IF;
  IF pg_catalog.length(v_clean) < 1 THEN RAISE EXCEPTION 'Message cannot be empty'; END IF;

  INSERT INTO public.buying_group_messages (group_id, sender_user_id, message_type, body)
  VALUES (p_group_id, v_uid, 'text', v_clean)
  RETURNING id INTO v_msg_id;

  UPDATE public.buying_groups SET updated_at = now() WHERE id = p_group_id;

  RETURN jsonb_build_object('ok', true, 'id', v_msg_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.start_new_buying_group_round(p_group_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_grp RECORD;
  v_next INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_grp FROM public.buying_groups WHERE id = p_group_id FOR UPDATE;
  IF v_grp IS NULL OR v_grp.creator_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only the group host can start a new buying round';
  END IF;

  v_next := v_grp.round_number + 1;
  UPDATE public.buying_groups
  SET round_number = v_next, status = 'open', updated_at = now()
  WHERE id = p_group_id;

  INSERT INTO public.buying_group_messages (group_id, sender_user_id, message_type, body)
  VALUES (p_group_id, v_uid, 'system', 'Host started Round ' || v_next::TEXT || '! Add any foodstuff you need.');

  RETURN jsonb_build_object('ok', true, 'round_number', v_next);
END;
$$;

-- 4. LEAST-PRIVILEGE GRANTS
REVOKE ALL ON FUNCTION public.create_buying_group(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_buying_group(TEXT, TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.join_buying_group_by_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_buying_group_by_code(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_buying_groups() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_buying_groups() TO authenticated;

REVOKE ALL ON FUNCTION public.get_buying_group_detail(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_buying_group_detail(TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.add_buying_group_item(UUID, UUID, UUID, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_buying_group_item(UUID, UUID, UUID, INT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.remove_buying_group_item(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.remove_buying_group_item(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.update_my_group_delivery(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_group_delivery(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.send_buying_group_message(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_buying_group_message(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.start_new_buying_group_round(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_new_buying_group_round(UUID) TO authenticated;
