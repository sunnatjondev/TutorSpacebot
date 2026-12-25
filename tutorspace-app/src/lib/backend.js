// ─── TutorSpace Backend API Client ─────────────────────────
// All data flows through the Railway backend.
// The backend verifies Telegram initData and talks to Supabase
// using service_role key — no direct Supabase access from frontend.

const rawBackendUrl = import.meta.env.VITE_BACKEND_URL
const backendUrl = rawBackendUrl ? rawBackendUrl.replace(/\/+$/, '') : ''

export const isBackendConfigured = Boolean(backendUrl)

export class AuthError extends Error {
  constructor(message, { code = 'AUTH_EXPIRED', status = 401 } = {}) {
    super(message)
    this.name = 'AuthError'
    this.code = code
    this.status = status
  }
}

const authErrorListeners = new Set()

export function onAuthError(listener) {
  authErrorListeners.add(listener)
  return () => authErrorListeners.delete(listener)
}

function notifyAuthError(error) {
  authErrorListeners.forEach((listener) => {
    try {
      listener(error)
    } catch (listenerErr) {
      console.error('[AuthError listener]', listenerErr)
    }
  })
}

export function getTelegramInitData() {
  return window?.Telegram?.WebApp?.initData || ''
}

async function requestBackend(path, payload = {}) {
  if (!isBackendConfigured) {
    throw new Error('Backend URL is not configured (VITE_BACKEND_URL)')
  }

  const initData = getTelegramInitData()
  if (!initData) {
    const authErr = new AuthError('Telegram initData is unavailable — open via Telegram', {
      code: 'AUTH_MISSING',
      status: 401,
    })
    if (window?.Telegram?.WebApp) {
      notifyAuthError(authErr)
    }
    throw authErr
  }

  let response
  try {
    response = await fetch(`${backendUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...payload, initData }),
    })
  } catch (error) {
    if (error.name === 'TypeError') {
      throw new Error(`Tarmoq xatosi yoki server ishlamayapti (Network Error). Backend: ${backendUrl}`, { cause: error })
    }
    throw error
  }

  const data = await response.json().catch(() => ({}))
  if (response.status === 401) {
    const authErr = new AuthError(data.error || 'Telegram session expired', {
      code: data.code || 'AUTH_EXPIRED',
      status: 401,
    })
    notifyAuthError(authErr)
    throw authErr
  }
  if (response.status === 404) {
    const notFoundErr = new Error("Backend yangilanmagan. TutorSpacebackend ni deploy qiling va qayta urinib ko'ring.")
    notFoundErr.status = 404
    throw notFoundErr
  }
  if (!response.ok || data.ok === false) {
    const err = new Error(data.error || `Backend request failed (${response.status})`)
    err.status = response.status
    if (data.code) err.code = data.code
    throw err
  }

  return data
}

// ─── Auth ──────────────────────────────────────────────────

export async function fetchTrustedSession() {
  return requestBackend('/api/auth/session')
}

export function fetchTrustedUser() {
  return fetchTrustedSession()
}

export async function saveTrustedRole(role, centerName) {
  return requestBackend('/api/auth/role', { role, centerName })
}

export async function joinTrustedInvite(inviteToken) {
  return requestBackend('/api/auth/invite/join', { inviteToken })
}

export async function joinStudentClaim(claimToken) {
  return requestBackend('/api/auth/student-claim/join', { claimToken })
}

// ─── Teacher API ───────────────────────────────────────────

export function fetchTeacherDashboard(month, year) {
  return requestBackend('/api/teacher/dashboard', { month, year })
}

export function fetchTeacherGroups() {
  return requestBackend('/api/teacher/groups')
}

export function fetchTeacherPayments(filter = 'all') {
  return requestBackend('/api/teacher/payments', { filter })
}

export function fetchTeacherSchedule(weekStart, all = false) {
  return requestBackend('/api/teacher/schedule', { weekStart, all })
}

export function fetchTeacherAnalytics() {
  return requestBackend('/api/teacher/analytics', {})
}

export function fetchTeacherExport(type = 'payments') {
  return requestBackend('/api/teacher/export', { type })
}

// ─── Group Management ─────────────────────────────────────

export function createGroup({ name, subject, roomId, teacherId, color, billing_day, price_per_month }) {
  return requestBackend('/api/groups/create', {
    name,
    subject,
    roomId,
    teacherId,
    color,
    billing_day,
    price_per_month,
  })
}

export function deleteGroup(groupId) {
  return requestBackend('/api/groups/delete', { groupId })
}

export function updateGroup({ groupId, name, subject, telegram_group_link, color, billing_day, price_per_month, schedule_template, roomId, teacherId }) {
  return requestBackend('/api/groups/update', {
    groupId,
    name,
    subject,
    telegram_group_link,
    color,
    billing_day,
    price_per_month,
    schedule_template,
    roomId,
    teacherId,
  })
}

export function fetchGroupDetail(groupId) {
  return requestBackend('/api/groups/detail', { groupId })
}

export function fetchGroupHomework(groupId) {
  return requestBackend('/api/groups/homework', { groupId })
}

export function createHomework({ groupId, title, dueDate, description }) {
  return requestBackend('/api/groups/homework/create', { groupId, title, dueDate, description })
}

export function saveAttendance({ sessionId, studentId, present }) {
  return requestBackend('/api/groups/attendance', { sessionId, studentId, present })
}

export function deleteGroupHomework(homeworkId) {
  return requestBackend('/api/groups/homework/delete', { homeworkId })
}

// ─── Student Management ───────────────────────────────────

export function createStudent({ name, contact, groupIds, monthlyRate }) {
  return requestBackend('/api/students/create', { name, contact, groupIds, monthlyRate })
}

export function removeStudent({ groupId, studentId }) {
  return requestBackend('/api/students/remove', { groupId, studentId })
}

export function updateStudentRate({ groupId, studentId, amount }) {
  return requestBackend('/api/students/rate', { groupId, studentId, amount })
}

// ─── Sessions ─────────────────────────────────────────────

export function createSession({ groupId, scheduledAt, durationMin }) {
  return requestBackend('/api/sessions/create', { groupId, scheduledAt, durationMin })
}

export function updateSessionStatus({ sessionId, status, notes }) {
  return requestBackend('/api/sessions/update', { sessionId, status, notes })
}

export function deleteSession(sessionId) {
  return requestBackend('/api/sessions/delete', { sessionId })
}

// ─── Payments ─────────────────────────────────────────────

export function markPaymentPaid({ paymentId, method, note }) {
  return requestBackend('/api/payments/mark-paid', { paymentId, method, note })
}

export function createPayment({ studentId, groupId, teacherId, amount, month, year }) {
  return requestBackend('/api/payments/create', { studentId, groupId, teacherId, amount, month, year })
}

// ─── Student-side API ─────────────────────────────────────

export function fetchStudentDashboard(studentId) {
  return requestBackend('/api/student/dashboard', { studentId })
}

export function fetchStudentGroups(studentId) {
  return requestBackend('/api/student/groups', { studentId })
}

export function fetchStudentPayments(studentId) {
  return requestBackend('/api/student/payments', { studentId })
}

export function fetchStudentSchedule(weekStart, studentId, all = false) {
  return requestBackend('/api/student/schedule', { weekStart, studentId, all })
}

export function fetchStudentHomework(studentId) {
  return requestBackend('/api/student/homework', { studentId })
}

export function fetchParentChildren() {
  return requestBackend('/api/parent/children')
}

export function createParentInvite(studentId) {
  return requestBackend('/api/parent/invites/create', studentId ? { studentId } : {})
}


export function markHomeworkDone({ submissionId, done }) {
  return requestBackend('/api/student/homework/done', { submissionId, done })
}

// ─── Group Attendance Queries ─────────────────────────────

export function fetchGroupDayAttendance({ groupId, date, startDate, endDate }) {
  const safeDate = date || startDate || new Date()
  return requestBackend('/api/groups/day-attendance', {
    groupId,
    date: safeDate instanceof Date ? safeDate.toISOString() : safeDate,
    startDate: startDate ? (startDate instanceof Date ? startDate.toISOString() : startDate) : undefined,
    endDate: endDate ? (endDate instanceof Date ? endDate.toISOString() : endDate) : undefined,
  })
}

export function fetchGroupMonthlyStats(groupId) {
  return requestBackend('/api/groups/monthly-stats', { groupId })
}

// ─── User Settings ────────────────────────────────────────

export function updateUserSettings(payload) {
  return requestBackend('/api/user/settings', payload)
}

export function deleteUserAccount({ transferOwnerId, confirmDeleteCenter } = {}) {
  return requestBackend('/api/user/delete', { transferOwnerId, confirmDeleteCenter })
}

export function remindDebtors(params = {}) {
  return requestBackend('/api/teacher/remind-debtors', params)
}

export function remindStudent(paymentId) {
  return requestBackend('/api/teacher/remind-student', { paymentId })
}

// ─── Center Admin API ──────────────────────────────────────

export function fetchAdminDashboard(month, year) {
  return requestBackend('/api/admin/dashboard', { month, year })
}

export function fetchAdminTeachers() {
  return requestBackend('/api/admin/teachers')
}

export function updateAdminTeacher({ teacherId, salary_type, salary_rate }) {
  return requestBackend('/api/admin/teachers/update', { teacherId, salary_type, salary_rate })
}

export function createAdminTeacherInvite({ salary_type, salary_rate }) {
  return requestBackend('/api/admin/teachers/invite', { salary_type, salary_rate })
}

export function fetchAdminRooms() {
  return requestBackend('/api/admin/rooms')
}

export function createAdminRoom({ name, capacity, color }) {
  return requestBackend('/api/admin/rooms/create', { name, capacity, color })
}

export function deleteAdminRoom(roomId) {
  return requestBackend('/api/admin/rooms/delete', { roomId })
}

export function fetchAdminPayroll(month, year) {
  return requestBackend('/api/admin/payroll', { month, year })
}

export function markAdminSalaryPaid({ teacherId, month, year, amount }) {
  return requestBackend('/api/admin/payroll/mark-paid', { teacherId, month, year, amount })
}

export function joinTeacherInvite(token) {
  return requestBackend('/api/auth/teacher-invite/join', { token })
}

// ─── Teacher Salary API ───────────────────────────────────

export function fetchTeacherSalary(month, year) {
  return requestBackend('/api/teacher/my-salary', { month, year })
}

// ─── Multi-Tenant SaaS Billing API ────────────────────────

export function fetchBillingStatus() {
  return requestBackend('/api/billing/status')
}

export function createBillingOrder({ planId }) {
  return requestBackend('/api/billing/create-order', { planId })
}

export function submitBillingPayment({ orderId, note }) {
  return requestBackend('/api/billing/submit-payment', { orderId, note })
}

export function cancelBillingOrder(orderId) {
  return requestBackend('/api/billing/cancel-order', { orderId })
}

export function toggleAutoRenew(autoRenew) {
  return requestBackend('/api/billing/auto-renew', { autoRenew })
}

