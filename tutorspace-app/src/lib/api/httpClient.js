// @ts-check
import { getTelegramInitData, isRealTelegram } from '../telegram/bridge.js'
import { AuthError, notifyAuthError } from './types.js'
import uz from '../../i18n/uz.js'
import ru from '../../i18n/ru.js'

function currentDict() {
  try {
    return localStorage.getItem('tutorspace_lang') === 'ru' ? ru : uz
  } catch {
    return uz
  }
}

/**
 * @typedef {import('./types.js').ApiClient} ApiClient
 */

const REQUEST_TIMEOUT_MS = 30_000

const rawBackendUrl = import.meta.env.VITE_BACKEND_URL
const backendUrl = rawBackendUrl ? rawBackendUrl.replace(/\/+$/, '') : ''

export const isHttpBackendConfigured = Boolean(backendUrl)

/**
 * @param {string} path
 * @param {Record<string, any>} [payload]
 * @returns {Promise<any>}
 */
async function requestBackend(path, payload = {}) {
  if (!isHttpBackendConfigured) {
    throw new Error('Backend URL is not configured (VITE_BACKEND_URL)')
  }

  const initData = getTelegramInitData()
  if (!initData) {
    const authErr = new AuthError('Telegram initData is unavailable — open via Telegram', {
      code: 'AUTH_MISSING',
      status: 401,
    })
    if (isRealTelegram()) {
      notifyAuthError(authErr)
    }
    throw authErr
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  /** @type {Record<string, string>} */
  const headers = { 'content-type': 'application/json' }
  try {
    const actAs = localStorage.getItem('ts_test_act_as')
    if (actAs && ['teacher', 'student', 'parent', 'referral'].includes(actAs)) {
      headers['X-Test-Act-As'] = actAs
    }
  } catch {
    // Ignore storage access errors.
  }

  let response
  try {
    response = await fetch(`${backendUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, initData }),
      signal: controller.signal,
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(currentDict().errors.timeout, { cause: error })
    }
    if (error instanceof Error && error.name === 'TypeError') {
      throw new Error(`${currentDict().errors.network} Backend: ${backendUrl}`, { cause: error })
    }
    throw error
  } finally {
    clearTimeout(timeoutId)
  }

  /** @type {any} */
  let data
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    try {
      data = await response.json()
    } catch {
      data = {}
    }
  } else {
    data = await response.json().catch(() => ({}))
  }

  if (response.status === 401) {
    const authErr = new AuthError(data?.error || 'Telegram session expired', {
      code: data?.code || 'AUTH_EXPIRED',
      status: 401,
    })
    notifyAuthError(authErr)
    throw authErr
  }
  if (response.status === 404) {
    const notFoundErr = /** @type {Error & { status?: number }} */ (
      new Error(currentDict().errors.backendOutdated)
    )
    notFoundErr.status = 404
    throw notFoundErr
  }
  if (!response.ok || data?.ok === false) {
    const err = /** @type {Error & { status?: number, code?: string }} */ (
      new Error(data?.error || currentDict().errors.requestFailed.replace('{status}', String(response.status)))
    )
    err.status = response.status
    if (data?.code) err.code = data.code
    throw err
  }

  return data
}

/** @type {ApiClient} */
export const httpClient = {
  isConfigured: isHttpBackendConfigured,
  isMockMode: false,

  fetchTrustedSession() {
    return requestBackend('/api/auth/session')
  },
  fetchTrustedUser() {
    return requestBackend('/api/auth/session')
  },
  saveTrustedRole(role, centerName) {
    return requestBackend('/api/auth/role', { role, centerName })
  },
  joinTrustedInvite(inviteToken) {
    return requestBackend('/api/auth/invite/join', { inviteToken })
  },
  joinStudentClaim(claimToken) {
    return requestBackend('/api/auth/student-claim/join', { claimToken })
  },
  joinTeacherInvite(token) {
    return requestBackend('/api/auth/teacher-invite/join', { token })
  },

  fetchTeacherDashboard(month, year) {
    return requestBackend('/api/teacher/dashboard', { month, year })
  },
  fetchTeacherGroups() {
    return requestBackend('/api/teacher/groups')
  },
  fetchTeacherPayments(filter = 'all') {
    return requestBackend('/api/teacher/payments', { filter })
  },
  fetchTeacherSchedule(weekStart, all = false) {
    return requestBackend('/api/teacher/schedule', { weekStart, all })
  },
  fetchTeacherAnalytics() {
    return requestBackend('/api/teacher/analytics', {})
  },
  fetchTeacherExport(type = 'payments') {
    return requestBackend('/api/teacher/export', { type })
  },

  createGroup({ name, subject, roomId, teacherId, color, billing_day, price_per_month }) {
    return requestBackend('/api/groups/create', {
      name,
      subject,
      roomId,
      teacherId,
      color,
      billing_day,
      price_per_month,
    })
  },
  deleteGroup(groupId) {
    return requestBackend('/api/groups/delete', { groupId })
  },
  updateGroup({ groupId, name, subject, telegram_group_link, color, billing_day, price_per_month, schedule_template, roomId, teacherId }) {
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
  },
  fetchGroupDetail(groupId) {
    return requestBackend('/api/groups/detail', { groupId })
  },
  fetchGroupHomework(groupId) {
    return requestBackend('/api/groups/homework', { groupId })
  },
  createHomework({ groupId, title, dueDate, description }) {
    return requestBackend('/api/groups/homework/create', { groupId, title, dueDate, description })
  },
  saveAttendance({ sessionId, studentId, present }) {
    return requestBackend('/api/groups/attendance', { sessionId, studentId, present })
  },
  deleteGroupHomework(homeworkId) {
    return requestBackend('/api/groups/homework/delete', { homeworkId })
  },

  createStudent({ name, contact, groupIds, monthlyRate }) {
    return requestBackend('/api/students/create', { name, contact, groupIds, monthlyRate })
  },
  removeStudent({ groupId, studentId }) {
    return requestBackend('/api/students/remove', { groupId, studentId })
  },
  updateStudentRate({ groupId, studentId, amount }) {
    return requestBackend('/api/students/rate', { groupId, studentId, amount })
  },

  createSession({ groupId, scheduledAt, durationMin }) {
    return requestBackend('/api/sessions/create', { groupId, scheduledAt, durationMin })
  },
  updateSessionStatus({ sessionId, status, notes }) {
    return requestBackend('/api/sessions/update', { sessionId, status, notes })
  },
  deleteSession(sessionId) {
    return requestBackend('/api/sessions/delete', { sessionId })
  },

  markPaymentPaid({ paymentId, method, note }) {
    return requestBackend('/api/payments/mark-paid', { paymentId, method, note })
  },
  recordPayment({ paymentId, amount, method, note }) {
    const payload = { paymentId, method, note }
    if (amount !== undefined && amount !== null && amount !== '') payload.amount = amount
    return requestBackend('/api/payments/record', payload)
  },
  voidPayment({ paymentId, reason }) {
    return requestBackend('/api/payments/void', { paymentId, reason })
  },
  createPayment({ studentId, groupId, teacherId, amount, month, year }) {
    return requestBackend('/api/payments/create', { studentId, groupId, teacherId, amount, month, year })
  },
  unlinkStudent({ studentId }) {
    return requestBackend('/api/students/unlink', { studentId })
  },
  checkStudentClaimConflict({ studentId, telegramId }) {
    const payload = { studentId }
    if (telegramId !== undefined && telegramId !== null && telegramId !== '') payload.telegramId = telegramId
    return requestBackend('/api/students/claim/conflict-check', payload)
  },

  fetchStudentDashboard(studentId) {
    return requestBackend('/api/student/dashboard', { studentId })
  },
  fetchStudentGroups(studentId) {
    return requestBackend('/api/student/groups', { studentId })
  },
  fetchStudentPayments(studentId) {
    return requestBackend('/api/student/payments', { studentId })
  },
  fetchStudentSchedule(weekStart, studentId, all = false) {
    return requestBackend('/api/student/schedule', { weekStart, studentId, all })
  },
  fetchStudentHomework(studentId) {
    return requestBackend('/api/student/homework', { studentId })
  },
  fetchParentChildren() {
    return requestBackend('/api/parent/children')
  },
  createParentInvite(studentId) {
    return requestBackend('/api/parent/invites/create', studentId ? { studentId } : {})
  },
  markHomeworkDone({ submissionId, done }) {
    return requestBackend('/api/student/homework/done', { submissionId, done })
  },

  fetchGroupDayAttendance({ groupId, date, startDate, endDate }) {
    const safeDate = date || startDate || new Date()
    return requestBackend('/api/groups/day-attendance', {
      groupId,
      date: safeDate instanceof Date ? safeDate.toISOString() : safeDate,
      startDate: startDate ? (startDate instanceof Date ? startDate.toISOString() : startDate) : undefined,
      endDate: endDate ? (endDate instanceof Date ? endDate.toISOString() : endDate) : undefined,
    })
  },
  fetchGroupMonthlyStats(groupId) {
    return requestBackend('/api/groups/monthly-stats', { groupId })
  },

  updateUserSettings(payload) {
    return requestBackend('/api/user/settings', payload)
  },
  deleteUserAccount({ transferOwnerId, confirmDeleteCenter } = {}) {
    return requestBackend('/api/user/delete', { transferOwnerId, confirmDeleteCenter })
  },

  remindDebtors(params = {}) {
    return requestBackend('/api/teacher/remind-debtors', params)
  },
  remindStudent(paymentId) {
    return requestBackend('/api/teacher/remind-student', { paymentId })
  },

  fetchAdminDashboard(month, year) {
    return requestBackend('/api/admin/dashboard', { month, year })
  },
  fetchAdminTeachers() {
    return requestBackend('/api/admin/teachers')
  },
  updateAdminTeacher({ teacherId, salary_type, salary_rate }) {
    return requestBackend('/api/admin/teachers/update', { teacherId, salary_type, salary_rate })
  },
  createAdminTeacherInvite({ salary_type, salary_rate }) {
    return requestBackend('/api/admin/teachers/invite', { salary_type, salary_rate })
  },
  fetchAdminRooms() {
    return requestBackend('/api/admin/rooms')
  },
  createAdminRoom({ name, capacity, color }) {
    return requestBackend('/api/admin/rooms/create', { name, capacity, color })
  },
  deleteAdminRoom(roomId) {
    return requestBackend('/api/admin/rooms/delete', { roomId })
  },
  fetchAdminPayroll(month, year) {
    return requestBackend('/api/admin/payroll', { month, year })
  },
  markAdminSalaryPaid({ teacherId, month, year, amount }) {
    return requestBackend('/api/admin/payroll/mark-paid', { teacherId, month, year, amount })
  },

  fetchTeacherSalary(month, year) {
    return requestBackend('/api/teacher/my-salary', { month, year })
  },

  fetchBillingStatus() {
    return requestBackend('/api/billing/status')
  },
  createBillingOrder({ planId }) {
    return requestBackend('/api/billing/create-order', { planId })
  },
  submitBillingPayment({ orderId, note }) {
    return requestBackend('/api/billing/submit-payment', { orderId, note })
  },
  cancelBillingOrder(orderId) {
    return requestBackend('/api/billing/cancel-order', { orderId })
  },
  toggleAutoRenew(autoRenew) {
    return requestBackend('/api/billing/auto-renew', { autoRenew })
  },

  fetchTestLabStatus() {
    return requestBackend('/api/dev/test-lab/status')
  },
  testLabConsumeLink({ profile, startParam }) {
    return requestBackend('/api/dev/test-lab/consume-link', { profile, startParam })
  },
  testLabReset({ profile = 'all' } = {}) {
    return requestBackend('/api/dev/test-lab/reset', { profile })
  },
}
