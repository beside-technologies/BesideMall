-- =============================================================================
-- Migration 0029: Live Paginated CRM (10k+ Clients), Full-Media Support Desk
--                 (Images, Videos, PDFs), and Persisted Notifications
-- =============================================================================

ALTER TABLE public.support_messages
  ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_profiles_created_desc ON public.profiles (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_account_kyc ON public.profiles (account_type, kyc_status);

-- Enable Realtime on support_threads, support_messages, and notifications
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.support_threads;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.support_messages;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- 1. SERVER-SIDE PAGINATED CRM CLIENT DIRECTORY (Scales to 10,000+ Clients)
CREATE OR REPLACE FUNCTION public.admin_search_crm_clients(
  p_query TEXT DEFAULT NULL,
  p_account_type TEXT DEFAULT 'all',
  p_kyc_status TEXT DEFAULT 'all',
  p_page INT DEFAULT 1,
  p_page_size INT DEFAULT 25
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_q TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_query, '')), '');
  v_type TEXT := COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_account_type, 'all'))), ''), 'all');
  v_kyc TEXT := COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_kyc_status, 'all'))), ''), 'all');
  v_page INT := GREATEST(1, COALESCE(p_page, 1));
  v_size INT := GREATEST(5, LEAST(COALESCE(p_page_size, 25), 100));
  v_offset INT := (v_page - 1) * v_size;
  v_total BIGINT;
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller', 'vendor_manager', 'support_agent'])) THEN
    RAISE EXCEPTION 'Forbidden: staff clearance required';
  END IF;

  SELECT COUNT(*)
  INTO v_total
  FROM public.profiles p
  WHERE (v_type = 'all' OR p.account_type = v_type)
    AND (v_kyc = 'all' OR p.kyc_status = v_kyc)
    AND (
      v_q IS NULL
      OR COALESCE(p.full_name, '') ILIKE '%' || v_q || '%'
      OR COALESCE(p.email, '') ILIKE '%' || v_q || '%'
      OR COALESCE(p.phone, '') ILIKE '%' || v_q || '%'
      OR COALESCE(p.business_name, '') ILIKE '%' || v_q || '%'
      OR COALESCE(p.default_state, '') ILIKE '%' || v_q || '%'
    );

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'full_name', COALESCE(NULLIF(p.full_name, ''), pg_catalog.split_part(COALESCE(p.email, 'User'), '@', 1)),
      'email', COALESCE(p.email, ''),
      'phone', COALESCE(p.phone, ''),
      'account_type', COALESCE(p.account_type, 'individual'),
      'business_name', p.business_name,
      'default_state', COALESCE(p.default_state, 'Lagos'),
      'default_city', COALESCE(p.default_city, ''),
      'kyc_status', COALESCE(p.kyc_status, 'unverified'),
      'cac_or_nin', p.cac_or_nin,
      'cac_document_url', p.cac_document_url,
      'passport_photo_url', p.passport_photo_url,
      'total_orders', (SELECT COUNT(*)::INT FROM public.orders o WHERE o.buyer_user_id = p.id),
      'lifetime_spend_kobo', COALESCE((SELECT SUM(o.total_kobo)::BIGINT FROM public.orders o WHERE o.buyer_user_id = p.id AND o.status NOT IN ('cancelled', 'refunded')), 0),
      'created_at', p.created_at
    ) AS row_obj
    FROM public.profiles p
    WHERE (v_type = 'all' OR p.account_type = v_type)
      AND (v_kyc = 'all' OR p.kyc_status = v_kyc)
      AND (
        v_q IS NULL
        OR COALESCE(p.full_name, '') ILIKE '%' || v_q || '%'
        OR COALESCE(p.email, '') ILIKE '%' || v_q || '%'
        OR COALESCE(p.phone, '') ILIKE '%' || v_q || '%'
        OR COALESCE(p.business_name, '') ILIKE '%' || v_q || '%'
        OR COALESCE(p.default_state, '') ILIKE '%' || v_q || '%'
      )
    ORDER BY p.created_at DESC
    LIMIT v_size OFFSET v_offset
  ) sub;

  RETURN jsonb_build_object(
    'total_count', v_total,
    'page', v_page,
    'page_size', v_size,
    'rows', v_rows
  );
END;
$$;

-- 2. FAST SERVER-SIDE RECIPIENT AUTOCOMPLETE FOR NOTIFICATIONS (10,000+ Clients)
CREATE OR REPLACE FUNCTION public.admin_search_notification_recipients(
  p_query TEXT DEFAULT NULL,
  p_limit INT DEFAULT 15
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_q TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_query, '')), '');
  v_lim INT := GREATEST(1, LEAST(COALESCE(p_limit, 15), 30));
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.is_staff()) THEN RAISE EXCEPTION 'Forbidden: staff clearance required'; END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'user_id', p.id,
      'full_name', COALESCE(NULLIF(p.full_name, ''), pg_catalog.split_part(COALESCE(p.email, 'User'), '@', 1)),
      'email', COALESCE(p.email, ''),
      'account_type', COALESCE(p.account_type, 'individual'),
      'business_name', p.business_name
    ) AS row_obj
    FROM public.profiles p
    WHERE v_q IS NULL
       OR COALESCE(p.full_name, '') ILIKE '%' || v_q || '%'
       OR COALESCE(p.email, '') ILIKE '%' || v_q || '%'
       OR COALESCE(p.business_name, '') ILIKE '%' || v_q || '%'
       OR COALESCE(p.phone, '') ILIKE '%' || v_q || '%'
    ORDER BY p.created_at DESC
    LIMIT v_lim
  ) sub;

  RETURN v_rows;
END;
$$;

-- 3. PERSISTED NOTIFICATIONS (ADMIN DISPATCH + USER INBOX)
CREATE OR REPLACE FUNCTION public.admin_dispatch_notification(
  p_audience_role TEXT,
  p_recipient_user_id UUID DEFAULT NULL,
  p_channel TEXT DEFAULT 'in_app',
  p_title TEXT DEFAULT '',
  p_body TEXT DEFAULT '',
  p_priority TEXT DEFAULT 'normal',
  p_action_url TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_aud TEXT := CASE WHEN p_audience_role IN ('all', 'client', 'vendor', 'rider', 'direct') THEN p_audience_role ELSE 'all' END;
  v_ch TEXT := CASE WHEN p_channel IN ('in_app', 'email', 'both') THEN p_channel ELSE 'in_app' END;
  v_pri TEXT := CASE WHEN p_priority IN ('low', 'normal', 'high', 'urgent') THEN p_priority ELSE 'normal' END;
  v_title TEXT := LEFT(pg_catalog.btrim(COALESCE(p_title, '')), 140);
  v_body TEXT := LEFT(pg_catalog.btrim(COALESCE(p_body, '')), 1200);
  v_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.is_staff()) THEN RAISE EXCEPTION 'Forbidden: staff clearance required'; END IF;
  IF pg_catalog.length(v_title) < 2 OR pg_catalog.length(v_body) < 2 THEN
    RAISE EXCEPTION 'Enter both notification title and message';
  END IF;
  IF v_aud = 'direct' AND p_recipient_user_id IS NULL THEN
    RAISE EXCEPTION 'Select a specific recipient for a direct notification';
  END IF;

  INSERT INTO public.notifications (
    recipient_user_id, audience_role, channel, title, body, action_url, priority, sent_by
  )
  VALUES (
    CASE WHEN v_aud = 'direct' THEN p_recipient_user_id ELSE NULL END,
    v_aud, v_ch, v_title, v_body, NULLIF(pg_catalog.btrim(COALESCE(p_action_url, '')), ''), v_pri, v_uid
  )
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'admin_dispatch_notification', 'notifications', v_id::TEXT, v_aud || ': ' || v_title);

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_notifications(p_limit INT DEFAULT 40)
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
  IF NOT (SELECT private.is_staff()) THEN RAISE EXCEPTION 'Forbidden: staff clearance required'; END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', n.id,
      'audience_role', n.audience_role,
      'recipient_user_id', n.recipient_user_id,
      'recipient_label', CASE
        WHEN n.audience_role = 'direct' THEN COALESCE(NULLIF(pr.full_name, ''), pr.email, 'Direct User')
        WHEN n.audience_role = 'all' THEN 'All Clients, Vendors & Riders'
        WHEN n.audience_role = 'client' THEN 'All Clients'
        WHEN n.audience_role = 'vendor' THEN 'All Approved Vendors'
        ELSE 'All Dispatch Riders'
      END,
      'channel', n.channel,
      'title', n.title,
      'body', n.body,
      'priority', n.priority,
      'created_at', n.created_at
    ) AS row_obj
    FROM public.notifications n
    LEFT JOIN public.profiles pr ON pr.id = n.recipient_user_id
    ORDER BY n.created_at DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 40), 100))
  ) sub;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_notifications(p_limit INT DEFAULT 25)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_is_vendor BOOLEAN;
  v_is_rider BOOLEAN;
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT EXISTS (SELECT 1 FROM public.vendors WHERE owner_user_id = v_uid) INTO v_is_vendor;
  SELECT EXISTS (SELECT 1 FROM public.delivery_agents WHERE user_id = v_uid) INTO v_is_rider;

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', n.id,
      'audience_role', n.audience_role,
      'title', n.title,
      'body', n.body,
      'priority', n.priority,
      'action_url', n.action_url,
      'is_read', n.is_read,
      'created_at', n.created_at
    ) AS row_obj
    FROM public.notifications n
    WHERE n.recipient_user_id = v_uid
       OR n.audience_role = 'all'
       OR (n.audience_role = 'client' AND NOT v_is_vendor)
       OR (n.audience_role = 'vendor' AND v_is_vendor)
       OR (n.audience_role = 'rider' AND v_is_rider)
    ORDER BY n.created_at DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 25), 50))
  ) sub;

  RETURN v_rows;
END;
$$;

-- 4. TWO-WAY SUPPORT DESK WITH FULL MEDIA & DOCUMENT ATTACHMENTS (Images, Videos, PDFs)
CREATE OR REPLACE FUNCTION public.create_support_thread(
  p_subject TEXT,
  p_category TEXT DEFAULT 'general',
  p_body TEXT DEFAULT '',
  p_attachments JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_subject TEXT := LEFT(pg_catalog.btrim(COALESCE(p_subject, '')), 140);
  v_body TEXT := LEFT(pg_catalog.btrim(COALESCE(p_body, '')), 2000);
  v_cat TEXT := CASE WHEN p_category IN ('general', 'order', 'payment', 'logistics', 'catalog') THEN p_category ELSE 'general' END;
  v_att JSONB := CASE WHEN jsonb_typeof(COALESCE(p_attachments, '[]'::jsonb)) = 'array' THEN COALESCE(p_attachments, '[]'::jsonb) ELSE '[]'::jsonb END;
  v_name TEXT;
  v_role TEXT := 'client';
  v_thread_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF pg_catalog.length(v_subject) < 2 THEN RAISE EXCEPTION 'Enter a support subject'; END IF;
  IF pg_catalog.length(v_body) < 1 AND jsonb_array_length(v_att) = 0 THEN
    RAISE EXCEPTION 'Enter a message or attach a file';
  END IF;

  SELECT COALESCE(NULLIF(full_name, ''), pg_catalog.split_part(COALESCE(email, 'Member'), '@', 1))
  INTO v_name FROM public.profiles WHERE id = v_uid;

  IF EXISTS (SELECT 1 FROM public.vendors WHERE owner_user_id = v_uid) THEN
    v_role := 'vendor';
  ELSIF EXISTS (SELECT 1 FROM public.delivery_agents WHERE user_id = v_uid) THEN
    v_role := 'rider';
  END IF;

  INSERT INTO public.support_threads (
    participant_user_id, participant_role, participant_name, subject, category, status, last_message_at
  )
  VALUES (
    v_uid, v_role, COALESCE(v_name, 'Customer'), v_subject, v_cat, 'open', now()
  )
  RETURNING id INTO v_thread_id;

  INSERT INTO public.support_messages (
    thread_id, sender_user_id, sender_role, sender_name, body, attachments
  )
  VALUES (
    v_thread_id, v_uid, v_role, COALESCE(v_name, 'Customer'),
    CASE WHEN pg_catalog.length(v_body) > 0 THEN v_body ELSE 'Sent attachment(s)' END,
    v_att
  );

  RETURN jsonb_build_object('ok', true, 'thread_id', v_thread_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_support_threads(
  p_status TEXT DEFAULT 'all',
  p_query TEXT DEFAULT NULL,
  p_limit INT DEFAULT 40
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_is_staff BOOLEAN;
  v_st TEXT := COALESCE(NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_status, 'all'))), ''), 'all');
  v_q TEXT := NULLIF(pg_catalog.btrim(COALESCE(p_query, '')), '');
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  v_is_staff := (SELECT private.is_staff());

  SELECT COALESCE(pg_catalog.jsonb_agg(row_obj), '[]'::jsonb)
  INTO v_rows
  FROM (
    SELECT jsonb_build_object(
      'id', t.id,
      'participant_user_id', t.participant_user_id,
      'participant_role', t.participant_role,
      'participant_name', t.participant_name,
      'participant_email', COALESCE(pr.email, ''),
      'subject', t.subject,
      'category', t.category,
      'status', t.status,
      'last_message_at', t.last_message_at,
      'created_at', t.created_at,
      'message_count', (SELECT COUNT(*)::INT FROM public.support_messages m WHERE m.thread_id = t.id),
      'last_preview', (SELECT LEFT(m.body, 90) FROM public.support_messages m WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1)
    ) AS row_obj
    FROM public.support_threads t
    LEFT JOIN public.profiles pr ON pr.id = t.participant_user_id
    WHERE (v_is_staff OR t.participant_user_id = v_uid)
      AND (v_st = 'all' OR t.status = v_st)
      AND (
        v_q IS NULL
        OR t.subject ILIKE '%' || v_q || '%'
        OR t.participant_name ILIKE '%' || v_q || '%'
        OR COALESCE(pr.email, '') ILIKE '%' || v_q || '%'
      )
    ORDER BY t.last_message_at DESC
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 40), 100))
  ) sub;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_support_thread_messages(p_thread_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_is_staff BOOLEAN;
  v_owner UUID;
  v_rows JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  v_is_staff := (SELECT private.is_staff());

  SELECT participant_user_id INTO v_owner FROM public.support_threads WHERE id = p_thread_id;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'Support thread not found'; END IF;
  IF NOT v_is_staff AND v_owner <> v_uid THEN RAISE EXCEPTION 'Forbidden'; END IF;

  SELECT COALESCE(pg_catalog.jsonb_agg(
    jsonb_build_object(
      'id', m.id,
      'sender_user_id', m.sender_user_id,
      'sender_role', m.sender_role,
      'sender_name', m.sender_name,
      'is_mine', (m.sender_user_id = v_uid),
      'body', m.body,
      'attachments', COALESCE(m.attachments, '[]'::jsonb),
      'created_at', m.created_at
    ) ORDER BY m.created_at ASC
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.support_messages m
  WHERE m.thread_id = p_thread_id;

  RETURN v_rows;
END;
$$;

CREATE OR REPLACE FUNCTION public.send_support_message(
  p_thread_id UUID,
  p_body TEXT DEFAULT '',
  p_attachments JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_is_staff BOOLEAN;
  v_thread RECORD;
  v_body TEXT := LEFT(pg_catalog.btrim(COALESCE(p_body, '')), 2000);
  v_att JSONB := CASE WHEN jsonb_typeof(COALESCE(p_attachments, '[]'::jsonb)) = 'array' THEN COALESCE(p_attachments, '[]'::jsonb) ELSE '[]'::jsonb END;
  v_sender_name TEXT;
  v_sender_role TEXT;
  v_msg_id UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  v_is_staff := (SELECT private.is_staff());

  SELECT * INTO v_thread FROM public.support_threads WHERE id = p_thread_id FOR UPDATE;
  IF v_thread IS NULL THEN RAISE EXCEPTION 'Support thread not found'; END IF;
  IF NOT v_is_staff AND v_thread.participant_user_id <> v_uid THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF pg_catalog.length(v_body) < 1 AND jsonb_array_length(v_att) = 0 THEN
    RAISE EXCEPTION 'Enter a message or attach a file';
  END IF;

  SELECT COALESCE(NULLIF(full_name, ''), pg_catalog.split_part(COALESCE(email, 'User'), '@', 1))
  INTO v_sender_name FROM public.profiles WHERE id = v_uid;

  v_sender_role := CASE WHEN v_is_staff THEN 'admin' ELSE v_thread.participant_role END;

  INSERT INTO public.support_messages (
    thread_id, sender_user_id, sender_role, sender_name, body, attachments
  )
  VALUES (
    p_thread_id, v_uid, v_sender_role,
    CASE WHEN v_is_staff THEN COALESCE(v_sender_name, 'BesideMall Support') ELSE COALESCE(v_sender_name, v_thread.participant_name) END,
    CASE WHEN pg_catalog.length(v_body) > 0 THEN v_body ELSE 'Sent attachment(s)' END,
    v_att
  )
  RETURNING id INTO v_msg_id;

  UPDATE public.support_threads
  SET last_message_at = now(),
      status = CASE WHEN v_is_staff THEN 'pending_reply' ELSE 'open' END
  WHERE id = p_thread_id;

  RETURN jsonb_build_object('ok', true, 'id', v_msg_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_support_thread_status(
  p_thread_id UUID,
  p_status TEXT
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
  IF NOT (SELECT private.is_staff()) THEN RAISE EXCEPTION 'Forbidden: staff clearance required'; END IF;
  IF p_status NOT IN ('open', 'pending_reply', 'resolved') THEN
    RAISE EXCEPTION 'Invalid status';
  END IF;

  UPDATE public.support_threads SET status = p_status WHERE id = p_thread_id;
  RETURN jsonb_build_object('ok', true, 'status', p_status);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_search_crm_clients(TEXT, TEXT, TEXT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_crm_clients(TEXT, TEXT, TEXT, INT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_search_notification_recipients(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_search_notification_recipients(TEXT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_dispatch_notification(TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_dispatch_notification(TEXT, UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_list_notifications(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_notifications(INT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_my_notifications(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_notifications(INT) TO authenticated;

REVOKE ALL ON FUNCTION public.create_support_thread(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_support_thread(TEXT, TEXT, TEXT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.get_support_threads(TEXT, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_support_threads(TEXT, TEXT, INT) TO authenticated;

REVOKE ALL ON FUNCTION public.get_support_thread_messages(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_support_thread_messages(UUID) TO authenticated;

REVOKE ALL ON FUNCTION public.send_support_message(UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_support_message(UUID, TEXT, JSONB) TO authenticated;

REVOKE ALL ON FUNCTION public.admin_update_support_thread_status(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_support_thread_status(UUID, TEXT) TO authenticated;
