-- ================================================================
-- TutorSpace: Transactional PostgreSQL RPC functions
-- Run after:
--   00_SUPABASE_SCHEMA.sql
--   01_CENTER_SECURITY_RLS.sql
--   02_SAAS_MULTITENANT.sql
--   migrations/07_parent_role.sql
--   migrations/08_security_account_and_parent_scope.sql
--   migrations/09_referrals_and_payments_unique.sql
-- Idempotent — safe to re-run in Supabase SQL Editor.
-- ================================================================

-- ----------------------------------------------------------------
-- 1. Atomic P2P payment approval + subscription extension
-- Prevents double approval / double extension via FOR UPDATE lock.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_p2p_payment(
  p_tx_id UUID,
  p_reviewed_by BIGINT,
  p_billing_cycle_days INT DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tx public.billing_transactions%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_plan public.subscription_plans%ROWTYPE;
  v_trial_plan_id UUID;
  v_target_plan_id UUID;
  v_cycle_days INT := GREATEST(COALESCE(p_billing_cycle_days, 30), 1);
  v_now TIMESTAMPTZ := NOW();
  v_new_expires TIMESTAMPTZ;
  v_recipient_id UUID;
  v_recipient_tg BIGINT;
  v_recipient_lang TEXT;
  v_sub_found BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_tx
  FROM public.billing_transactions
  WHERE id = p_tx_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  IF v_tx.status NOT IN ('pending', 'preparing', 'pending_review') THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'already_processed', 'status', v_tx.status);
  END IF;

  UPDATE public.billing_transactions
  SET status = 'paid',
      reviewed_by = p_reviewed_by,
      completed_at = v_now
  WHERE id = v_tx.id;

  v_target_plan_id := v_tx.plan_id;
  IF v_target_plan_id IS NULL
     AND v_tx.merchant_prepare_id IS NOT NULL
     AND v_tx.merchant_prepare_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    v_target_plan_id := v_tx.merchant_prepare_id::uuid;
  END IF;

  IF v_target_plan_id IS NULL THEN
    SELECT id INTO v_target_plan_id
    FROM public.subscription_plans
    WHERE price_uzs = v_tx.amount
    ORDER BY sort_order ASC
    LIMIT 1;
  END IF;

  IF v_tx.subscription_id IS NOT NULL THEN
    SELECT * INTO v_sub
    FROM public.subscriptions
    WHERE id = v_tx.subscription_id
    FOR UPDATE;
    v_sub_found := FOUND;
  END IF;

  IF NOT v_sub_found AND v_tx.center_id IS NOT NULL THEN
    SELECT * INTO v_sub
    FROM public.subscriptions
    WHERE center_id = v_tx.center_id
    FOR UPDATE;
    v_sub_found := FOUND;
  END IF;

  IF v_sub_found THEN
    v_new_expires := GREATEST(COALESCE(v_sub.expires_at, v_now), v_now) + make_interval(days => v_cycle_days);
    UPDATE public.subscriptions
    SET status = 'active',
        expires_at = v_new_expires,
        plan_id = COALESCE(v_target_plan_id, plan_id),
        updated_at = v_now
    WHERE id = v_sub.id
    RETURNING * INTO v_sub;
  ELSIF v_tx.center_id IS NOT NULL THEN
    IF v_target_plan_id IS NULL THEN
      SELECT id INTO v_trial_plan_id FROM public.subscription_plans WHERE slug = 'trial' LIMIT 1;
      v_target_plan_id := v_trial_plan_id;
    END IF;
    IF v_target_plan_id IS NULL THEN
      RAISE EXCEPTION 'Target subscription plan not found for transaction %', v_tx.id;
    END IF;
    v_new_expires := v_now + make_interval(days => v_cycle_days);
    INSERT INTO public.subscriptions (center_id, teacher_id, plan_id, status, starts_at, expires_at, auto_renew, updated_at)
    VALUES (v_tx.center_id, COALESCE(v_tx.requested_by, v_tx.teacher_id), v_target_plan_id, 'active', v_now, v_new_expires, FALSE, v_now)
    RETURNING * INTO v_sub;
  ELSE
    v_new_expires := v_now + make_interval(days => v_cycle_days);
  END IF;

  IF v_target_plan_id IS NOT NULL THEN
    SELECT * INTO v_plan FROM public.subscription_plans WHERE id = v_target_plan_id;
  END IF;

  v_recipient_id := COALESCE(v_tx.requested_by, v_tx.teacher_id);
  IF v_recipient_id IS NOT NULL THEN
    SELECT telegram_id, language INTO v_recipient_tg, v_recipient_lang
    FROM public.users
    WHERE id = v_recipient_id;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'tx_id', v_tx.id,
    'center_id', v_tx.center_id,
    'subscription_id', v_sub.id,
    'plan_id', v_target_plan_id,
    'plan_name_uz', v_plan.name_uz,
    'plan_name_ru', v_plan.name_ru,
    'plan_slug', v_plan.slug,
    'new_expires_at', v_new_expires,
    'recipient_telegram_id', v_recipient_tg,
    'recipient_language', COALESCE(v_recipient_lang, 'uz')
  );
END;
$$;

-- ----------------------------------------------------------------
-- 2. Atomic center creation + user assignment + trial subscription
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_center_with_trial(
  p_owner_id UUID,
  p_center_name TEXT,
  p_default_trial_days INT DEFAULT 14
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user public.users%ROWTYPE;
  v_center public.centers%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_trial_plan public.subscription_plans%ROWTYPE;
  v_trial_days INT;
  v_now TIMESTAMPTZ := NOW();
  v_created BOOLEAN := FALSE;
BEGIN
  SELECT * INTO v_user
  FROM public.users
  WHERE id = p_owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Owner user % not found', p_owner_id USING ERRCODE = 'P0002';
  END IF;

  IF v_user.center_id IS NOT NULL THEN
    SELECT * INTO v_center FROM public.centers WHERE id = v_user.center_id;
  END IF;

  IF v_center.id IS NULL THEN
    INSERT INTO public.centers (name, owner_id, created_at, updated_at)
    VALUES (
      COALESCE(NULLIF(BTRIM(p_center_name), ''), 'TutorSpace Center'),
      p_owner_id,
      v_now,
      v_now
    )
    RETURNING * INTO v_center;

    UPDATE public.users
    SET center_id = v_center.id,
        updated_at = v_now
    WHERE id = p_owner_id;

    v_created := TRUE;
  END IF;

  SELECT * INTO v_sub
  FROM public.subscriptions
  WHERE center_id = v_center.id
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT * INTO v_trial_plan
    FROM public.subscription_plans
    WHERE slug = 'trial'
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Trial subscription plan is missing. Run sql/02_SAAS_MULTITENANT.sql in Supabase.';
    END IF;

    v_trial_days := CASE
      WHEN COALESCE(v_trial_plan.trial_days, 0) > 0 THEN v_trial_plan.trial_days
      ELSE GREATEST(COALESCE(p_default_trial_days, 14), 1)
    END;

    INSERT INTO public.subscriptions (center_id, teacher_id, plan_id, status, starts_at, expires_at, auto_renew, created_at, updated_at)
    VALUES (
      v_center.id,
      COALESCE(v_center.owner_id, p_owner_id),
      v_trial_plan.id,
      'trial',
      v_now,
      v_now + make_interval(days => v_trial_days),
      FALSE,
      v_now,
      v_now
    )
    RETURNING * INTO v_sub;
  END IF;

  RETURN jsonb_build_object(
    'center', jsonb_build_object(
      'id', v_center.id,
      'name', v_center.name,
      'owner_id', v_center.owner_id,
      'created_at', v_center.created_at
    ),
    'subscription', jsonb_build_object(
      'id', v_sub.id,
      'center_id', v_sub.center_id,
      'plan_id', v_sub.plan_id,
      'status', v_sub.status,
      'starts_at', v_sub.starts_at,
      'expires_at', v_sub.expires_at,
      'auto_renew', v_sub.auto_renew
    ),
    'created', v_created
  );
END;
$$;

-- ----------------------------------------------------------------
-- 3. Atomic manual student creation + claim token + enrollments
--    + active homework submissions + initial monthly payments
-- Uses each group's actual teacher_id and period uniqueness conflict guard.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_manual_student_with_enrollments(
  p_actor_id UUID,
  p_center_id UUID,
  p_is_admin BOOLEAN,
  p_first_name TEXT,
  p_last_name TEXT,
  p_manual_contact TEXT,
  p_group_ids UUID[],
  p_monthly_rate BIGINT,
  p_period_month INT,
  p_period_year INT,
  p_claim_token TEXT,
  p_claim_expires_at TIMESTAMPTZ
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group_ids UUID[];
  v_matched_count INT;
  v_student public.users%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  SELECT ARRAY(
    SELECT DISTINCT gid
    FROM unnest(COALESCE(p_group_ids, ARRAY[]::UUID[])) AS gid
    WHERE gid IS NOT NULL
  ) INTO v_group_ids;

  IF COALESCE(array_length(v_group_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Kamida bitta guruh tanlang.' USING ERRCODE = '22023';
  END IF;

  SELECT COUNT(*) INTO v_matched_count
  FROM public.groups g
  WHERE g.id = ANY(v_group_ids)
    AND g.center_id = p_center_id
    AND (COALESCE(p_is_admin, FALSE) OR g.teacher_id = p_actor_id);

  IF v_matched_count <> array_length(v_group_ids, 1) THEN
    RAISE EXCEPTION 'Unauthorized: one or more groups do not belong to you' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.users (
    telegram_id,
    first_name,
    last_name,
    username,
    manual_contact,
    role,
    updated_at
  )
  VALUES (
    NULL,
    COALESCE(NULLIF(BTRIM(p_first_name), ''), 'Talaba'),
    NULLIF(BTRIM(p_last_name), ''),
    NULL,
    NULLIF(BTRIM(p_manual_contact), ''),
    'student',
    v_now
  )
  RETURNING * INTO v_student;

  INSERT INTO public.student_claim_tokens (
    token,
    student_id,
    center_id,
    created_by,
    expires_at
  )
  VALUES (
    p_claim_token,
    v_student.id,
    p_center_id,
    p_actor_id,
    p_claim_expires_at
  );

  INSERT INTO public.group_members (group_id, student_id)
  SELECT gid, v_student.id
  FROM unnest(v_group_ids) AS gid
  ON CONFLICT (group_id, student_id) DO NOTHING;

  INSERT INTO public.homework_submissions (homework_id, student_id, status)
  SELECT h.id, v_student.id, 'pending'
  FROM public.homework h
  WHERE h.group_id = ANY(v_group_ids)
    AND h.due_at > v_now
  ON CONFLICT (homework_id, student_id) DO NOTHING;

  IF COALESCE(p_monthly_rate, 0) > 0 THEN
    INSERT INTO public.payments (
      student_id,
      group_id,
      teacher_id,
      amount,
      period_month,
      period_year,
      status
    )
    SELECT
      v_student.id,
      g.id,
      g.teacher_id,
      p_monthly_rate,
      p_period_month,
      p_period_year,
      'unpaid'
    FROM public.groups g
    WHERE g.id = ANY(v_group_ids)
    ON CONFLICT (student_id, group_id, period_month, period_year) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'student', jsonb_build_object(
      'id', v_student.id,
      'telegram_id', v_student.telegram_id,
      'first_name', v_student.first_name,
      'last_name', v_student.last_name,
      'username', v_student.username,
      'photo_url', v_student.photo_url
    ),
    'group_ids', to_jsonb(v_group_ids),
    'claim_token', p_claim_token,
    'claim_expires_at', p_claim_expires_at
  );
END;
$$;

-- Restrict RPC execution strictly to backend service_role
REVOKE ALL ON FUNCTION public.approve_p2p_payment(UUID, BIGINT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_p2p_payment(UUID, BIGINT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.create_center_with_trial(UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_center_with_trial(UUID, TEXT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.create_manual_student_with_enrollments(UUID, UUID, BOOLEAN, TEXT, TEXT, TEXT, UUID[], BIGINT, INT, INT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_manual_student_with_enrollments(UUID, UUID, BOOLEAN, TEXT, TEXT, TEXT, UUID[], BIGINT, INT, INT, TEXT, TIMESTAMPTZ) TO service_role;
