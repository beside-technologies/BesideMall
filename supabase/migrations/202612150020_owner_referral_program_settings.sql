-- =============================================================================
-- BesideMall Migration 0020: Owner-Controlled Referral Program Toggle & Reward
-- Moves referral bonus out of static defaults into platform_settings (OFF by
-- default until Owner enables it in Admin -> Settings).
-- Idempotent migration (runs cleanly on top of migrations 0001-0019).
-- =============================================================================

ALTER TABLE public.platform_settings
  ADD COLUMN IF NOT EXISTS referral_program_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS referral_reward_kobo BIGINT NOT NULL DEFAULT 100000;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_platform_referral_reward_nonneg'
      AND conrelid = 'public.platform_settings'::regclass
  ) THEN
    ALTER TABLE public.platform_settings
      ADD CONSTRAINT chk_platform_referral_reward_nonneg
      CHECK (referral_reward_kobo >= 0);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.get_or_create_my_referral_code()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_enabled BOOLEAN := false;
  v_reward BIGINT := 0;
  v_row RECORD;
  v_code TEXT;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT referral_program_enabled, referral_reward_kobo
  INTO v_enabled, v_reward
  FROM public.platform_settings
  WHERE id = 1;

  v_enabled := COALESCE(v_enabled, false);
  v_reward := COALESCE(v_reward, 0);

  IF NOT v_enabled THEN
    RETURN jsonb_build_object(
      'enabled', false,
      'code', NULL,
      'reward_kobo', v_reward,
      'total_referrals', 0
    );
  END IF;

  SELECT * INTO v_row FROM public.referral_codes WHERE user_id = v_uid;
  IF v_row IS NULL THEN
    v_code := 'BM-REF-' || pg_catalog.upper(SUBSTRING(pg_catalog.replace(pg_catalog.gen_random_uuid()::TEXT, '-', '') FROM 1 FOR 6));
    INSERT INTO public.referral_codes (user_id, code, reward_kobo)
    VALUES (v_uid, v_code, v_reward)
    ON CONFLICT (user_id) DO NOTHING;
    SELECT * INTO v_row FROM public.referral_codes WHERE user_id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'enabled', true,
    'code', v_row.code,
    'reward_kobo', v_reward,
    'total_referrals', v_row.total_referrals
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.apply_referral_code(p_code TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID;
  v_enabled BOOLEAN := false;
  v_reward BIGINT := 0;
  v_norm TEXT := pg_catalog.upper(pg_catalog.btrim(COALESCE(p_code, '')));
  v_ref RECORD;
BEGIN
  v_uid := (SELECT auth.uid());
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT referral_program_enabled, referral_reward_kobo
  INTO v_enabled, v_reward
  FROM public.platform_settings
  WHERE id = 1;

  IF NOT COALESCE(v_enabled, false) THEN
    RAISE EXCEPTION 'Referral program is currently disabled';
  END IF;

  SELECT * INTO v_ref FROM public.referral_codes WHERE code = v_norm FOR UPDATE;
  IF v_ref IS NULL THEN RAISE EXCEPTION 'Referral code not found'; END IF;
  IF v_ref.user_id = v_uid THEN RAISE EXCEPTION 'You cannot use your own referral code'; END IF;

  IF EXISTS (SELECT 1 FROM public.referral_attributions WHERE referred_user_id = v_uid) THEN
    RAISE EXCEPTION 'A referral code has already been applied to your account';
  END IF;

  INSERT INTO public.referral_attributions (referrer_user_id, referred_user_id, code_used, reward_kobo, status)
  VALUES (v_ref.user_id, v_uid, v_ref.code, COALESCE(v_reward, 0), 'pending');

  UPDATE public.referral_codes
  SET total_referrals = total_referrals + 1,
      reward_kobo = COALESCE(v_reward, 0)
  WHERE user_id = v_ref.user_id;

  RETURN jsonb_build_object('ok', true, 'code_used', v_ref.code, 'reward_kobo', COALESCE(v_reward, 0));
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_my_referral_code() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_my_referral_code() TO authenticated;

REVOKE ALL ON FUNCTION public.apply_referral_code(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_referral_code(TEXT) TO authenticated;
