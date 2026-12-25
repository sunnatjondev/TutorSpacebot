-- ================================================================
-- TutorSpace: Canonical referrals table & payments unique constraint
-- Promoted from sql/legacy/REAL_DATA_MIGRATION.sql and SCHEMA_FIX_PATCH.sql
-- Idempotent — safe on both fresh and existing databases.
-- ================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Referrals table (used by bot/services/authService.js:processReferral)
CREATE TABLE IF NOT EXISTS public.referrals (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  referrer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  referred_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  bonus_days  INTEGER NOT NULL DEFAULT 7,
  status      TEXT NOT NULL DEFAULT 'pending',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (referred_id)
);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_role_all_referrals ON public.referrals;
CREATE POLICY service_role_all_referrals ON public.referrals
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS referrals_referrer_read ON public.referrals;
CREATE POLICY referrals_referrer_read ON public.referrals
  FOR SELECT TO authenticated
  USING (referrer_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_referrals_referrer_id ON public.referrals(referrer_id);

-- 2. Deduplicate payments before adding period uniqueness constraint
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY student_id, group_id, period_month, period_year
      ORDER BY
        CASE status
          WHEN 'paid' THEN 1
          WHEN 'partial' THEN 2
          ELSE 3
        END ASC,
        created_at ASC,
        id ASC
    ) AS rn
  FROM public.payments
  WHERE group_id IS NOT NULL
    AND period_month IS NOT NULL
    AND period_year IS NOT NULL
)
DELETE FROM public.payments p
USING ranked r
WHERE p.id = r.id
  AND r.rn > 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'payments_student_group_period_unique'
      AND conrelid = 'public.payments'::regclass
  ) THEN
    ALTER TABLE public.payments
      ADD CONSTRAINT payments_student_group_period_unique
      UNIQUE (student_id, group_id, period_month, period_year);
  END IF;
END $$;
