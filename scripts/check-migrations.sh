#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PG_IMAGE="${PG_IMAGE:-postgres:16-alpine}"
CONTAINER_NAME="tutorspace-mig-check-$$"
DB_NAME="tutorspace_check"
DB_USER="postgres"

MIGRATIONS=(
  "sql/00_SUPABASE_SCHEMA.sql"
  "sql/01_CENTER_SECURITY_RLS.sql"
  "sql/02_SAAS_MULTITENANT.sql"
  "sql/migrations/05_gamification.sql"
  "sql/migrations/06_schedule_templates.sql"
  "sql/migrations/07_parent_role.sql"
  "sql/migrations/manual_student_telegram_id_nullable.sql"
  "sql/migrations/08_security_account_and_parent_scope.sql"
  "sql/migrations/09_referrals_and_payments_unique.sql"
  "sql/migrations/10_transactional_rpcs.sql"
  "sql/migrations/11_security_and_integrity_hardening.sql"
  "sql/migrations/12_phase3a_backend_gaps.sql"
  "sql/migrations/add_indexes.sql"
)

cleanup() {
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker is required to run disposable PostgreSQL migration checks." >&2
  exit 2
fi

echo "Starting disposable PostgreSQL container ($PG_IMAGE)..."
docker run -d --name "$CONTAINER_NAME" \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  -e POSTGRES_DB="$DB_NAME" \
  "$PG_IMAGE" >/dev/null

echo "Waiting for PostgreSQL readiness..."
for i in $(seq 1 30); do
  if docker exec "$CONTAINER_NAME" psql -U "$DB_USER" -d "$DB_NAME" -c 'SELECT 1' >/dev/null 2>&1; then
    break
  fi
  if [[ "$i" -eq 30 ]]; then
    echo "ERROR: PostgreSQL did not become ready in time." >&2
    docker logs "$CONTAINER_NAME" >&2 || true
    exit 1
  fi
  sleep 1
done

echo "Installing minimal Supabase auth/role shim..."
docker exec -i "$CONTAINER_NAME" psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), 'anon');
$$;
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT COALESCE(NULLIF(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
$$;
SQL

run_pass() {
  local pass_num="$1"
  echo "=== Migration Pass ${pass_num} ==="
  for file in "${MIGRATIONS[@]}"; do
    echo "  -> $file"
    docker exec -i "$CONTAINER_NAME" psql -v ON_ERROR_STOP=1 -q -U "$DB_USER" -d "$DB_NAME" < "$ROOT_DIR/$file"
  done
}

run_pass 1
run_pass 2

echo "=== Running Schema, RLS, View & RPC Assertions ==="
docker exec -i "$CONTAINER_NAME" psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" <<'SQL'
DO $$
DECLARE
  v_count INT;
  v_bad INT;
BEGIN
  -- 1. No resurrected permissive legacy billing policies
  SELECT COUNT(*) INTO v_count FROM pg_policies
  WHERE schemaname = 'public'
    AND policyname IN ('Teacher can insert pending transactions', 'Teacher can read own transactions', 'Teacher can read own subscription');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Found % forbidden legacy billing/subscription policies', v_count;
  END IF;

  -- 2. All 8 parent policies require current_user_is_parent and center_id
  SELECT COUNT(*) INTO v_count FROM pg_policies
  WHERE schemaname = 'public'
    AND policyname IN (
      'users_parent_read_children', 'groups_parent_read', 'group_members_parent_read',
      'sessions_parent_read', 'attendance_parent_read', 'payments_parent_read',
      'homework_parent_read', 'homework_submissions_parent_read'
    )
    AND qual LIKE '%current_user_is_parent%'
    AND qual LIKE '%center_id%';
  IF v_count <> 8 THEN
    RAISE EXCEPTION 'Expected 8 center-scoped parent policies, found %', v_count;
  END IF;

  -- 3. student_badges has admin + parent + center-scoped teacher policies
  SELECT COUNT(*) INTO v_count FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'student_badges'
    AND policyname IN ('Teachers can view their students badges', 'student_badges_center_admin_read', 'student_badges_parent_read')
    AND qual LIKE '%center_id%';
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'Expected 3 center-scoped student_badges policies, found %', v_count;
  END IF;

  -- 4. SECURITY DEFINER helpers pin search_path = public
  SELECT COUNT(*) INTO v_bad
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef = TRUE
    AND p.proname IN (
      'is_admin', 'current_user_center_id', 'is_center_admin',
      'current_user_is_parent', 'is_parent_of', 'group_center_id',
      'approve_p2p_payment', 'create_center_with_trial', 'create_manual_student_with_enrollments'
    )
    AND NOT COALESCE(array_to_string(p.proconfig, ',') LIKE '%search_path=public%', FALSE);
  IF v_bad <> 0 THEN
    RAISE EXCEPTION 'Found % SECURITY DEFINER functions without search_path=public', v_bad;
  END IF;

  -- 5. group_payment_summary view sets security_invoker=true and checks period_year
  SELECT COUNT(*) INTO v_count FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'group_payment_summary'
    AND COALESCE(array_to_string(c.reloptions, ',') LIKE '%security_invoker=true%', FALSE);
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'group_payment_summary missing security_invoker=true';
  END IF;

  IF pg_get_viewdef('public.group_payment_summary'::regclass, true) NOT LIKE '%period_year%' THEN
    RAISE EXCEPTION 'group_payment_summary missing period_year filter';
  END IF;

  -- 6. salary_payouts uniqueness includes center_id
  SELECT COUNT(*) INTO v_count FROM pg_constraint
  WHERE conname = 'salary_payouts_center_teacher_period_unique'
    AND conrelid = 'public.salary_payouts'::regclass;
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Missing salary_payouts_center_teacher_period_unique';
  END IF;

  -- 7. payments.paid_amount BIGINT NOT NULL DEFAULT 0 & BIGINT alignment on billing tables
  SELECT COUNT(*) INTO v_count FROM information_schema.columns
  WHERE table_schema = 'public'
    AND (
      (table_name = 'payments' AND column_name = 'paid_amount' AND data_type = 'bigint' AND is_nullable = 'NO')
      OR (table_name = 'billing_transactions' AND column_name = 'amount' AND data_type = 'bigint')
      OR (table_name = 'subscription_plans' AND column_name = 'price_uzs' AND data_type = 'bigint')
    );
  IF v_count <> 3 THEN
    RAISE EXCEPTION 'BIGINT column alignment check failed (matched %/3)', v_count;
  END IF;

  -- 8. RPC EXECUTE revoked from anon/authenticated and granted to service_role
  IF has_function_privilege('anon', 'public.approve_p2p_payment(uuid,bigint,int)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.approve_p2p_payment(uuid,bigint,int)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.approve_p2p_payment(uuid,bigint,int)', 'EXECUTE') THEN
    RAISE EXCEPTION 'approve_p2p_payment privileges are incorrect';
  END IF;

  IF has_function_privilege('anon', 'public.create_manual_student_with_enrollments(uuid,uuid,boolean,text,text,text,uuid[],bigint,int,int,text,timestamptz)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.create_manual_student_with_enrollments(uuid,uuid,boolean,text,text,text,uuid[],bigint,int,int,text,timestamptz)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.create_manual_student_with_enrollments(uuid,uuid,boolean,text,text,text,uuid[],bigint,int,int,text,timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'create_manual_student_with_enrollments privileges are incorrect';
  END IF;

  -- 9. Migration 12: pending_review, void audit columns, post_lesson default OFF
  SELECT COUNT(*) INTO v_count FROM pg_constraint
  WHERE conname = 'sessions_status_check'
    AND conrelid = 'public.sessions'::regclass
    AND pg_get_constraintdef(oid) LIKE '%pending_review%';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'sessions_status_check missing pending_review';
  END IF;

  SELECT COUNT(*) INTO v_count FROM information_schema.columns
  WHERE table_schema = 'public'
    AND (
      (table_name = 'payments' AND column_name = 'voided_at')
      OR (table_name = 'payments' AND column_name = 'void_reason')
      OR (table_name = 'payments' AND column_name = 'voided_by')
      OR (table_name = 'users' AND column_name = 'post_lesson_enabled' AND column_default ILIKE '%false%')
    );
  IF v_count <> 4 THEN
    RAISE EXCEPTION 'Migration 12 column check failed (matched %/4)', v_count;
  END IF;

  RAISE NOTICE 'ALL MIGRATION 11 STATIC ASSERTIONS PASSED';
END $$;
SQL

echo "=== Running Behavioral Cross-Tenant RLS Assertions ==="
docker exec -i "$CONTAINER_NAME" psql -v ON_ERROR_STOP=1 -U "$DB_USER" -d "$DB_NAME" <<'SQL'
GRANT USAGE ON SCHEMA public, auth TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO authenticated;

INSERT INTO public.users (id, telegram_id, first_name, role) VALUES
  ('10000000-0000-0000-0000-000000000001', 1001, 'TeacherA', 'teacher'),
  ('10000000-0000-0000-0000-000000000002', 1002, 'TeacherB', 'teacher'),
  ('10000000-0000-0000-0000-000000000003', 1003, 'Student1', 'student'),
  ('10000000-0000-0000-0000-000000000004', 1004, 'Student2', 'student'),
  ('10000000-0000-0000-0000-000000000005', 1005, 'ParentA', 'parent'),
  ('10000000-0000-0000-0000-000000000006', 1006, 'ParentNull', 'parent');

INSERT INTO public.centers (id, name, owner_id) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'Center A', '10000000-0000-0000-0000-000000000001'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'Center B', '10000000-0000-0000-0000-000000000002');

UPDATE public.users SET center_id = 'aaaaaaaa-0000-0000-0000-000000000001' WHERE id = '10000000-0000-0000-0000-000000000001';
UPDATE public.users SET center_id = 'bbbbbbbb-0000-0000-0000-000000000002' WHERE id = '10000000-0000-0000-0000-000000000002';

INSERT INTO public.groups (id, center_id, teacher_id, name, price_per_month, billing_day, invite_token) VALUES
  ('20000000-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Group A', 300000, 1, 'tok-center-a-0001'),
  ('20000000-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Group B', 400000, 1, 'tok-center-b-0002');

INSERT INTO public.group_members (group_id, student_id) VALUES
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003'),
  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003'),
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004');

INSERT INTO public.parent_relations (parent_id, student_id, center_id) VALUES
  ('10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000003', NULL);

INSERT INTO public.sessions (id, group_id, scheduled_at, duration_min, status) VALUES
  ('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', NOW(), 90, 'done'),
  ('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', NOW(), 90, 'done');

INSERT INTO public.attendance (session_id, student_id, present) VALUES
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', TRUE),
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', FALSE),
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', FALSE);

INSERT INTO public.payments (student_id, group_id, teacher_id, amount, paid_amount, status, period_month, period_year) VALUES
  ('10000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 300000, 0, 'unpaid', 12, 2026),
  ('10000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 400000, 0, 'unpaid', 12, 2026),
  ('10000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 300000, 0, 'unpaid', 12, 2026);

INSERT INTO public.homework (id, group_id, title) VALUES
  ('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'HW A'),
  ('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000002', 'HW B');

INSERT INTO public.homework_submissions (homework_id, student_id, status) VALUES
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000003', 'pending'),
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', 'pending');

INSERT INTO public.student_badges (student_id, badge_type) VALUES
  ('10000000-0000-0000-0000-000000000003', 'perfect_attendance');

-- 9a. Parent A (Center A only) must see Center A rows and ZERO Center B rows
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000005', true);
DO $$
DECLARE v_a INT; v_b INT;
BEGIN
  SELECT COUNT(*) INTO v_a FROM public.groups WHERE id = '20000000-0000-0000-0000-000000000001';
  SELECT COUNT(*) INTO v_b FROM public.groups WHERE id = '20000000-0000-0000-0000-000000000002';
  IF v_a <> 1 OR v_b <> 0 THEN RAISE EXCEPTION 'ParentA groups RLS failed: A=% B=%', v_a, v_b; END IF;

  SELECT COUNT(*) INTO v_a FROM public.payments WHERE group_id = '20000000-0000-0000-0000-000000000001';
  SELECT COUNT(*) INTO v_b FROM public.payments WHERE group_id = '20000000-0000-0000-0000-000000000002';
  IF v_a <> 1 OR v_b <> 0 THEN RAISE EXCEPTION 'ParentA payments RLS failed: A=% B=%', v_a, v_b; END IF;

  SELECT COUNT(*) INTO v_a FROM public.sessions WHERE id = '30000000-0000-0000-0000-000000000001';
  SELECT COUNT(*) INTO v_b FROM public.sessions WHERE id = '30000000-0000-0000-0000-000000000002';
  IF v_a <> 1 OR v_b <> 0 THEN RAISE EXCEPTION 'ParentA sessions RLS failed: A=% B=%', v_a, v_b; END IF;

  SELECT COUNT(*) INTO v_a FROM public.attendance WHERE session_id = '30000000-0000-0000-0000-000000000001';
  SELECT COUNT(*) INTO v_b FROM public.attendance WHERE session_id = '30000000-0000-0000-0000-000000000002';
  IF v_a <> 1 OR v_b <> 0 THEN RAISE EXCEPTION 'ParentA attendance RLS failed: A=% B=%', v_a, v_b; END IF;

  SELECT COUNT(*) INTO v_a FROM public.homework WHERE id = '40000000-0000-0000-0000-000000000001';
  SELECT COUNT(*) INTO v_b FROM public.homework WHERE id = '40000000-0000-0000-0000-000000000002';
  IF v_a <> 1 OR v_b <> 0 THEN RAISE EXCEPTION 'ParentA homework RLS failed: A=% B=%', v_a, v_b; END IF;

  SELECT COUNT(*) INTO v_a FROM public.homework_submissions WHERE homework_id = '40000000-0000-0000-0000-000000000001';
  SELECT COUNT(*) INTO v_b FROM public.homework_submissions WHERE homework_id = '40000000-0000-0000-0000-000000000002';
  IF v_a <> 1 OR v_b <> 0 THEN RAISE EXCEPTION 'ParentA homework_submissions RLS failed: A=% B=%', v_a, v_b; END IF;
END $$;
COMMIT;

-- 9b. Parent with legacy NULL center_id must read ZERO foreign center records
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000006', true);
DO $$
DECLARE v_total INT;
BEGIN
  SELECT COUNT(*) INTO v_total FROM public.groups;
  IF v_total <> 0 THEN RAISE EXCEPTION 'ParentNull leaked % groups', v_total; END IF;
  SELECT COUNT(*) INTO v_total FROM public.payments;
  IF v_total <> 0 THEN RAISE EXCEPTION 'ParentNull leaked % payments', v_total; END IF;
  SELECT COUNT(*) INTO v_total FROM public.sessions;
  IF v_total <> 0 THEN RAISE EXCEPTION 'ParentNull leaked % sessions', v_total; END IF;
  SELECT COUNT(*) INTO v_total FROM public.attendance;
  IF v_total <> 0 THEN RAISE EXCEPTION 'ParentNull leaked % attendance rows', v_total; END IF;
  SELECT COUNT(*) INTO v_total FROM public.student_badges;
  IF v_total <> 0 THEN RAISE EXCEPTION 'ParentNull leaked % student_badges', v_total; END IF;
END $$;
COMMIT;

-- 9c. Student 1 cannot read Student 2 attendance or payments
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', true);
DO $$
DECLARE v_other INT;
BEGIN
  SELECT COUNT(*) INTO v_other FROM public.attendance WHERE student_id = '10000000-0000-0000-0000-000000000004';
  IF v_other <> 0 THEN RAISE EXCEPTION 'Student1 leaked % peer attendance rows', v_other; END IF;
  SELECT COUNT(*) INTO v_other FROM public.payments WHERE student_id = '10000000-0000-0000-0000-000000000004';
  IF v_other <> 0 THEN RAISE EXCEPTION 'Student1 leaked % peer payments', v_other; END IF;
END $$;
COMMIT;

-- 9d. Teacher A cannot read or update Center B groups/payments
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000001', true);
DO $$
DECLARE v_b INT; v_upd INT;
BEGIN
  SELECT COUNT(*) INTO v_b FROM public.groups WHERE id = '20000000-0000-0000-0000-000000000002';
  IF v_b <> 0 THEN RAISE EXCEPTION 'TeacherA leaked % Center B groups', v_b; END IF;
  SELECT COUNT(*) INTO v_b FROM public.payments WHERE group_id = '20000000-0000-0000-0000-000000000002';
  IF v_b <> 0 THEN RAISE EXCEPTION 'TeacherA leaked % Center B payments', v_b; END IF;
  UPDATE public.groups SET name = 'Hacked' WHERE id = '20000000-0000-0000-0000-000000000002';
  GET DIAGNOSTICS v_upd = ROW_COUNT;
  IF v_upd <> 0 THEN RAISE EXCEPTION 'TeacherA updated % Center B groups', v_upd; END IF;
END $$;
COMMIT;

-- 9e. Student 1 cannot mutate group payments or approve billing
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-0000-0000-000000000003', true);
DO $$
DECLARE v_upd INT;
BEGIN
  UPDATE public.payments SET status = 'paid' WHERE student_id = '10000000-0000-0000-0000-000000000003';
  GET DIAGNOSTICS v_upd = ROW_COUNT;
  IF v_upd <> 0 THEN RAISE EXCEPTION 'Student1 mutated % payment rows', v_upd; END IF;
END $$;
COMMIT;
SQL

echo "SUCCESS: All migrations ran twice (idempotent) and passed static + behavioral RLS assertions."

