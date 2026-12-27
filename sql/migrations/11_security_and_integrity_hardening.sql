-- ================================================================
-- TutorSpace — Migration 11: Security & Integrity Hardening
-- Run after steps 1–10 in sql/README.md.
-- Idempotent and backward-compatible with existing data.
--
-- IMPORTANT DEPLOYMENT NOTE (Phase 2B sync):
-- This migration replaces UNIQUE(teacher_id, period_month, period_year)
-- on salary_payouts with UNIQUE(center_id, teacher_id, period_month, period_year).
-- Update bot/services/adminService.js onConflict target in Phase 2B before
-- applying to production.
-- ================================================================

-- ----------------------------------------------------------------
-- 1. Harden SECURITY DEFINER helper functions with SET search_path = public
--    and restrict EXECUTE away from PUBLIC / anon.
-- ----------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid()
      AND role = 'admin'
      AND deactivated_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_center_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT center_id
  FROM public.users
  WHERE id = auth.uid()
    AND deactivated_at IS NULL
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_center_admin(target_center_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT target_center_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid()
      AND role = 'admin'
      AND center_id = target_center_id
      AND deactivated_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.current_user_is_parent()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.role::text = 'parent'
      AND u.deactivated_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.group_center_id(p_group_id UUID)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT center_id
  FROM public.groups
  WHERE id = p_group_id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.group_center_id(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.group_center_id(UUID) TO authenticated, service_role;

-- Backward-compatible 1-arg overload: requires parent role + non-null center_id
-- + student enrollment in that same center.
CREATE OR REPLACE FUNCTION public.is_parent_of(target_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_is_parent() AND EXISTS (
    SELECT 1
    FROM public.parent_relations pr
    JOIN public.group_members gm ON gm.student_id = pr.student_id
    JOIN public.groups g ON g.id = gm.group_id
    WHERE pr.parent_id = auth.uid()
      AND pr.student_id = target_student_id
      AND pr.center_id IS NOT NULL
      AND g.center_id = pr.center_id
  );
$$;

-- Strict tenant-aware 2-arg overload for center-scoped checks.
CREATE OR REPLACE FUNCTION public.is_parent_of(target_student_id UUID, target_center_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.current_user_is_parent()
    AND target_center_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = target_student_id
        AND pr.center_id = target_center_id
    );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.current_user_center_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_center_id() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_center_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_center_admin(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.current_user_is_parent() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_is_parent() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_parent_of(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_parent_of(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_parent_of(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_parent_of(UUID, UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------
-- 2. Remove permissive legacy policies (including step 7 resurrection)
--    and re-assert strict tenant policies on subscriptions & billing.
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "Teacher can read own subscription" ON public.subscriptions;
DROP POLICY IF EXISTS "Teacher can read own transactions" ON public.billing_transactions;
DROP POLICY IF EXISTS "Teacher can insert pending transactions" ON public.billing_transactions;

DROP POLICY IF EXISTS "center_members_read_subscription" ON public.subscriptions;
CREATE POLICY "center_members_read_subscription" ON public.subscriptions
  FOR SELECT TO authenticated
  USING (center_id IS NOT NULL AND center_id = public.current_user_center_id());

DROP POLICY IF EXISTS "center_admin_read_transactions" ON public.billing_transactions;
CREATE POLICY "center_admin_read_transactions" ON public.billing_transactions
  FOR SELECT TO authenticated
  USING (
    center_id IS NOT NULL
    AND center_id = public.current_user_center_id()
    AND (public.is_center_admin(center_id) OR requested_by = auth.uid())
  );

-- Also ensure payments_center_admin_all covers deleted-group payments (group_id IS NULL)
-- via teacher's center_id.
DROP POLICY IF EXISTS "payments_center_admin_all" ON public.payments;
CREATE POLICY "payments_center_admin_all" ON public.payments
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = payments.group_id
        AND g.center_id IS NOT NULL
        AND public.is_center_admin(g.center_id)
    )
    OR (
      payments.group_id IS NULL
      AND EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = payments.teacher_id
          AND u.center_id IS NOT NULL
          AND public.is_center_admin(u.center_id)
      )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.groups g
      WHERE g.id = payments.group_id
        AND g.center_id IS NOT NULL
        AND public.is_center_admin(g.center_id)
    )
    OR (
      payments.group_id IS NULL
      AND EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = payments.teacher_id
          AND u.center_id IS NOT NULL
          AND public.is_center_admin(u.center_id)
      )
    )
  );

-- ----------------------------------------------------------------
-- 3. Scope ALL 8 parent RLS policies (plus parent_relations_read_own)
--    strictly by non-null pr.center_id and current_user_is_parent().
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS parent_relations_read_own ON public.parent_relations;
CREATE POLICY parent_relations_read_own ON public.parent_relations
  FOR SELECT TO authenticated
  USING (
    parent_id = auth.uid()
    AND center_id IS NOT NULL
    AND public.current_user_is_parent()
  );

DROP POLICY IF EXISTS users_parent_read_children ON public.users;
CREATE POLICY users_parent_read_children ON public.users
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      JOIN public.group_members gm ON gm.student_id = pr.student_id
      JOIN public.groups g ON g.id = gm.group_id
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = users.id
        AND pr.center_id IS NOT NULL
        AND g.center_id = pr.center_id
    )
  );

DROP POLICY IF EXISTS groups_parent_read ON public.groups;
CREATE POLICY groups_parent_read ON public.groups
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND groups.center_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.parent_relations pr ON pr.student_id = gm.student_id
      WHERE gm.group_id = groups.id
        AND pr.parent_id = auth.uid()
        AND pr.center_id IS NOT NULL
        AND pr.center_id = groups.center_id
    )
  );

DROP POLICY IF EXISTS group_members_parent_read ON public.group_members;
CREATE POLICY group_members_parent_read ON public.group_members
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = group_members.student_id
        AND pr.center_id IS NOT NULL
        AND public.group_center_id(group_members.group_id) = pr.center_id
    )
  );

DROP POLICY IF EXISTS sessions_parent_read ON public.sessions;
CREATE POLICY sessions_parent_read ON public.sessions
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.groups g ON g.id = gm.group_id
      JOIN public.parent_relations pr ON pr.student_id = gm.student_id
      WHERE gm.group_id = sessions.group_id
        AND pr.parent_id = auth.uid()
        AND pr.center_id IS NOT NULL
        AND g.center_id = pr.center_id
    )
  );

DROP POLICY IF EXISTS attendance_parent_read ON public.attendance;
CREATE POLICY attendance_parent_read ON public.attendance
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.sessions s
      JOIN public.groups g ON g.id = s.group_id
      JOIN public.parent_relations pr ON pr.student_id = attendance.student_id
      WHERE s.id = attendance.session_id
        AND pr.parent_id = auth.uid()
        AND pr.center_id IS NOT NULL
        AND g.center_id = pr.center_id
    )
  );

DROP POLICY IF EXISTS payments_parent_read ON public.payments;
CREATE POLICY payments_parent_read ON public.payments
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.groups g
      JOIN public.parent_relations pr ON pr.student_id = payments.student_id
      WHERE g.id = payments.group_id
        AND pr.parent_id = auth.uid()
        AND pr.center_id IS NOT NULL
        AND g.center_id = pr.center_id
    )
  );

DROP POLICY IF EXISTS homework_parent_read ON public.homework;
CREATE POLICY homework_parent_read ON public.homework
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.groups g ON g.id = gm.group_id
      JOIN public.parent_relations pr ON pr.student_id = gm.student_id
      WHERE gm.group_id = homework.group_id
        AND pr.parent_id = auth.uid()
        AND pr.center_id IS NOT NULL
        AND g.center_id = pr.center_id
    )
  );

DROP POLICY IF EXISTS homework_submissions_parent_read ON public.homework_submissions;
CREATE POLICY homework_submissions_parent_read ON public.homework_submissions
  FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.homework h
      JOIN public.groups g ON g.id = h.group_id
      JOIN public.parent_relations pr ON pr.student_id = homework_submissions.student_id
      WHERE h.id = homework_submissions.homework_id
        AND pr.parent_id = auth.uid()
        AND pr.center_id IS NOT NULL
        AND g.center_id = pr.center_id
    )
  );

-- ----------------------------------------------------------------
-- 4. Scope student_badges RLS by center_id and explicit roles.
-- ----------------------------------------------------------------
DROP POLICY IF EXISTS "Students can view their own badges" ON public.student_badges;
DROP POLICY IF EXISTS "Teachers can view their students badges" ON public.student_badges;
DROP POLICY IF EXISTS "Service role can insert badges" ON public.student_badges;
DROP POLICY IF EXISTS "service_role_all_student_badges" ON public.student_badges;
DROP POLICY IF EXISTS "student_badges_center_admin_read" ON public.student_badges;
DROP POLICY IF EXISTS "student_badges_parent_read" ON public.student_badges;

CREATE POLICY "service_role_all_student_badges"
  ON public.student_badges FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "Students can view their own badges"
  ON public.student_badges FOR SELECT TO authenticated
  USING (auth.uid() = student_id);

CREATE POLICY "Teachers can view their students badges"
  ON public.student_badges FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.groups g ON g.id = gm.group_id
      WHERE gm.student_id = student_badges.student_id
        AND g.teacher_id = auth.uid()
        AND g.center_id IS NOT NULL
        AND g.center_id = public.current_user_center_id()
    )
  );

CREATE POLICY "student_badges_center_admin_read"
  ON public.student_badges FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.groups g ON g.id = gm.group_id
      WHERE gm.student_id = student_badges.student_id
        AND g.center_id IS NOT NULL
        AND public.is_center_admin(g.center_id)
    )
  );

CREATE POLICY "student_badges_parent_read"
  ON public.student_badges FOR SELECT TO authenticated
  USING (
    public.current_user_is_parent()
    AND EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      JOIN public.group_members gm ON gm.student_id = pr.student_id
      JOIN public.groups g ON g.id = gm.group_id
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = student_badges.student_id
        AND pr.center_id IS NOT NULL
        AND g.center_id = pr.center_id
    )
  );

-- ----------------------------------------------------------------
-- 5. Fix group_payment_summary view (security_invoker + period_year + Asia/Tashkent)
-- ----------------------------------------------------------------
CREATE OR REPLACE VIEW public.group_payment_summary
WITH (security_invoker = true) AS
SELECT
  g.id AS group_id,
  g.name,
  g.teacher_id,
  COUNT(DISTINCT gm.student_id) AS total_students,
  COUNT(DISTINCT p.student_id) FILTER (
    WHERE p.status = 'paid'
      AND p.period_month = EXTRACT(MONTH FROM (NOW() AT TIME ZONE 'Asia/Tashkent'))
      AND p.period_year = EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'Asia/Tashkent'))
  ) AS paid_students,
  ROUND(
    100.0 * COUNT(DISTINCT p.student_id) FILTER (
      WHERE p.status = 'paid'
        AND p.period_month = EXTRACT(MONTH FROM (NOW() AT TIME ZONE 'Asia/Tashkent'))
        AND p.period_year = EXTRACT(YEAR FROM (NOW() AT TIME ZONE 'Asia/Tashkent'))
    ) / NULLIF(COUNT(DISTINCT gm.student_id), 0)
  ) AS paid_percent
FROM public.groups g
LEFT JOIN public.group_members gm ON gm.group_id = g.id
LEFT JOIN public.payments p ON p.group_id = g.id
GROUP BY g.id;

-- ----------------------------------------------------------------
-- 6. Fix salary_payouts uniqueness to include center_id
-- ----------------------------------------------------------------
UPDATE public.salary_payouts sp
SET center_id = u.center_id
FROM public.users u
WHERE sp.center_id IS NULL
  AND sp.teacher_id = u.id
  AND u.center_id IS NOT NULL;

ALTER TABLE public.salary_payouts
  DROP CONSTRAINT IF EXISTS salary_payouts_teacher_id_period_month_period_year_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'salary_payouts_center_teacher_period_unique'
      AND conrelid = 'public.salary_payouts'::regclass
  ) THEN
    ALTER TABLE public.salary_payouts
      ADD CONSTRAINT salary_payouts_center_teacher_period_unique
      UNIQUE (center_id, teacher_id, period_month, period_year);
  END IF;
END $$;

-- ----------------------------------------------------------------
-- 7. Align BIGINT monetary columns & add backward-compatible payments.paid_amount
-- ----------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'subscription_plans'
      AND column_name = 'price_uzs'
      AND data_type <> 'bigint'
  ) THEN
    ALTER TABLE public.subscription_plans
      ALTER COLUMN price_uzs TYPE BIGINT USING price_uzs::bigint;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'billing_transactions'
      AND column_name = 'amount'
      AND data_type <> 'bigint'
  ) THEN
    ALTER TABLE public.billing_transactions
      ALTER COLUMN amount TYPE BIGINT USING amount::bigint;
  END IF;
END $$;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS paid_amount BIGINT NOT NULL DEFAULT 0;

UPDATE public.payments
SET paid_amount = amount
WHERE status = 'paid'
  AND paid_amount = 0
  AND amount >= 0;

-- Backfill any NULL period_month/period_year using Asia/Tashkent creation date before NOT NULL.
UPDATE public.payments
SET period_month = EXTRACT(MONTH FROM (COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Tashkent'))::int
WHERE period_month IS NULL;

UPDATE public.payments
SET period_year = EXTRACT(YEAR FROM (COALESCE(created_at, NOW()) AT TIME ZONE 'Asia/Tashkent'))::int
WHERE period_year IS NULL;

ALTER TABLE public.payments
  ALTER COLUMN period_month SET NOT NULL,
  ALTER COLUMN period_year SET NOT NULL;

-- ----------------------------------------------------------------
-- 8. Missing CHECK constraints for financial & domain integrity
-- ----------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_amount_nonneg' AND conrelid = 'public.payments'::regclass) THEN
    ALTER TABLE public.payments ADD CONSTRAINT payments_amount_nonneg CHECK (amount >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_paid_amount_bounds' AND conrelid = 'public.payments'::regclass) THEN
    ALTER TABLE public.payments ADD CONSTRAINT payments_paid_amount_bounds CHECK (paid_amount >= 0 AND paid_amount <= amount);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_period_month_check' AND conrelid = 'public.payments'::regclass) THEN
    ALTER TABLE public.payments ADD CONSTRAINT payments_period_month_check CHECK (period_month BETWEEN 1 AND 12);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'payments_period_year_check' AND conrelid = 'public.payments'::regclass) THEN
    ALTER TABLE public.payments ADD CONSTRAINT payments_period_year_check CHECK (period_year BETWEEN 2020 AND 2100);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'groups_price_per_month_nonneg' AND conrelid = 'public.groups'::regclass) THEN
    ALTER TABLE public.groups ADD CONSTRAINT groups_price_per_month_nonneg CHECK (COALESCE(price_per_month, 0) >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sessions_duration_min_pos' AND conrelid = 'public.sessions'::regclass) THEN
    ALTER TABLE public.sessions ADD CONSTRAINT sessions_duration_min_pos CHECK (COALESCE(duration_min, 90) > 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'salary_payouts_amount_nonneg' AND conrelid = 'public.salary_payouts'::regclass) THEN
    ALTER TABLE public.salary_payouts ADD CONSTRAINT salary_payouts_amount_nonneg CHECK (amount >= 0 AND COALESCE(total_revenue, 0) >= 0 AND COALESCE(lessons_count, 0) >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'salary_payouts_period_month_check' AND conrelid = 'public.salary_payouts'::regclass) THEN
    ALTER TABLE public.salary_payouts ADD CONSTRAINT salary_payouts_period_month_check CHECK (period_month BETWEEN 1 AND 12);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'salary_payouts_period_year_check' AND conrelid = 'public.salary_payouts'::regclass) THEN
    ALTER TABLE public.salary_payouts ADD CONSTRAINT salary_payouts_period_year_check CHECK (period_year BETWEEN 2020 AND 2100);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_salary_rate_bounds' AND conrelid = 'public.users'::regclass) THEN
    ALTER TABLE public.users ADD CONSTRAINT users_salary_rate_bounds CHECK (
      COALESCE(salary_rate, 0) >= 0
      AND (COALESCE(salary_type, 'fixed') <> 'percent' OR COALESCE(salary_rate, 0) <= 100)
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teacher_invites_salary_type_check' AND conrelid = 'public.teacher_invites'::regclass) THEN
    ALTER TABLE public.teacher_invites ADD CONSTRAINT teacher_invites_salary_type_check CHECK (salary_type IN ('fixed', 'percent'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teacher_invites_salary_rate_bounds' AND conrelid = 'public.teacher_invites'::regclass) THEN
    ALTER TABLE public.teacher_invites ADD CONSTRAINT teacher_invites_salary_rate_bounds CHECK (
      COALESCE(salary_rate, 0) >= 0
      AND (COALESCE(salary_type, 'fixed') <> 'percent' OR COALESCE(salary_rate, 0) <= 100)
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'billing_transactions_amount_nonneg' AND conrelid = 'public.billing_transactions'::regclass) THEN
    ALTER TABLE public.billing_transactions ADD CONSTRAINT billing_transactions_amount_nonneg CHECK (amount >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'subscription_plans_nonneg' AND conrelid = 'public.subscription_plans'::regclass) THEN
    ALTER TABLE public.subscription_plans ADD CONSTRAINT subscription_plans_nonneg CHECK (price_uzs >= 0 AND trial_days >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'referrals_bonus_days_nonneg' AND conrelid = 'public.referrals'::regclass) THEN
    ALTER TABLE public.referrals ADD CONSTRAINT referrals_bonus_days_nonneg CHECK (bonus_days >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'referrals_status_check' AND conrelid = 'public.referrals'::regclass) THEN
    ALTER TABLE public.referrals ADD CONSTRAINT referrals_status_check CHECK (status IN ('pending', 'completed', 'cancelled'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'referrals_no_self_ref' AND conrelid = 'public.referrals'::regclass) THEN
    ALTER TABLE public.referrals ADD CONSTRAINT referrals_no_self_ref CHECK (referrer_id <> referred_id);
  END IF;
END $$;

-- ----------------------------------------------------------------
-- 9. Harden transactional RPCs (backward-compatible signatures)
-- ----------------------------------------------------------------

-- 9a. approve_p2p_payment: require active non-trial fallback, verify center match,
--     forbid silent trial->active fallback, bound cycle days, clear awaiting_receipt_tx_id.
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
  v_target_plan_id UUID;
  v_cycle_days INT := LEAST(GREATEST(COALESCE(p_billing_cycle_days, 30), 1), 366);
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
      AND is_active = TRUE
      AND slug <> 'trial'
    ORDER BY sort_order ASC
    LIMIT 1;
  END IF;

  IF v_tx.subscription_id IS NOT NULL THEN
    SELECT * INTO v_sub
    FROM public.subscriptions
    WHERE id = v_tx.subscription_id
    FOR UPDATE;
    IF FOUND THEN
      IF v_tx.center_id IS NOT NULL AND v_sub.center_id IS DISTINCT FROM v_tx.center_id THEN
        RAISE EXCEPTION 'Subscription % does not belong to transaction center %', v_sub.id, v_tx.center_id
          USING ERRCODE = '42501';
      END IF;
      v_sub_found := TRUE;
    END IF;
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
      RAISE EXCEPTION 'Target active subscription plan not found for transaction %', v_tx.id
        USING ERRCODE = '22023';
    END IF;
    v_new_expires := v_now + make_interval(days => v_cycle_days);
    INSERT INTO public.subscriptions (center_id, teacher_id, plan_id, status, starts_at, expires_at, auto_renew, updated_at)
    VALUES (v_tx.center_id, COALESCE(v_tx.requested_by, v_tx.teacher_id), v_target_plan_id, 'active', v_now, v_new_expires, FALSE, v_now)
    RETURNING * INTO v_sub;
  ELSE
    v_new_expires := v_now + make_interval(days => v_cycle_days);
  END IF;

  UPDATE public.billing_transactions
  SET status = 'paid',
      reviewed_by = p_reviewed_by,
      completed_at = v_now
  WHERE id = v_tx.id;

  UPDATE public.users
  SET awaiting_receipt_tx_id = NULL,
      updated_at = v_now
  WHERE awaiting_receipt_tx_id = v_tx.id;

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

-- 9b. create_center_with_trial: reject deactivated/non-staff owner and bound trial days.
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

  IF v_user.deactivated_at IS NOT NULL THEN
    RAISE EXCEPTION 'Owner user % is deactivated', p_owner_id USING ERRCODE = '42501';
  END IF;

  IF v_user.role IS NULL OR v_user.role NOT IN ('admin', 'teacher') THEN
    RAISE EXCEPTION 'Owner user % must have admin or teacher role', p_owner_id USING ERRCODE = '42501';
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

    v_trial_days := LEAST(
      CASE
        WHEN COALESCE(v_trial_plan.trial_days, 0) > 0 THEN v_trial_plan.trial_days
        ELSE GREATEST(COALESCE(p_default_trial_days, 14), 1)
      END,
      90
    );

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

-- 9c. create_manual_student_with_enrollments: derive actor role and center_id
--     from public.users (never trust caller-supplied p_is_admin / p_center_id).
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
  v_actor public.users%ROWTYPE;
  v_actor_center_id UUID;
  v_actor_is_admin BOOLEAN;
  v_group_ids UUID[];
  v_matched_count INT;
  v_student public.users%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  -- Silence unused legacy param warning; authorization always comes from public.users.
  PERFORM p_is_admin;

  SELECT * INTO v_actor
  FROM public.users
  WHERE id = p_actor_id;

  IF NOT FOUND OR v_actor.deactivated_at IS NOT NULL THEN
    RAISE EXCEPTION 'Unauthorized: actor not found or deactivated' USING ERRCODE = '42501';
  END IF;

  IF v_actor.role IS NULL OR v_actor.role NOT IN ('admin', 'teacher') THEN
    RAISE EXCEPTION 'Unauthorized: actor must be admin or teacher' USING ERRCODE = '42501';
  END IF;

  IF v_actor.center_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: actor has no center workspace' USING ERRCODE = '42501';
  END IF;

  IF p_center_id IS NOT NULL AND p_center_id <> v_actor.center_id THEN
    RAISE EXCEPTION 'Unauthorized: center mismatch' USING ERRCODE = '42501';
  END IF;

  v_actor_center_id := v_actor.center_id;
  v_actor_is_admin := (v_actor.role = 'admin');

  IF COALESCE(p_monthly_rate, 0) < 0 THEN
    RAISE EXCEPTION 'Monthly rate must be >= 0' USING ERRCODE = '22023';
  END IF;

  IF COALESCE(p_monthly_rate, 0) > 0 THEN
    IF p_period_month IS NULL OR p_period_month < 1 OR p_period_month > 12 THEN
      RAISE EXCEPTION 'period_month must be between 1 and 12' USING ERRCODE = '22023';
    END IF;
    IF p_period_year IS NULL OR p_period_year < 2020 OR p_period_year > 2100 THEN
      RAISE EXCEPTION 'period_year must be between 2020 and 2100' USING ERRCODE = '22023';
    END IF;
  END IF;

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
    AND g.center_id = v_actor_center_id
    AND (v_actor_is_admin OR g.teacher_id = p_actor_id);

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
    v_actor_center_id,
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
    AND (h.due_at IS NULL OR h.due_at > v_now)
  ON CONFLICT (homework_id, student_id) DO NOTHING;

  IF COALESCE(p_monthly_rate, 0) > 0 THEN
    INSERT INTO public.payments (
      student_id,
      group_id,
      teacher_id,
      amount,
      paid_amount,
      period_month,
      period_year,
      status
    )
    SELECT
      v_student.id,
      g.id,
      g.teacher_id,
      p_monthly_rate,
      0,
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

REVOKE ALL ON FUNCTION public.approve_p2p_payment(UUID, BIGINT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_p2p_payment(UUID, BIGINT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.create_center_with_trial(UUID, TEXT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_center_with_trial(UUID, TEXT, INT) TO service_role;

REVOKE ALL ON FUNCTION public.create_manual_student_with_enrollments(UUID, UUID, BOOLEAN, TEXT, TEXT, TEXT, UUID[], BIGINT, INT, INT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_manual_student_with_enrollments(UUID, UUID, BOOLEAN, TEXT, TEXT, TEXT, UUID[], BIGINT, INT, INT, TEXT, TIMESTAMPTZ) TO service_role;
