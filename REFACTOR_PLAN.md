# TutorSpace Audit & Surgical Refactor Plan

> **Reference spec:** `TutorSpace_Final_Spec_(1)-8xicyc.md` was provided after the initial audit (not committed in repo). Use it for a requirement-by-requirement gap diff prior to **Phase 3**; do not alter existing UI/UX during Phase 1.
>
> **Audit verification baseline (pre-Phase 1):** No repo files were modified during the audit. `bot/node_modules` was not installed: `npm --prefix bot test` (Node `v22.23.5`) passed `bot/tests/security-fixes.test.mjs` (`10/10`) and failed `bot/tests/permissions.test.mjs` (`ERR_MODULE_NOT_FOUND: @supabase/supabase-js`) and `bot/tests/integration-api.test.mjs` (`ERR_MODULE_NOT_FOUND: zod`).

---

## 1. Current Architecture Map

Repository root: `/home/antigravity/sunnatjondev/TutorSpacebot` (commit `4a225ca` already completed an initial SaaS multi-tenant, Zod, M3 UI, and `GroupDetail` split pass).

| Layer | Exact Paths | Role / Current Shape |
|---|---|---|
| **Frontend (React 19 + Vite 8 + JS/JSX)** | `tutorspace-app/` | Pure JS/JSX (no TypeScript; JSDoc `@typedef` + `jsconfig.json` with `// @ts-check` used only for new `api/` and `telegram/` modules). React Router 7, TanStack Query 5, Tailwind 3.4, ESLint 10. Unused `@supabase/supabase-js` dep removed in Phase 1. |
| Entry / Routing / Auth | `tutorspace-app/src/main.jsx`, `App.jsx`, `components/RouteGuard.jsx`, `lib/constants.js` | 21 lazy routes (`/admin/*`, `/teacher/*`, `/student/*`, `/parent/*`), `AuthGate`, `SessionExpiredScreen`, `localStorage` fast-path (`ts_user_role`, `ts_tg_id`). |
| API Transport & Hooks | `tutorspace-app/src/lib/backend.js` (44 `POST` wrappers), `tutorspace-app/src/hooks/api/` (`auth.js`, `useAdmin.js`, `useGroups.js`, `useStudent.js`, `useTeacher.js`) | Phase 1 wraps this behind `src/lib/api/` (`httpClient` vs `mockClient` via `VITE_PREVIEW_MOCK === 'true'`). `backend.js` remains as a facade. |
| Telegram & Theme | `tutorspace-app/index.html`, `src/lib/telegram/bridge.js` (Phase 1), `src/hooks/useTelegram.js`, `telegramTheme.js`, `useTheme.jsx` | Synchronous `telegram-web-app.js` script (stripped only when `VITE_PREVIEW_MOCK === 'true'`), LIFO `backButtonStack`, theme sync, haptics, viewport insets. |
| UI / Design System / i18n | `tutorspace-app/src/index.css`, `tailwind.config.js`, `src/components/ui/`, `src/components/layout/BottomNav.jsx`, `src/i18n/`, `src/utils/` | M3 Expressive primitives, `Onest` font, daylight/night lavender tokens, `uz.js`/`ru.js` (243/243 parity). |
| Pages (28 files) | `tutorspace-app/src/pages/` (`RoleSelection.jsx`, `admin/*`, `parent/*`, `student/*`, `teacher/*`, `teacher/group-detail/*`) | `TeacherDashboard.jsx` is 1,597 lines; `GroupDetail` is already decomposed into 7 modules under `group-detail/`. |
| **Backend API + Bot** | `bot/index.js` (1,079 lines), `bot/server.js` (57 `POST` routes + `GET /health`), `bot/bot.js` | **Monolithic entrypoint**: polling Telegram bot + HTTP server + crons (when `RUN_CRONS !== 'false'`). No webhook mode; no graceful shutdown. |
| Core / Guards / Services | `bot/config.js`, `db.js`, `auth.js`, `validation.js` (57/57 Zod schemas), `rateLimiter.js`, `helpers.js`, `i18n.js`, `bot/lib/` (`parentScope.js`, `salary.js`, `securityPolicies.js`), `bot/services/` (10 files) | Service layer is well-structured and cleanly separated from HTTP routing, though `groupService`, `teacherService`, and `billingService` pull the `bot.js` singleton directly. |
| **Cron & Worker** | `bot/worker.js`, `bot/cron.js`, `bot/crons/` (5 files) + `bot/services/sessionService.js:58-104` | 8 `setInterval` jobs (2 inline in `cron.js`, 5 in `crons/`, 1 in `sessionService.js`). `worker.js` exists, but `RUN_CRONS` defaults to `true` in `bot/config.js:38` and `bot/railway.json` only launches `node index.js`. |
| **Backend Tests** | `bot/tests/` (`security-fixes.test.mjs`, `permissions.test.mjs`, `integration-api.test.mjs`, `helpers/fakeSupabase.mjs`) | Unit/service tests exist; **0** tests for `server.js`, `rateLimiter.js`, `index.js`, `cron.js`, `crons/*`, `db.js`, `parentScope.js`, or real Postgres SQL. |
| **Database SQL** | `sql/README.md`, `sql/00_–02_*.sql`, `sql/migrations/*.sql` (8 files), `sql/legacy/*.sql` (13 archived) | Canonical 11-step sequence; `legacy/` is unreferenced by active migrations. |
| **Scripts / Deploy** | `package.json`, `vercel.json`, `tutorspace-app/vercel.json`, `bot/railway.json`, `scripts/run-local-stack.sh`, `setup-bot.mjs`, `START.bat`, `bot.env.example` | Divergent configs (`vercel.json` headers missing at root, `bot.env.example` missing 14 vars, `START.bat` uses `localtunnel` and `@tut0rspacebot`, `run-local-stack.sh` only prints echo instructions). |
| **Unrelated** | `motion-ad/` | Promo video project; out of scope, leave untouched. |

---

## 2. What to Keep Untouched vs. What Needs Fixing

### 2a. Keep Untouched (Strong Foundations)
- **Design system & animations:** `tutorspace-app/src/index.css:11-142`, `tutorspace-app/tailwind.config.js:14-169`.
- **M3 UI primitives:** `tutorspace-app/src/components/ui/m3/`, `Avatar.jsx`, visual styling of `Modal.jsx`.
- **Working user flows & visualizations:** `TeacherDashboard.jsx` hero sparkline + `QuickAttendanceSheet` + `AttendanceSummarySheet`, `TeacherAnalytics.jsx` SVG charts + 7-day heatmap, `TeacherSchedule.jsx`/`StudentSchedule.jsx`, `group-detail/*`, `StudentDashboard.jsx`, `ParentDashboard.jsx`, `Subscription.jsx`, `AddStudent.jsx`, LIFO `backButtonStack`.
- **Already-hardened backend code:** `verifyTelegramInitData` (`timingSafeEqual`), Zod coverage of all 57 routes, `handleParentInviteCreate` (256-bit tokens), `handlePaymentMarkPaid` CAS update, server-side `handleBillingCreateOrder` pricing, `handleBillingCancelOrder`, `handleStudentCreate` RPC + cross-center validation, CSPRNG tokens & atomic conditional claim updates, `SECURITY DEFINER` + `service_role`-only grants in `10_transactional_rpcs.sql`, `02_SAAS_MULTITENANT.sql` partial unique indexes and `is_center_admin`.

### 2b. Critical Fixes
- **Security & multi-tenant (`center_id`) leaks:**
  1. Parent RLS missing `center_id` and `current_user_is_parent()` (`sql/migrations/07_parent_role.sql:57-70,111-214`).
  2. RLS regression in `sql/migrations/manual_student_telegram_id_nullable.sql:28-42` (resurrects `"Teacher can insert pending transactions"`).
  3. Cross-student attendance leak in `bot/services/studentService.js:391-399`.
  4. Cross-center parent notification leak in `bot/cron.js:207-214` when `group.center_id` is null.
  5. Account / role hijacks: `p2p_send_noproof_` IDOR (`bot/index.js:837-866`), `web_app_data` `set_role` (`bot/index.js:1006-1011`), `join_teacher_` cross-center overwrite (`bot/services/authService.js:246-256`, `bot/index.js:440-448`), unguarded `handleAuthRole` (`bot/services/authService.js:52-95`), deactivated user auth bypass / upsert overwrite (`bot/db.js:82-107`, `bot/index.js:212-219,292-319,364-371`).
  6. Missing role & `center_id` checks across 7 handlers in `bot/services/teacherService.js`, `requireGroupOwner`/`requireSessionOwner` (`bot/db.js:208,272`), `handlePaymentMarkPaid`, `handleGroupHomeworkDelete`, and teacher-scoped queries across `teacherService`, `exportService`, `groupService`, `sessionService`.
  7. Parent scope ambiguity & null-center exposure (`bot/lib/parentScope.js:21,24`, `bot/lib/securityPolicies.js:28-29`).
  8. Silent `SUPABASE_ANON_KEY` fallback (`bot/config.js:25-27`); `bot/index.js:21` omits `SUPERADMIN_TELEGRAM_ID`.
  9. `SECURITY DEFINER` helpers missing `SET search_path = public`; `group_payment_summary` view missing `security_invoker = true` and `period_year`; `handleBillingStatus` leaking tx/card info to non-admins; `bot/server.js` CORS/URL/body-size/error leaks; `bot/auth.js` future `auth_date` & `0`/`NaN` expiry disable; CSV formula injection; unescaped HTML/Markdown; `rateLimiter.js` limits; `validation.js` bounds/regex; `student_badges` RLS `center_id`; `create_manual_student_with_enrollments` trusting caller `p_is_admin`/`p_center_id`.
- **DB transactions, UNIQUE constraints, migrations & cron:**
  10. Non-existent `teacher_invites.created_by` delete (`bot/services/userService.js:34`).
  11. `transfer_center` wipes new owner's `subscriptions`/`billing_transactions` and only transfers `ownedCenterIds[0]` (`bot/services/userService.js:72-74,120-156`).
  12. `salary_payouts` missing `center_id` in `UNIQUE` (`sql/01_CENTER_SECURITY_RLS.sql:56`) and overwriting paid snapshots (`bot/services/adminService.js:395-410`).
  13. Billing/payment TOCTOU & corruption: `handleBillingSubmitPayment` missing status predicate (`billingService.js:254-280`), non-atomic `successful_payment` (`bot/index.js:1024-1060`), `approve_p2p_payment` edge cases (`10_transactional_rpcs.sql:67-104`), `handleStudentRate` overwriting `'paid'` payments (`groupService.js:500-511`), negative/zero/NULL-period payments (`billingService.js:87-89`), `processReferral` overwrite & unapplied bonuses (`authService.js:30-35`), burned tokens on failure (`authService.js:188-256`), `handleInviteJoin` hardcoded `amount: 0`, non-atomic plan limits, 1,000-row truncation in `getCenterUsage`, missing DB `CHECK` constraints, `INTEGER` vs `BIGINT` drift.
  14. Duplicate cron & `claimNotification` bugs: `RUN_CRONS` defaults to `true`, `autoBilling.js:69` passes student UUID into `BIGINT` `recipient_telegram_id` (`22P02` → fail-open in `cron.js:76-85`), server-local TZ vs `Asia/Tashkent` across crons/helpers/`generateSessions.js`, `setInterval` startup delay & drift, `subscriptionReminder.js:22-25` reverting concurrently paid subscriptions.
- **Client-trusted inputs & frontend bugs:**
  15. Client-sent `amount: item.calculatedAmount` in `TeacherManagement.jsx:114`; missing range checks in `TeacherManagement.jsx:66,97` & `StudentsPaymentsSection.jsx:47`.
  16. `TeacherFinance.jsx` dropped `amount` in `MarkPaymentModal`; `TeacherDashboard.jsx` attendance month mutating hero revenue + payment-row count labeled as students; `GroupDetail.jsx` stale `unpaidCount` & `invite_undefined`; `AttendanceSection.jsx` midnight `00` → `09:00` & unjoined students marked present; `TeacherSchedule.jsx` recurring partial-failure dupes; `StudentSchedule.jsx` subject-based HW match; `ParentDashboard.jsx` swallowed `childrenError` & stuck `demoMode`; `Modal.jsx` scroll-lock bug; `BottomNav.jsx` desktop keyboard false positive; `RouteGuard.jsx` stale role cache; `exportService.js` unquoted `paidAt` comma shifting CSV columns.
- **Localization & hardcoded strings:**
  17. `uz.js` and `ru.js` are 243/243 parity; defects are 2 missing referenced keys (`groupDetail.removeStudentConfirm`, `teacherGroups.deleteGroup`), 3 semantic drifts, missing sections (`admin`, `parent`, `salary`, `subscription`, `errors`, `auth`, `modal`), inline `isRu ? ... : ...` and single-language strings, `StudentSettings.jsx:64-66` teacher copy shown to students, `currency.js:11` ignored 3rd `lang` arg & `NaN` on `null`, `bot/i18n.js` HTML `<b>` tags sent with `parse_mode: 'Markdown'`.

### 2c. Codebase-Evidenced Gaps (to be diffed against `TutorSpace_Final_Spec_(1)-8xicyc.md` before Phase 3)
1. **High:** Partial payments (`paid_amount` column missing despite `'partial'` UI/status).
2. **High:** Referral `bonus_days` never applied; mutual referral rings unblocked.
3. **High:** `handleTeacherAnalytics` ignores expired subscription; `autoBilling` skips `billing_day` 29–31 and ignores custom student rates.
4. **Medium:** `'students'` export unimplemented (`exportService.js:13,79`).
5. **Medium:** Bot `/schedule` & `/stats` fall through to student branch for `parent`/`admin`.
6. **Low:** Unused `setRoomColor`, hidden overdue homework in `GroupDetail`, `/admin/groups` missing tab in `BottomNav`, hardcoded years `2026/2027` in `TeacherManagement`.

---

## 3. Phased Execution Roadmap

### [x] Phase 1 — Frontend API Extraction & Standalone Browser Preview (Zero Visual Changes)
- **Status:** Complete on branch `refactor/phase-1-api-decouple` (`784c4e3`, `e419202`).
- **Key decisions applied:**
  - JSDoc `@typedef` + `jsconfig.json` (`// @ts-check`) only on new `api/` and `telegram/` modules (no TypeScript added).
  - Gate `mockClient`, `PreviewRoleSwitcher`, and conditional stripping of `telegram-web-app.js` strictly on `VITE_PREVIEW_MOCK === 'true'` (works in both `VITE_PREVIEW_MOCK=true npm run dev` and static preview `VITE_PREVIEW_MOCK=true npm run build`).
  - Default `npm run build` strips mock/switcher completely and preserves the real Telegram script (`PROD_MOCK_CHECK=CLEAN`).
  - `server: { host: true, allowedHosts: true }` configured in `tutorspace-app/vite.config.js`.
- **Files:**
  - Add: `REFACTOR_PLAN.md`, `tutorspace-app/jsconfig.json`, `tutorspace-app/src/lib/api/{types.js,httpClient.js,mockClient.js,index.js}`, `tutorspace-app/src/lib/telegram/bridge.js`, `tutorspace-app/src/dev/PreviewRoleSwitcher.jsx`.
  - Edit: `tutorspace-app/src/lib/{backend.js,constants.js}`, `tutorspace-app/src/hooks/{useTelegram.js,telegramTheme.js,useTheme.jsx}`, `tutorspace-app/src/{App.jsx,main.jsx}`, `tutorspace-app/src/components/{RouteGuard.jsx,layout/BottomNav.jsx}`, `tutorspace-app/src/pages/{student/StudentFinance.jsx,teacher/TeacherFinance.jsx,teacher/TeacherGroups.jsx}`, `tutorspace-app/{vite.config.js,package.json,package-lock.json}`.
- **Verification:**
  - [x] `npm --prefix tutorspace-app run lint` (`0` errors on touched files; `39` pre-existing errors / `1` warning in untouched files).
  - [x] Default prod `npm --prefix tutorspace-app run build` + `grep` mock-absence check (`PROD_MOCK_CHECK=CLEAN`) + `telegram-web-app.js` preserved in `dist/index.html`.
  - [x] `VITE_PREVIEW_MOCK=true npm --prefix tutorspace-app run build` + `telegram-web-app.js` stripped + 4-role browser smoke test (`admin`, `teacher`, `student`, `parent`).

### [x] Phase 2A — Entrypoint Split, Baseline Tests & SQL Hardening
- **Status:** Complete on branch `refactor/phase-2a-backend-split-sql`.
- **Files:**
  - Add: `bot/api.js` (HTTP API only — zero bot polling, zero crons), `bot/Procfile`, `sql/migrations/11_security_and_integrity_hardening.sql` (parent RLS `center_id` scoping + `current_user_is_parent()`, `student_badges` `center_id` RLS, `SET search_path = public` + restricted `EXECUTE` on `SECURITY DEFINER` helpers, `group_payment_summary` `security_invoker = true` + `period_year`, `salary_payouts` `UNIQUE(center_id, teacher_id, period_month, period_year)`, `BIGINT` alignment, `payments.paid_amount`, `CHECK`/non-null guards, hardened RPCs `approve_p2p_payment`, `create_manual_student_with_enrollments`, `create_center_with_trial`), `scripts/check-migrations.sh`.
  - Edit: `bot/config.js` (`RUN_CRONS`/`RUN_API` default `false`, strict service key refusing anon fallback, `SUPERADMIN_TELEGRAM_ID`, `TIME_ZONE='Asia/Tashkent'`), `bot/worker.js` (single cron runner reusing `bot/db.js`, graceful drain), `bot/cron.js` (interval tracking + async `stop()` handle), `bot/index.js` (uses `config.*`, respects `RUN_API`/`RUN_CRONS`, graceful shutdown), `bot/bot.js` (optional non-polling notifier + `sendBotMessage`), `bot/package.json` (`api`/`bot`/`dev:api` scripts), `bot/railway.json` (`node api.js` + `/health`), `bot.env.example`, `sql/00_SUPABASE_SCHEMA.sql`, `sql/01_CENTER_SECURITY_RLS.sql`, `sql/02_SAAS_MULTITENANT.sql` (missing `DROP POLICY IF EXISTS` idempotency fixes caught by PG 16), `sql/migrations/manual_student_telegram_id_nullable.sql` (removed legacy policy resurrection), `sql/README.md`.
- **Verification:**
  - [x] `npm --prefix bot ci && npm --prefix bot test` (`25/25` baseline passing).
  - [x] `./scripts/check-migrations.sh` on disposable `postgres:16-alpine` (2 full passes, idempotent + all assertions passing).
  - [x] Fail-fast check without service key (`api.js` & `worker.js` exit `1`), standalone `node bot/api.js` (`GET /health` `200`, unauth `401`, clean `SIGTERM` exit `0`), and `node bot/worker.js` (`polling=false`, clean `SIGTERM` exit `0`).

### [x] Phase 2B — Service, Security, Billing & Cron Hardening + Expanded Test Suites
- **Status:** Complete on branch `refactor/phase-2b-backend-hardening`.
- **Deployment sync applied:** Updated `bot/services/adminService.js` `salary_payouts` `onConflict` to `'center_id,teacher_id,period_month,period_year'`, matching migration 11.
- **Extra DB bug caught by behavioral RLS test:** Fixed mutual RLS recursion between `groups_parent_read` and `group_members_parent_read` by adding `SECURITY DEFINER` helper `public.group_center_id(UUID)` (`SET search_path = public`) in `sql/migrations/11_security_and_integrity_hardening.sql`.
- **Files:**
  - Add: `bot/lib/time.js` (`Asia/Tashkent` helpers), `bot/tests/http-server.test.mjs`, `bot/tests/multi-tenant-security.test.mjs`, `bot/tests/billing-payroll-cron.test.mjs`.
  - Edit: `bot/server.js` (CORS, `try/catch` URL, byte limit/Content-Length `413` flush, body-after-route, timeouts, safe errors), `bot/auth.js`, `bot/rateLimiter.js`, `bot/validation.js`, `bot/helpers.js`, `bot/i18n.js`, `bot/db.js` (deactivated check, role + `center_id` on owner guards, remove dead dupes), `bot/lib/{parentScope,securityPolicies,salary}.js`, `bot/services/{admin,auth,billing,export,group,session,student,subscription,teacher,user}Service.js`, `bot/index.js` (fix `p2p_send_noproof_`, `set_role`, `join_teacher_`, `invite_`, `claim_`, `parent_`, `lang_`, `successful_payment`, HTML escaping, command regex anchors), `bot/cron.js` (fail-closed dedupe, `createNotificationClaimer`, `runPaymentAlerts`, `center_id` parent filter, 15m drift-safe check), `bot/crons/{autoBilling,generateSessions,hwDeadlineReminder,postLessonNotification,subscriptionReminder}.js`, `bot/tests/helpers/fakeSupabase.mjs` (`23505`/`22P02`, `maybeSingle` >1-row error, pre-limit `count`, `ignoreDuplicates`, `range()`, error injection, nested joins), `bot/tests/{security-fixes,permissions,integration-api}.test.mjs`, `sql/migrations/11_security_and_integrity_hardening.sql`, `scripts/check-migrations.sh` (behavioral cross-tenant RLS checks under `SET LOCAL ROLE authenticated`).
- **Verification:**
  - [x] `npm --prefix bot test` (`48/48` passing across 6 suites / 13 sub-suites, `fail 0`).
  - [x] `./scripts/check-migrations.sh` on disposable `postgres:16-alpine` (2 full idempotent passes + static + behavioral cross-tenant RLS assertions passing).
  - [x] Standalone `node bot/api.js` (`GET /health` `200`, unauth `401 AUTH_MISSING`, `polling=false`, `crons=false`, `SIGTERM` exit `0`) and `node bot/worker.js` (`polling=false`, `SIGTERM` exit `0`).


### [x] Phase 3A — Backend Contract Gaps
- **Status:** Complete on branch `refactor/phase-3a-backend-gaps` (`1fb3c6e`).
- Parent homework writes return `403 PARENT_HOMEWORK_READ_ONLY`.
- Salary transparency adds `earnedNow`, `pendingPotential`, and `unpaidInvoiceCount`.
- Sessions can remain `pending_review` until an explicit `done` confirmation.
- Payments support partial `record` and `void` with a reason.
- Subscription `access` is `active` | `grace` | `expired`; grace blocks adding teachers/groups with `402 SUBSCRIPTION_GRACE_READ_ONLY` while attendance, payments, and exports stay available.
- CSV export supports `payments`, `students`, and monthly `attendance`.
- Student `unlink` / `claim/conflict-check` return claim TTL and `{ conflict, reasons }` without requiring a raw `telegram_id`.
- `post_lesson_enabled` is stored on user settings and defaults OFF.

### [x] Phase 3B — Frontend Bug Fixes, Phase 3A Wiring & `uz`/`ru` Cleanup
- **Status:** Complete on branch `refactor/phase-3b-frontend-polish`. Stop before Phase 4.
- **Preservation:** M3 Expressive tokens, lavender daylight/night theme, spring animations, and existing layouts were kept. `bot/` and `sql/` were not modified.
- **Bug fixes:** admin payroll no longer sends a client `amount`; salary-rate validation and dynamic years; TelegramBridge instead of native `alert`/`confirm` on admin screens; finance record/void keeps `amount`; dashboard hero month is independent of the attendance month; unpaid rows are labeled as payments; GroupDetail unpaid count and invite loading; attendance midnight `00` and late-join skip; recurring session retry dedupe; student homework matched by `group_id`; parent `childrenError`, demo exit, and read-only homework; Modal scroll lock; BottomNav desktop resize; RouteGuard revalidation; scoped `ts_*` account cleanup.
- **Contracts wired:** `POST /api/payments/record` and `/void`; salary transparency; `pending_review` confirmation; three CSV exports including expired mode; unlink/conflict-check with `409 STUDENT_LINKED_OTHER_CENTER`; `post_lesson_enabled`; grace/expired banners and `402` handling; billing card/transaction fields hidden when omitted.
- **Preview:** `mockClient.js` and `PreviewRoleSwitcher.jsx` include an `active` / `grace` / `expired` toggle.
- **i18n:** `uz.js` / `ru.js` are 744/744 with matching placeholders. `currency.js` respects `lang`, treats `null`/`undefined` as `0`, and parent home balance no longer truncates at 390px. Asia/Tashkent date helpers format uz/ru labels without relying on missing ICU locale data.
- **Verification:**
  - [x] `npm --prefix tutorspace-app run lint` (`0` errors).
  - [x] Default prod `npm --prefix tutorspace-app run build` + `grep -R "PreviewRoleSwitcher\|VITE_PREVIEW_MOCK\|mockClient" tutorspace-app/dist/` empty.
  - [x] `VITE_PREVIEW_MOCK=true npm --prefix tutorspace-app run build` + 375×812 browser smoke across admin/teacher/student/parent, `uz`/`ru`, light/dark, and grace/expired, with `0` console/page errors.

### Phase 3 — Spec Diff, Surgical Bug Fixes & `uz`/`ru` Cleanup (Preserving UX)
- Original combined Phase 3 scope. Backend gaps landed in Phase 3A; frontend polish landed in Phase 3B. Remaining production Telegram/CORS hardening stays in Phase 4.

### Phase 4 — End-to-End Integration & Strict Telegram Production Guard
- **Files:**
  - `tutorspace-app/src/lib/api/httpClient.js`, `tutorspace-app/src/lib/telegram/bridge.js` (strict production guard: block missing/empty `initData` with localized Telegram-only screen; send `Authorization: tma <initData>`).
  - `bot/server.js` (strict `WEBAPP_ORIGIN` CORS in prod; no `localhost:5173` fallback when `NODE_ENV=production`).
  - Root `vercel.json` (sync `Cache-Control` headers from `tutorspace-app/vercel.json`), `scripts/run-local-stack.sh`, `START.bat`, `setup-bot.mjs`.
- **Verification:**
  - Default prod build served against local `node bot/api.js` (strict CORS + HMAC-signed test `initData` for all 4 roles) + verify missing `initData` shows localized Telegram-only screen with 0 unauthenticated writes.
  - `npm --prefix bot test` + clean migration check + manual Telegram Mini App smoke test via `cloudflared` tunnel (`bot/api.js` + `bot/worker.js` + bot runner running separately with no duplicate crons).

### Phase 4 Sign-Off (`refactor/phase-4-prod-readiness`)
- [x] `bot/services/botCommandService.js` (`buildParentStatsMessage`): scoped `attendance` strictly via `group_members` → `sessions` belonging to each child's resolved `center_id` (regression test added in `bot/tests/phase-3a-backend-gaps.test.mjs`).
- [x] `bot/services/groupService.js` (`handleStudentUnlink`): added compensating rollback restoring `users.telegram_id`, `username`, and `photo_url` if `student_claim_tokens` insert fails (regression test added in `bot/tests/phase-3a-backend-gaps.test.mjs`).
- [x] Fixed quiet-hours flakiness in `bot/tests/permissions.test.mjs` (`runAutoBilling` test uses fixed daytime `Asia/Tashkent` timestamp).
- [x] Audited `bot/auth.js` (strict HMAC-SHA256 `timingSafeEqual`, zero dev bypasses) and `bot/server.js` (no `localhost`/`127.0.0.1` CORS origins when `NODE_ENV=production`).
- [x] Audited deploy configs (`bot.env.example`, `vercel.json`, `bot/railway.json`, `package.json`, `bot/package.json`) and removed hardcoded `@tut0rspacebot` from `setup-bot.mjs`.
- [x] Verified: `npm --prefix bot test` (**56/56 pass**), `./scripts/check-migrations.sh` (**exit 0**, 2 idempotent passes + static + behavioral RLS checks), `npm --prefix tutorspace-app run lint` (**exit 0**), `npm --prefix tutorspace-app run build` (**exit 0**, `DIST_CHECK=CLEAN`).

### Production Rollout Checklist
1. **Apply SQL migrations (Supabase SQL Editor / `psql`) in order:**
   - `sql/migrations/11_security_and_integrity_hardening.sql`
   - `sql/migrations/12_phase3a_backend_gaps.sql`
2. **Required environment variables per service (see `bot.env.example`):**
   - **Shared (all 3 backend services):** `NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BOT_TOKEN`, `BOT_USERNAME`, `SUPERADMIN_TELEGRAM_ID`, `TIME_ZONE=Asia/Tashkent`.
   - **`api` service:** `PORT`, `API_PORT`, `WEBAPP_URL`, `WEBAPP_ORIGIN` (exact prod frontend origin, no trailing slash), `SUPABASE_JWT_SECRET`, `TELEGRAM_INIT_DATA_MAX_AGE_SECONDS=86400`, `SUPABASE_APP_JWT_TTL_SECONDS=3600`, `PAYMENT_CARD_NUMBER`, `PAYMENT_CARD_HOLDER`, `RUN_API=false`, `RUN_CRONS=false`.
   - **`bot` service:** `WEBAPP_URL`, `RUN_API=false`, `RUN_CRONS=false`.
   - **`worker` service:** `RUN_API=false`, `RUN_CRONS=false` (single replica only to prevent duplicate crons).
   - **Frontend (Vercel):** `VITE_API_URL` (prod `api` URL); **do NOT set `VITE_PREVIEW_MOCK`** in production.
3. **3-process backend startup commands (from `bot/`):**
   - API: `npm --prefix bot run api` (`node api.js`, healthcheck `GET /health`)
   - Bot: `npm --prefix bot run bot` (`node index.js`, polling only)
   - Worker: `npm --prefix bot run worker` (`node worker.js`, single cron runner)
4. **Merge order to `main`:**
   - Merge sequentially (or fast-forward directly from `refactor/phase-4-prod-readiness`, which already includes Phase 1 → 2A → 2B → 3A → 3B → 4):
     1. Apply SQL migrations `11` & `12` in Supabase **before** deploying backend.
     2. Deploy `api`, `bot`, and `worker` with env vars above.
     3. Deploy Vercel production frontend (`npm run build`, `VITE_PREVIEW_MOCK` unset).
     4. Run `node setup-bot.mjs` if bot commands/descriptions need refreshing.

