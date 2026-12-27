-- ================================================================
-- TutorSpace — Educational Center & Security RLS Migration
-- Run this in Supabase Dashboard → SQL Editor → New Query
-- ================================================================

-- 1. Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Update Role Constraints to support 'admin' (Center Owner / Administrator)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_role_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users DROP CONSTRAINT users_role_check;
  END IF;
END $$;

ALTER TABLE public.users
  ADD CONSTRAINT users_role_check
  CHECK (role IN ('admin', 'teacher', 'student', 'parent'));

-- 3. Teacher Salary Settings in Users Table
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS salary_type TEXT DEFAULT 'fixed' CHECK (salary_type IN ('fixed', 'percent')),
  ADD COLUMN IF NOT EXISTS salary_rate BIGINT DEFAULT 0;

-- 4. Rooms (Кабинеты / Аудитории)
CREATE TABLE IF NOT EXISTS public.rooms (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  capacity INT DEFAULT 15,
  color TEXT DEFAULT 'blue',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Link Groups to Rooms
ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES public.rooms(id) ON DELETE SET NULL;

-- 6. Salary Payouts (Зарплатные ведомости)
CREATE TABLE IF NOT EXISTS public.salary_payouts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  teacher_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  period_month INT NOT NULL,
  period_year INT NOT NULL,
  lessons_count INT DEFAULT 0,
  total_revenue BIGINT DEFAULT 0,
  amount BIGINT NOT NULL DEFAULT 0,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  paid_at TIMESTAMPTZ,
  note TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(teacher_id, period_month, period_year)
);

-- 7. Teacher Invitations
CREATE TABLE IF NOT EXISTS public.teacher_invites (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  token TEXT NOT NULL UNIQUE,
  salary_type TEXT DEFAULT 'fixed',
  salary_rate BIGINT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_at TIMESTAMPTZ,
  claimed_by UUID REFERENCES public.users(id) ON DELETE SET NULL
);

-- ================================================================
-- ROW LEVEL SECURITY (RLS) HARDENING
-- Drop all insecure permissive policies
-- ================================================================

DROP POLICY IF EXISTS allow_all_users ON public.users;
DROP POLICY IF EXISTS allow_all_groups ON public.groups;
DROP POLICY IF EXISTS allow_all_group_members ON public.group_members;
DROP POLICY IF EXISTS allow_all_sessions ON public.sessions;
DROP POLICY IF EXISTS allow_all_attendance ON public.attendance;
DROP POLICY IF EXISTS allow_all_payments ON public.payments;
DROP POLICY IF EXISTS allow_all_homework ON public.homework;
DROP POLICY IF EXISTS allow_all_homework_submissions ON public.homework_submissions;
DROP POLICY IF EXISTS "Allow all for anon" ON public.users;
DROP POLICY IF EXISTS "Allow all for anon" ON public.groups;
DROP POLICY IF EXISTS "Allow all for anon" ON public.group_members;
DROP POLICY IF EXISTS "Allow all for anon" ON public.sessions;
DROP POLICY IF EXISTS "Allow all for anon" ON public.attendance;
DROP POLICY IF EXISTS "Allow all for anon" ON public.payments;
DROP POLICY IF EXISTS "Allow all for anon" ON public.homework;
DROP POLICY IF EXISTS "Allow all for anon" ON public.homework_submissions;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.homework_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.salary_payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_invites ENABLE ROW LEVEL SECURITY;

-- 8. SERVICE_ROLE FULL ACCESS
-- The backend uses the service_role key to access Supabase and enforces guards.
DROP POLICY IF EXISTS "service_role_all_users" ON public.users;
CREATE POLICY "service_role_all_users" ON public.users FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_groups" ON public.groups;
CREATE POLICY "service_role_all_groups" ON public.groups FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_group_members" ON public.group_members;
CREATE POLICY "service_role_all_group_members" ON public.group_members FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_sessions" ON public.sessions;
CREATE POLICY "service_role_all_sessions" ON public.sessions FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_attendance" ON public.attendance;
CREATE POLICY "service_role_all_attendance" ON public.attendance FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_payments" ON public.payments;
CREATE POLICY "service_role_all_payments" ON public.payments FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_homework" ON public.homework;
CREATE POLICY "service_role_all_homework" ON public.homework FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_homework_submissions" ON public.homework_submissions;
CREATE POLICY "service_role_all_homework_submissions" ON public.homework_submissions FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_rooms" ON public.rooms;
CREATE POLICY "service_role_all_rooms" ON public.rooms FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_salary_payouts" ON public.salary_payouts;
CREATE POLICY "service_role_all_salary_payouts" ON public.salary_payouts FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "service_role_all_teacher_invites" ON public.teacher_invites;
CREATE POLICY "service_role_all_teacher_invites" ON public.teacher_invites FOR ALL TO service_role USING (true) WITH CHECK (true);

-- 9. AUTHENTICATED USER DIRECT ACCESS POLICIES (Protection against direct client queries)

-- Helper: Check if current authenticated user is an admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid() AND role = 'admin'
  );
$$ LANGUAGE sql SECURITY DEFINER;

-- Users
DROP POLICY IF EXISTS "users_read_self_or_admin" ON public.users;
CREATE POLICY "users_read_self_or_admin" ON public.users
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_admin());

-- Groups
DROP POLICY IF EXISTS "groups_admin_all" ON public.groups;
CREATE POLICY "groups_admin_all" ON public.groups
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "groups_teacher_read" ON public.groups;
CREATE POLICY "groups_teacher_read" ON public.groups
  FOR SELECT TO authenticated
  USING (teacher_id = auth.uid());

DROP POLICY IF EXISTS "groups_student_read" ON public.groups;
CREATE POLICY "groups_student_read" ON public.groups
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.group_members
      WHERE group_members.group_id = groups.id
        AND group_members.student_id = auth.uid()
    )
  );

-- Sessions
DROP POLICY IF EXISTS "sessions_admin_all" ON public.sessions;
CREATE POLICY "sessions_admin_all" ON public.sessions
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "sessions_teacher_access" ON public.sessions;
CREATE POLICY "sessions_teacher_access" ON public.sessions
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.groups
      WHERE groups.id = sessions.group_id
        AND groups.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.groups
      WHERE groups.id = sessions.group_id
        AND groups.teacher_id = auth.uid()
    )
  );

-- Rooms
DROP POLICY IF EXISTS "rooms_read_all" ON public.rooms;
CREATE POLICY "rooms_read_all" ON public.rooms
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "rooms_admin_write" ON public.rooms;
CREATE POLICY "rooms_admin_write" ON public.rooms
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Salary Payouts
DROP POLICY IF EXISTS "salary_payouts_admin_all" ON public.salary_payouts;
CREATE POLICY "salary_payouts_admin_all" ON public.salary_payouts
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "salary_payouts_teacher_read" ON public.salary_payouts;
CREATE POLICY "salary_payouts_teacher_read" ON public.salary_payouts
  FOR SELECT TO authenticated
  USING (teacher_id = auth.uid());

-- Teacher Invites
DROP POLICY IF EXISTS "teacher_invites_admin_all" ON public.teacher_invites;
CREATE POLICY "teacher_invites_admin_all" ON public.teacher_invites
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Payments
DROP POLICY IF EXISTS "payments_admin_all" ON public.payments;
CREATE POLICY "payments_admin_all" ON public.payments
  FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "payments_student_read" ON public.payments;
CREATE POLICY "payments_student_read" ON public.payments
  FOR SELECT TO authenticated
  USING (student_id = auth.uid());
