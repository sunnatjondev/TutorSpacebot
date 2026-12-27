# TutorSpace SQL Schema & Migrations

Canonical clean-database deployment order (run sequentially in Supabase SQL Editor with zero manual edits; all scripts are idempotent):

1. `00_SUPABASE_SCHEMA.sql` — base tables (`users`, `groups`, `group_members`, `sessions`, `attendance`, `payments`, `homework`, `homework_submissions`, `bot_notification_events`), RLS, and base indexes.
2. `01_CENTER_SECURITY_RLS.sql` — `admin` role constraint, teacher salary columns, `rooms`, `groups.room_id`, `salary_payouts`, `teacher_invites`, and base RLS policies.
3. `02_SAAS_MULTITENANT.sql` — `centers` tenant table, `center_id` isolation across center-scoped tables, `subscription_plans` (`trial`, `solo`, `pro`, `center`), per-center `subscriptions`, manual receipt `billing_transactions`, default backfill for existing data, and tenant-scoped RLS.
4. `migrations/05_gamification.sql` — `student_badges` table and RLS.
5. `migrations/06_schedule_templates.sql` — ensures `groups.schedule_template` column exists.
6. `migrations/07_parent_role.sql` — `parent_relations` and `parent_invites` tables, RLS compatible with `00_`–`02_` (uses `auth.uid()` and preserves the `admin` role in `users_role_check`; no dependencies on `legacy/`).
7. `migrations/manual_student_telegram_id_nullable.sql` — ensures `users.telegram_id` is nullable `BIGINT` with unique constraint.
8. `migrations/08_security_account_and_parent_scope.sql` — `users.deactivated_at`, `users.manual_contact`, per-center `parent_invites`/`parent_relations` scoping and partial unique indexes, and `student_claim_tokens`.
9. `migrations/09_referrals_and_payments_unique.sql` — canonical `referrals` table with RLS, deduplication of `payments`, and `UNIQUE (student_id, group_id, period_month, period_year)` constraint.
10. `migrations/10_transactional_rpcs.sql` — `service_role`-only transactional PL/pgSQL RPC functions (`approve_p2p_payment`, `create_center_with_trial`, `create_manual_student_with_enrollments`).
11. `migrations/11_security_and_integrity_hardening.sql` — `center_id`-scoped parent and `student_badges` RLS, legacy policy cleanup, `SET search_path = public` + restricted `EXECUTE` on `SECURITY DEFINER` helpers, `group_payment_summary` (`security_invoker = true` + `period_year`), `salary_payouts` `UNIQUE(center_id, teacher_id, period_month, period_year)`, `BIGINT` alignment, `payments.paid_amount`, `CHECK`/non-null guards, and hardened RPCs.
12. `migrations/12_phase3a_backend_gaps.sql` — `sessions.status` includes `pending_review`, payment void/audit columns (`voided_at`, `void_reason`, `voided_by`), and `users.post_lesson_enabled` default `FALSE`.
13. `migrations/add_indexes.sql` — optional performance indexes and verification queries.

`legacy/` retains historical one-off patches and duplicate variants (`REAL_DATA_MIGRATION.sql`, `SCHEMA_FIX_PATCH.sql`, `ROLLBACK_RLS.sql`, `SECURE_RLS_MIGRATION_*.sql`, etc.) for archival reference only. Do **not** run files from `legacy/` on new installations.
