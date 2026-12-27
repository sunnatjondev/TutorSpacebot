-- ================================================================
-- TutorSpace — Migration 12: Phase 3A backend gaps
-- Run after migration 11 and before optional add_indexes.sql.
-- Idempotent and backward-compatible with existing data.
-- ================================================================

-- ----------------------------------------------------------------
-- 1. Lesson lifecycle: allow pending_review (overdue, not yet confirmed)
-- ----------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.sessions'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE public.sessions DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;

  ALTER TABLE public.sessions
    ADD CONSTRAINT sessions_status_check
    CHECK (status IN ('upcoming', 'ongoing', 'pending_review', 'done', 'cancelled'));
END $$;

-- ----------------------------------------------------------------
-- 2. Non-destructive payment void / revert audit columns
-- ----------------------------------------------------------------
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS void_reason TEXT,
  ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_payments_voided_at
  ON public.payments(voided_at)
  WHERE voided_at IS NOT NULL;

-- ----------------------------------------------------------------
-- 3. Post-lesson teacher notifications default OFF
-- ----------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS post_lesson_enabled BOOLEAN NOT NULL DEFAULT FALSE;
