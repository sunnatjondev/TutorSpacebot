-- ================================================================
-- TutorSpace — Multi-Tenant SaaS & Manual Subscription Billing
-- Run in Supabase Dashboard -> SQL Editor AFTER:
--   1. 00_SUPABASE_SCHEMA.sql
--   2. 01_CENTER_SECURITY_RLS.sql
-- Idempotent and safe to run on an existing single-center DB.
-- ================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------
-- 1. CENTERS (Tenants / Workspaces)
-- Both learning centers and solo tutors get an isolated center row.
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.centers (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       TEXT NOT NULL,
  owner_id   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------
-- 2. TENANT COLUMNS ON EXISTING TABLES
-- ----------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS awaiting_receipt_tx_id UUID;

ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE;

ALTER TABLE public.rooms
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE;

ALTER TABLE public.salary_payouts
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE;

ALTER TABLE public.teacher_invites
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE;

-- Ensure role constraint supports admin, teacher, student, parent
ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE public.users
  ADD CONSTRAINT users_role_check
  CHECK (role IS NULL OR role IN ('admin', 'teacher', 'student', 'parent'));

-- ----------------------------------------------------------------
-- 3. SUBSCRIPTION PLANS (Editable in Supabase Dashboard)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscription_plans (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug         TEXT UNIQUE NOT NULL,
  name_uz      TEXT NOT NULL,
  name_ru      TEXT NOT NULL,
  price_uzs    INTEGER NOT NULL DEFAULT 0,
  max_teachers INTEGER,               -- NULL = unlimited
  max_groups   INTEGER,               -- NULL = unlimited
  max_students INTEGER,               -- NULL = unlimited
  trial_days   INTEGER NOT NULL DEFAULT 0,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.subscription_plans
  ADD COLUMN IF NOT EXISTS max_teachers INTEGER,
  ADD COLUMN IF NOT EXISTS max_groups INTEGER,
  ADD COLUMN IF NOT EXISTS max_students INTEGER,
  ADD COLUMN IF NOT EXISTS trial_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

INSERT INTO public.subscription_plans (slug, name_uz, name_ru, price_uzs, max_teachers, max_groups, max_students, trial_days, is_active, sort_order)
VALUES
  ('trial',  'Sinov',  'Пробный', 0,      1,    3,    30,   14, TRUE, 0),
  ('solo',   'Start',  'Start',   89000,  1,    4,    40,   0,  TRUE, 1),
  ('pro',    'Pro',    'Pro',     189000, 5,    15,   150,  0,  TRUE, 2),
  ('center', 'Center', 'Center',  390000, NULL, NULL, NULL, 0,  TRUE, 3)
ON CONFLICT (slug) DO UPDATE SET
  name_uz      = EXCLUDED.name_uz,
  name_ru      = EXCLUDED.name_ru,
  max_teachers = EXCLUDED.max_teachers,
  max_groups   = EXCLUDED.max_groups,
  max_students = EXCLUDED.max_students,
  trial_days   = EXCLUDED.trial_days,
  is_active    = EXCLUDED.is_active,
  sort_order   = EXCLUDED.sort_order;
-- Note: price_uzs is intentionally preserved on conflict so manual edits in Supabase persist.

-- ----------------------------------------------------------------
-- 4. SUBSCRIPTIONS (One row per center / workspace)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  center_id  UUID REFERENCES public.centers(id) ON DELETE CASCADE,
  teacher_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  plan_id    UUID NOT NULL REFERENCES public.subscription_plans(id),
  status     TEXT NOT NULL DEFAULT 'trial' CHECK (status IN ('trial', 'active', 'expired', 'cancelled')),
  starts_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  auto_renew BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Drop legacy per-teacher unique constraint so center_id is the unique tenant key
ALTER TABLE public.subscriptions DROP CONSTRAINT IF EXISTS subscriptions_teacher_id_key;
ALTER TABLE public.subscriptions ALTER COLUMN teacher_id DROP NOT NULL;

-- Ensure one subscription per center (allows NULL during backfill)
CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_center_id_unique
  ON public.subscriptions(center_id)
  WHERE center_id IS NOT NULL;

-- ----------------------------------------------------------------
-- 5. BILLING TRANSACTIONS (Manual P2P transfer + receipt approval)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.billing_transactions (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  center_id           UUID REFERENCES public.centers(id) ON DELETE CASCADE,
  teacher_id          UUID REFERENCES public.users(id) ON DELETE CASCADE,
  requested_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  subscription_id     UUID REFERENCES public.subscriptions(id) ON DELETE CASCADE,
  plan_id             UUID REFERENCES public.subscription_plans(id),
  reference_code      TEXT UNIQUE,
  amount              INTEGER NOT NULL,
  status              TEXT NOT NULL DEFAULT 'pending',
  receipt_file_id     TEXT,
  receipt_type        TEXT,              -- 'photo' | 'document' | null
  receipt_note        TEXT,
  reviewed_by         BIGINT,            -- superadmin Telegram ID
  rejection_reason    TEXT,
  click_trans_id      BIGINT UNIQUE,
  click_paydoc_id     BIGINT,
  merchant_prepare_id TEXT,
  error_note          TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at        TIMESTAMPTZ,
  completed_at        TIMESTAMPTZ
);

ALTER TABLE public.billing_transactions
  ADD COLUMN IF NOT EXISTS center_id UUID REFERENCES public.centers(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS requested_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS plan_id UUID REFERENCES public.subscription_plans(id),
  ADD COLUMN IF NOT EXISTS reference_code TEXT,
  ADD COLUMN IF NOT EXISTS receipt_file_id TEXT,
  ADD COLUMN IF NOT EXISTS receipt_type TEXT,
  ADD COLUMN IF NOT EXISTS receipt_note TEXT,
  ADD COLUMN IF NOT EXISTS reviewed_by BIGINT,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;

ALTER TABLE public.billing_transactions ALTER COLUMN teacher_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_transactions_reference_code
  ON public.billing_transactions(reference_code)
  WHERE reference_code IS NOT NULL;

ALTER TABLE public.billing_transactions DROP CONSTRAINT IF EXISTS billing_transactions_status_check;
ALTER TABLE public.billing_transactions
  ADD CONSTRAINT billing_transactions_status_check
  CHECK (status IN ('pending', 'preparing', 'pending_review', 'paid', 'cancelled', 'error'));

-- Add FK for awaiting_receipt_tx_id cleanly if not already present
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'users_awaiting_receipt_tx_id_fkey'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_awaiting_receipt_tx_id_fkey
      FOREIGN KEY (awaiting_receipt_tx_id)
      REFERENCES public.billing_transactions(id)
      ON DELETE SET NULL;
  END IF;
END $$;

-- ----------------------------------------------------------------
-- 6. BACKFILL EXISTING SINGLE-CENTER DATA (if any exists)
-- ----------------------------------------------------------------
DO $$
DECLARE
  default_center_id UUID;
  first_admin_id UUID;
  trial_plan_id UUID;
  has_legacy_data BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.users WHERE role IN ('admin', 'teacher') AND center_id IS NULL
    UNION ALL
    SELECT 1 FROM public.groups WHERE center_id IS NULL
    UNION ALL
    SELECT 1 FROM public.rooms WHERE center_id IS NULL
  ) INTO has_legacy_data;

  IF has_legacy_data THEN
    SELECT id INTO first_admin_id
    FROM public.users
    WHERE role = 'admin'
    ORDER BY created_at ASC
    LIMIT 1;

    IF first_admin_id IS NULL THEN
      SELECT id INTO first_admin_id
      FROM public.users
      WHERE role = 'teacher'
      ORDER BY created_at ASC
      LIMIT 1;
    END IF;

    SELECT id INTO default_center_id
    FROM public.centers
    ORDER BY created_at ASC
    LIMIT 1;

    IF default_center_id IS NULL THEN
      INSERT INTO public.centers (name, owner_id)
      VALUES ('TutorSpace Center', first_admin_id)
      RETURNING id INTO default_center_id;
    END IF;

    UPDATE public.users SET center_id = default_center_id WHERE role IN ('admin', 'teacher') AND center_id IS NULL;
    UPDATE public.groups SET center_id = default_center_id WHERE center_id IS NULL;
    UPDATE public.rooms SET center_id = default_center_id WHERE center_id IS NULL;
    UPDATE public.salary_payouts SET center_id = default_center_id WHERE center_id IS NULL;
    UPDATE public.teacher_invites SET center_id = default_center_id WHERE center_id IS NULL;

    -- Backfill existing subscriptions / transactions
    UPDATE public.subscriptions SET center_id = default_center_id WHERE center_id IS NULL;
    UPDATE public.billing_transactions SET center_id = default_center_id WHERE center_id IS NULL;

    -- Give the migrated default center a trial subscription if it has none
    SELECT id INTO trial_plan_id FROM public.subscription_plans WHERE slug = 'trial' LIMIT 1;
    IF trial_plan_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.subscriptions WHERE center_id = default_center_id
    ) THEN
      INSERT INTO public.subscriptions (center_id, teacher_id, plan_id, status, expires_at)
      VALUES (default_center_id, first_admin_id, trial_plan_id, 'trial', NOW() + INTERVAL '14 days');
    END IF;
  END IF;
END $$;

-- ----------------------------------------------------------------
-- 7. INDEXES FOR TENANT SCOPING
-- ----------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_users_center_role ON public.users(center_id, role);
CREATE INDEX IF NOT EXISTS idx_groups_center_id ON public.groups(center_id);
CREATE INDEX IF NOT EXISTS idx_rooms_center_id ON public.rooms(center_id);
CREATE INDEX IF NOT EXISTS idx_salary_payouts_center_period ON public.salary_payouts(center_id, period_year, period_month);
CREATE INDEX IF NOT EXISTS idx_teacher_invites_center_id ON public.teacher_invites(center_id);
CREATE INDEX IF NOT EXISTS idx_billing_transactions_center_status ON public.billing_transactions(center_id, status, created_at DESC);

-- ----------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (Hardened Multi-Tenant)
-- ----------------------------------------------------------------
ALTER TABLE public.centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_transactions ENABLE ROW LEVEL SECURITY;

-- Service role (backend) full access
DROP POLICY IF EXISTS "service_role_all_centers" ON public.centers;
CREATE POLICY "service_role_all_centers" ON public.centers FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_subscription_plans" ON public.subscription_plans;
CREATE POLICY "service_role_all_subscription_plans" ON public.subscription_plans FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_subscriptions" ON public.subscriptions;
CREATE POLICY "service_role_all_subscriptions" ON public.subscriptions FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_all_billing_transactions" ON public.billing_transactions;
CREATE POLICY "service_role_all_billing_transactions" ON public.billing_transactions FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Authenticated helper functions
CREATE OR REPLACE FUNCTION public.current_user_center_id()
RETURNS UUID AS $$
  SELECT center_id FROM public.users WHERE id = auth.uid() LIMIT 1;
$$ LANGUAGE sql STABLE SECURITY DEFINER;

CREATE OR REPLACE FUNCTION public.is_center_admin(target_center_id UUID)
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users
    WHERE id = auth.uid()
      AND role = 'admin'
      AND center_id = target_center_id
  );
$$ LANGUAGE sql STABLE SECURITY DEFINER;

-- Tighten older global is_admin policies from 01_CENTER_SECURITY_RLS.sql so direct client queries cannot cross tenants
DROP POLICY IF EXISTS "users_read_self_or_admin" ON public.users;
DROP POLICY IF EXISTS "users_read_self_or_same_center_admin" ON public.users;
CREATE POLICY "users_read_self_or_same_center_admin" ON public.users
  FOR SELECT TO authenticated
  USING (id = auth.uid() OR (center_id IS NOT NULL AND public.is_center_admin(center_id)));

DROP POLICY IF EXISTS "groups_admin_all" ON public.groups;
DROP POLICY IF EXISTS "groups_center_admin_all" ON public.groups;
CREATE POLICY "groups_center_admin_all" ON public.groups
  FOR ALL TO authenticated
  USING (center_id IS NOT NULL AND public.is_center_admin(center_id))
  WITH CHECK (center_id IS NOT NULL AND public.is_center_admin(center_id));

DROP POLICY IF EXISTS "sessions_admin_all" ON public.sessions;
DROP POLICY IF EXISTS "sessions_center_admin_all" ON public.sessions;
CREATE POLICY "sessions_center_admin_all" ON public.sessions
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.groups g WHERE g.id = sessions.group_id AND public.is_center_admin(g.center_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.groups g WHERE g.id = sessions.group_id AND public.is_center_admin(g.center_id)));

DROP POLICY IF EXISTS "rooms_read_all" ON public.rooms;
DROP POLICY IF EXISTS "rooms_same_center_read" ON public.rooms;
CREATE POLICY "rooms_same_center_read" ON public.rooms
  FOR SELECT TO authenticated
  USING (center_id = public.current_user_center_id());

DROP POLICY IF EXISTS "rooms_admin_write" ON public.rooms;
DROP POLICY IF EXISTS "rooms_center_admin_write" ON public.rooms;
CREATE POLICY "rooms_center_admin_write" ON public.rooms
  FOR ALL TO authenticated
  USING (center_id IS NOT NULL AND public.is_center_admin(center_id))
  WITH CHECK (center_id IS NOT NULL AND public.is_center_admin(center_id));

DROP POLICY IF EXISTS "salary_payouts_admin_all" ON public.salary_payouts;
DROP POLICY IF EXISTS "salary_payouts_center_admin_all" ON public.salary_payouts;
CREATE POLICY "salary_payouts_center_admin_all" ON public.salary_payouts
  FOR ALL TO authenticated
  USING (center_id IS NOT NULL AND public.is_center_admin(center_id))
  WITH CHECK (center_id IS NOT NULL AND public.is_center_admin(center_id));

DROP POLICY IF EXISTS "teacher_invites_admin_all" ON public.teacher_invites;
DROP POLICY IF EXISTS "teacher_invites_center_admin_all" ON public.teacher_invites;
CREATE POLICY "teacher_invites_center_admin_all" ON public.teacher_invites
  FOR ALL TO authenticated
  USING (center_id IS NOT NULL AND public.is_center_admin(center_id))
  WITH CHECK (center_id IS NOT NULL AND public.is_center_admin(center_id));

DROP POLICY IF EXISTS "payments_admin_all" ON public.payments;
DROP POLICY IF EXISTS "payments_center_admin_all" ON public.payments;
CREATE POLICY "payments_center_admin_all" ON public.payments
  FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.groups g WHERE g.id = payments.group_id AND public.is_center_admin(g.center_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.groups g WHERE g.id = payments.group_id AND public.is_center_admin(g.center_id)));

-- New SaaS tables direct client read scoping
DROP POLICY IF EXISTS "centers_read_own" ON public.centers;
CREATE POLICY "centers_read_own" ON public.centers
  FOR SELECT TO authenticated
  USING (id = public.current_user_center_id() OR owner_id = auth.uid());

DROP POLICY IF EXISTS "Anyone can read active plans" ON public.subscription_plans;
CREATE POLICY "Anyone can read active plans" ON public.subscription_plans
  FOR SELECT TO authenticated
  USING (is_active = TRUE);

DROP POLICY IF EXISTS "Teacher can read own subscription" ON public.subscriptions;
DROP POLICY IF EXISTS "center_members_read_subscription" ON public.subscriptions;
CREATE POLICY "center_members_read_subscription" ON public.subscriptions
  FOR SELECT TO authenticated
  USING (center_id = public.current_user_center_id());

DROP POLICY IF EXISTS "Teacher can read own transactions" ON public.billing_transactions;
DROP POLICY IF EXISTS "Teacher can insert pending transactions" ON public.billing_transactions;
DROP POLICY IF EXISTS "center_admin_read_transactions" ON public.billing_transactions;
CREATE POLICY "center_admin_read_transactions" ON public.billing_transactions
  FOR SELECT TO authenticated
  USING (center_id = public.current_user_center_id() AND (public.is_center_admin(center_id) OR requested_by = auth.uid()));
