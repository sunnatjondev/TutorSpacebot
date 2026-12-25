-- TutorSpace: student claim links, parent center scope, account deactivation
-- Idempotent — safe to run multiple times in Supabase SQL Editor.

-- ─── Account deactivation (teachers keep FK history) ─────────────────
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS manual_contact TEXT;

CREATE INDEX IF NOT EXISTS idx_users_deactivated_at
  ON public.users(deactivated_at)
  WHERE deactivated_at IS NOT NULL;

-- ─── Parent invites & relations scoped by center ─────────────────────
ALTER TABLE public.parent_invites
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE;

ALTER TABLE public.parent_relations
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE;

-- Backfill parent_invites.center_id from creator's workspace
UPDATE public.parent_invites pi
SET center_id = u.center_id
FROM public.users u
WHERE pi.center_id IS NULL
  AND pi.created_by = u.id
  AND u.center_id IS NOT NULL;

-- Backfill parent_relations.center_id via student's group in same center as creator when possible
UPDATE public.parent_relations pr
SET center_id = sub.center_id
FROM (
  SELECT DISTINCT ON (pr2.id)
    pr2.id AS relation_id,
    g.center_id
  FROM public.parent_relations pr2
  JOIN public.group_members gm ON gm.student_id = pr2.student_id
  JOIN public.groups g ON g.id = gm.group_id
  WHERE pr2.center_id IS NULL
    AND g.center_id IS NOT NULL
  ORDER BY pr2.id, g.created_at ASC NULLS LAST
) sub
WHERE pr.id = sub.relation_id
  AND pr.center_id IS NULL;

-- Drop legacy uniqueness so the same parent↔student can exist per center
ALTER TABLE public.parent_relations
  DROP CONSTRAINT IF EXISTS parent_relations_parent_id_student_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_parent_relations_parent_student_center
  ON public.parent_relations(parent_id, student_id, center_id)
  WHERE center_id IS NOT NULL;

-- Keep rows that predate center_id from breaking inserts (optional legacy rows)
CREATE UNIQUE INDEX IF NOT EXISTS uq_parent_relations_parent_student_legacy
  ON public.parent_relations(parent_id, student_id)
  WHERE center_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_parent_invites_center
  ON public.parent_invites(center_id);

CREATE INDEX IF NOT EXISTS idx_parent_relations_center
  ON public.parent_relations(center_id);

-- ─── One-time Telegram claim for manual student profiles ─────────────
CREATE TABLE IF NOT EXISTS public.student_claim_tokens (
  token TEXT PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  center_id UUID NOT NULL REFERENCES public.centers(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  claimed_by_telegram_id BIGINT,
  CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_student_claim_tokens_student
  ON public.student_claim_tokens(student_id)
  WHERE claimed_at IS NULL;

ALTER TABLE public.student_claim_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS student_claim_tokens_service ON public.student_claim_tokens;
CREATE POLICY student_claim_tokens_service ON public.student_claim_tokens
FOR ALL USING (auth.role() = 'service_role')
WITH CHECK (auth.role() = 'service_role');