-- =============================================================================
-- Migration 0028: Live Owner Staff & Role Management (RBAC) + Audit Feed RPCs
-- =============================================================================
-- Replaces in-memory mock RBAC on /admin/security with real PostgreSQL RPCs:
--   1. admin_list_staff_rbac()      -> lists all staff, their roles, and recent audit_logs
--   2. owner_add_staff_by_email()   -> promotes an existing registered user to staff with role(s)
--   3. owner_toggle_staff_role()    -> toggles a role in staff_roles (prevents removing last owner)
--   4. owner_set_staff_active()     -> activates/deactivates staff (prevents self-deactivation)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_list_staff_rbac()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_staff JSONB;
  v_logs JSONB;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner', 'ops_manager', 'finance_controller'])) THEN
    RAISE EXCEPTION 'Forbidden: admin clearance required';
  END IF;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      jsonb_build_object(
        'user_id', s.user_id,
        'email', COALESCE(pr.email, au.email, ''),
        'full_name', COALESCE(NULLIF(pr.full_name, ''), pg_catalog.split_part(COALESCE(pr.email, au.email, 'Staff'), '@', 1)),
        'is_active', s.is_active,
        'mfa_enforced', s.mfa_enforced,
        'is_me', (s.user_id = v_uid),
        'created_at', s.created_at,
        'roles', COALESCE((
          SELECT pg_catalog.jsonb_agg(sr.role ORDER BY sr.role ASC)
          FROM public.staff_roles sr
          WHERE sr.user_id = s.user_id
        ), '[]'::jsonb)
      )
      ORDER BY s.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_staff
  FROM public.staff s
  LEFT JOIN public.profiles pr ON pr.id = s.user_id
  LEFT JOIN auth.users au ON au.id = s.user_id;

  SELECT COALESCE(
    pg_catalog.jsonb_agg(row_obj),
    '[]'::jsonb
  )
  INTO v_logs
  FROM (
    SELECT jsonb_build_object(
      'id', al.id,
      'actor_name', COALESCE(NULLIF(pr.full_name, ''), pr.email, 'System'),
      'action', al.action,
      'entity_type', al.entity_type,
      'entity_id', al.entity_id,
      'reason', al.reason,
      'created_at', al.created_at
    ) AS row_obj
    FROM public.audit_logs al
    LEFT JOIN public.profiles pr ON pr.id = al.actor_user_id
    ORDER BY al.created_at DESC
    LIMIT 60
  ) sub;

  RETURN jsonb_build_object(
    'is_owner', (SELECT private.has_any_staff_role(ARRAY['owner'])),
    'staff', v_staff,
    'audit_logs', v_logs
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_add_staff_by_email(
  p_email TEXT,
  p_role TEXT DEFAULT 'support_agent'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_email TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
  v_role TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_role, 'support_agent')));
  v_target_uid UUID;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Forbidden: only the Owner can add staff accounts';
  END IF;
  IF v_role NOT IN ('owner', 'ops_manager', 'finance_controller', 'vendor_manager', 'ads_manager', 'support_agent') THEN
    RAISE EXCEPTION 'Invalid staff role: %', v_role;
  END IF;

  SELECT id INTO v_target_uid
  FROM auth.users
  WHERE pg_catalog.lower(email) = v_email
  LIMIT 1;

  IF v_target_uid IS NULL THEN
    RAISE EXCEPTION 'No registered BesideMall account found for %. Ask them to sign in once with Email OTP first.', v_email;
  END IF;

  INSERT INTO public.profiles (id, email, full_name)
  VALUES (v_target_uid, v_email, pg_catalog.split_part(v_email, '@', 1))
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.staff (user_id, is_active, mfa_enforced)
  VALUES (v_target_uid, true, true)
  ON CONFLICT (user_id) DO UPDATE SET is_active = true;

  INSERT INTO public.staff_roles (user_id, role, assigned_by)
  VALUES (v_target_uid, v_role, v_uid)
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (v_uid, 'owner_add_staff_by_email', 'staff', v_target_uid::TEXT, 'Added ' || v_email || ' with role ' || v_role);

  RETURN jsonb_build_object('ok', true, 'user_id', v_target_uid, 'email', v_email, 'role', v_role);
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_toggle_staff_role(
  p_target_user_id UUID,
  p_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_role TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_role, '')));
  v_exists BOOLEAN;
  v_owner_count INT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Forbidden: only the Owner can modify staff roles';
  END IF;
  IF v_role NOT IN ('owner', 'ops_manager', 'finance_controller', 'vendor_manager', 'ads_manager', 'support_agent') THEN
    RAISE EXCEPTION 'Invalid staff role: %', v_role;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.staff_roles WHERE user_id = p_target_user_id AND role = v_role
  ) INTO v_exists;

  IF v_exists THEN
    IF v_role = 'owner' THEN
      SELECT COUNT(*)::INT INTO v_owner_count
      FROM public.staff_roles sr
      JOIN public.staff s ON s.user_id = sr.user_id
      WHERE sr.role = 'owner' AND s.is_active = true;
      IF v_owner_count <= 1 THEN
        RAISE EXCEPTION 'Cannot remove the last active Owner role';
      END IF;
    END IF;

    DELETE FROM public.staff_roles
    WHERE user_id = p_target_user_id AND role = v_role;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
    VALUES (v_uid, 'owner_revoke_staff_role', 'staff_roles', p_target_user_id::TEXT, 'Revoked role ' || v_role);

    RETURN jsonb_build_object('ok', true, 'action', 'revoked', 'role', v_role);
  ELSE
    INSERT INTO public.staff (user_id, is_active, mfa_enforced)
    VALUES (p_target_user_id, true, true)
    ON CONFLICT (user_id) DO NOTHING;

    INSERT INTO public.staff_roles (user_id, role, assigned_by)
    VALUES (p_target_user_id, v_role, v_uid)
    ON CONFLICT (user_id, role) DO NOTHING;

    INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
    VALUES (v_uid, 'owner_grant_staff_role', 'staff_roles', p_target_user_id::TEXT, 'Granted role ' || v_role);

    RETURN jsonb_build_object('ok', true, 'action', 'granted', 'role', v_role);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.owner_set_staff_active(
  p_target_user_id UUID,
  p_is_active BOOLEAN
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
  IF NOT (SELECT private.has_any_staff_role(ARRAY['owner'])) THEN
    RAISE EXCEPTION 'Forbidden: only the Owner can change staff status';
  END IF;
  IF p_target_user_id = v_uid AND p_is_active = false THEN
    RAISE EXCEPTION 'You cannot deactivate your own Owner account';
  END IF;

  UPDATE public.staff
  SET is_active = p_is_active
  WHERE user_id = p_target_user_id;

  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, reason)
  VALUES (
    v_uid,
    CASE WHEN p_is_active THEN 'owner_reactivate_staff' ELSE 'owner_deactivate_staff' END,
    'staff',
    p_target_user_id::TEXT,
    'Set is_active=' || p_is_active::TEXT
  );

  RETURN jsonb_build_object('ok', true, 'user_id', p_target_user_id, 'is_active', p_is_active);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_staff_rbac() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_staff_rbac() TO authenticated;

REVOKE ALL ON FUNCTION public.owner_add_staff_by_email(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_add_staff_by_email(TEXT, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.owner_toggle_staff_role(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_toggle_staff_role(UUID, TEXT) TO authenticated;

REVOKE ALL ON FUNCTION public.owner_set_staff_active(UUID, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_staff_active(UUID, BOOLEAN) TO authenticated;
