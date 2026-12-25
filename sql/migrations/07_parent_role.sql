-- ================================================================
-- TutorSpace: Add Parent Role & Relations (Canonical, Idempotent)
-- Compatible with 00_SUPABASE_SCHEMA.sql, 01_CENTER_SECURITY_RLS.sql,
-- and 02_SAAS_MULTITENANT.sql (no legacy helper dependencies).
-- ================================================================

-- 1. Add 'parent' to enum role type if an older installation uses a PG enum.
DO $$
DECLARE
  role_type regtype;
BEGIN
  SELECT a.atttypid::regtype INTO role_type
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname = 'users' AND a.attname = 'role'
    AND a.attnum > 0 AND NOT a.attisdropped;
  IF role_type IS NOT NULL
    AND EXISTS (SELECT 1 FROM pg_type WHERE oid = role_type AND typtype = 'e')
    AND NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = role_type AND enumlabel = 'parent') THEN
    EXECUTE format('ALTER TYPE %s ADD VALUE %L', role_type, 'parent');
  END IF;
END $$;

-- Keep TEXT-based installations compatible and preserve 'admin' role.
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users
  ADD CONSTRAINT users_role_check
  CHECK (role IS NULL OR role::text IN ('admin', 'teacher', 'student', 'parent'));

-- 2. Create parent_relations table (many-to-many between parent and student)
CREATE TABLE IF NOT EXISTS public.parent_relations (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  parent_id   UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  student_id  UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(parent_id, student_id)
);

-- Private, random, single-use parent invites.
CREATE TABLE IF NOT EXISTS public.parent_invites (
  token      TEXT PRIMARY KEY,
  student_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  claimed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  CHECK (expires_at > created_at)
);

-- 3. Enable RLS
ALTER TABLE public.parent_relations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parent_invites ENABLE ROW LEVEL SECURITY;

-- 4. Helper functions aligned with Supabase auth.uid()
CREATE OR REPLACE FUNCTION public.is_parent_of(target_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.parent_relations pr
    WHERE pr.parent_id = auth.uid()
      AND pr.student_id = target_student_id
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
  );
$$;

-- 5. Service role policies
DROP POLICY IF EXISTS parent_relations_service ON public.parent_relations;
CREATE POLICY parent_relations_service ON public.parent_relations
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS parent_invites_service ON public.parent_invites;
CREATE POLICY parent_invites_service ON public.parent_invites
  FOR ALL TO service_role
  USING (true)
  WITH CHECK (true);

-- 6. Authenticated read policies for parents (no dependency on legacy helper functions)
DROP POLICY IF EXISTS parent_relations_read_own ON public.parent_relations;
CREATE POLICY parent_relations_read_own ON public.parent_relations
  FOR SELECT TO authenticated
  USING (
    parent_id = auth.uid()
    AND public.current_user_is_parent()
  );

DROP POLICY IF EXISTS users_read_related ON public.users;
DROP POLICY IF EXISTS users_parent_read_children ON public.users;
CREATE POLICY users_parent_read_children ON public.users
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = users.id
    )
  );

DROP POLICY IF EXISTS groups_read_owned_or_joined ON public.groups;
DROP POLICY IF EXISTS groups_parent_read ON public.groups;
CREATE POLICY groups_parent_read ON public.groups
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.parent_relations pr ON pr.student_id = gm.student_id
      WHERE gm.group_id = groups.id
        AND pr.parent_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS group_members_read_owned_or_self ON public.group_members;
DROP POLICY IF EXISTS group_members_parent_read ON public.group_members;
CREATE POLICY group_members_parent_read ON public.group_members
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = group_members.student_id
    )
  );

DROP POLICY IF EXISTS sessions_read_owned_or_joined ON public.sessions;
DROP POLICY IF EXISTS sessions_parent_read ON public.sessions;
CREATE POLICY sessions_parent_read ON public.sessions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.parent_relations pr ON pr.student_id = gm.student_id
      WHERE gm.group_id = sessions.group_id
        AND pr.parent_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS attendance_read_related ON public.attendance;
DROP POLICY IF EXISTS attendance_parent_read ON public.attendance;
CREATE POLICY attendance_parent_read ON public.attendance
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = attendance.student_id
    )
  );

DROP POLICY IF EXISTS payments_read_related ON public.payments;
DROP POLICY IF EXISTS payments_parent_read ON public.payments;
CREATE POLICY payments_parent_read ON public.payments
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = payments.student_id
    )
  );

DROP POLICY IF EXISTS homework_read_owned_or_joined ON public.homework;
DROP POLICY IF EXISTS homework_parent_read ON public.homework;
CREATE POLICY homework_parent_read ON public.homework
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.group_members gm
      JOIN public.parent_relations pr ON pr.student_id = gm.student_id
      WHERE gm.group_id = homework.group_id
        AND pr.parent_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS homework_submissions_read_related ON public.homework_submissions;
DROP POLICY IF EXISTS homework_submissions_parent_read ON public.homework_submissions;
CREATE POLICY homework_submissions_parent_read ON public.homework_submissions
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.parent_relations pr
      WHERE pr.parent_id = auth.uid()
        AND pr.student_id = homework_submissions.student_id
    )
  );

-- 7. Indexes
CREATE INDEX IF NOT EXISTS idx_parent_relations_parent ON public.parent_relations(parent_id);
CREATE INDEX IF NOT EXISTS idx_parent_relations_student ON public.parent_relations(student_id);
CREATE INDEX IF NOT EXISTS idx_parent_invites_active ON public.parent_invites(student_id, expires_at) WHERE claimed_at IS NULL;
