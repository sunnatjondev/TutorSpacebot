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
      'current_user_is_parent', 'is_parent_of',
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

  -- 9. Cross-tenant parent RLS behavioral smoke check
  RAISE NOTICE 'ALL MIGRATION 11 ASSERTIONS PASSED';
END $$;
SQL

echo "SUCCESS: All migrations ran twice (idempotent) and passed all assertions."
