// @ts-check
import { httpClient, isHttpBackendConfigured } from './httpClient.js'

/**
 * @typedef {import('./types.js').ApiClient} ApiClient
 */

/** @type {Promise<ApiClient> | null} */
let mockClientPromise = null

/**
 * Resolves the active ApiClient. When preview mock mode is enabled at build time,
 * dynamically loads the mock implementation; otherwise returns httpClient directly.
 * Default production builds dead-code-eliminate the mock branch completely.
 * @returns {Promise<ApiClient>}
 */
async function resolveClient() {
  if (import.meta.env.VITE_PREVIEW_MOCK === 'true') {
    if (!mockClientPromise) {
      mockClientPromise = import('./mockClient.js').then((mod) => mod.mockClient)
    }
    return mockClientPromise
  }
  return httpClient
}

/**
 * @returns {Promise<void>}
 */
export async function resetPreviewData() {
  if (import.meta.env.VITE_PREVIEW_MOCK === 'true') {
    const mod = await import('./mockClient.js')
    mod.resetMockStore()
  }
}

export const isApiConfigured = import.meta.env.VITE_PREVIEW_MOCK === 'true'
  ? true
  : isHttpBackendConfigured

/** @type {ApiClient} */
export const apiClient = {
  isConfigured: isApiConfigured,
  isMockMode: import.meta.env.VITE_PREVIEW_MOCK === 'true',

  fetchTrustedSession: async () => (await resolveClient()).fetchTrustedSession(),
  fetchTrustedUser: async () => (await resolveClient()).fetchTrustedUser(),
  saveTrustedRole: async (role, centerName) => (await resolveClient()).saveTrustedRole(role, centerName),
  joinTrustedInvite: async (inviteToken) => (await resolveClient()).joinTrustedInvite(inviteToken),
  joinStudentClaim: async (claimToken) => (await resolveClient()).joinStudentClaim(claimToken),
  joinTeacherInvite: async (token) => (await resolveClient()).joinTeacherInvite(token),

  fetchTeacherDashboard: async (month, year) => (await resolveClient()).fetchTeacherDashboard(month, year),
  fetchTeacherGroups: async () => (await resolveClient()).fetchTeacherGroups(),
  fetchTeacherPayments: async (filter) => (await resolveClient()).fetchTeacherPayments(filter),
  fetchTeacherSchedule: async (weekStart, all) => (await resolveClient()).fetchTeacherSchedule(weekStart, all),
  fetchTeacherAnalytics: async () => (await resolveClient()).fetchTeacherAnalytics(),
  fetchTeacherExport: async (type) => (await resolveClient()).fetchTeacherExport(type),

  createGroup: async (params) => (await resolveClient()).createGroup(params),
  deleteGroup: async (groupId) => (await resolveClient()).deleteGroup(groupId),
  updateGroup: async (params) => (await resolveClient()).updateGroup(params),
  fetchGroupDetail: async (groupId) => (await resolveClient()).fetchGroupDetail(groupId),
  fetchGroupHomework: async (groupId) => (await resolveClient()).fetchGroupHomework(groupId),
  createHomework: async (params) => (await resolveClient()).createHomework(params),
  saveAttendance: async (params) => (await resolveClient()).saveAttendance(params),
  deleteGroupHomework: async (homeworkId) => (await resolveClient()).deleteGroupHomework(homeworkId),

  createStudent: async (params) => (await resolveClient()).createStudent(params),
  removeStudent: async (params) => (await resolveClient()).removeStudent(params),
  updateStudentRate: async (params) => (await resolveClient()).updateStudentRate(params),

  createSession: async (params) => (await resolveClient()).createSession(params),
  updateSessionStatus: async (params) => (await resolveClient()).updateSessionStatus(params),
  deleteSession: async (sessionId) => (await resolveClient()).deleteSession(sessionId),

  markPaymentPaid: async (params) => (await resolveClient()).markPaymentPaid(params),
  recordPayment: async (params) => (await resolveClient()).recordPayment(params),
  voidPayment: async (params) => (await resolveClient()).voidPayment(params),
  createPayment: async (params) => (await resolveClient()).createPayment(params),
  unlinkStudent: async (params) => (await resolveClient()).unlinkStudent(params),
  checkStudentClaimConflict: async (params) => (await resolveClient()).checkStudentClaimConflict(params),

  fetchStudentDashboard: async (studentId) => (await resolveClient()).fetchStudentDashboard(studentId),
  fetchStudentGroups: async (studentId) => (await resolveClient()).fetchStudentGroups(studentId),
  fetchStudentPayments: async (studentId) => (await resolveClient()).fetchStudentPayments(studentId),
  fetchStudentSchedule: async (weekStart, studentId, all) => (await resolveClient()).fetchStudentSchedule(weekStart, studentId, all),
  fetchStudentHomework: async (studentId) => (await resolveClient()).fetchStudentHomework(studentId),
  fetchParentChildren: async () => (await resolveClient()).fetchParentChildren(),
  createParentInvite: async (studentId) => (await resolveClient()).createParentInvite(studentId),
  markHomeworkDone: async (params) => (await resolveClient()).markHomeworkDone(params),

  fetchGroupDayAttendance: async (params) => (await resolveClient()).fetchGroupDayAttendance(params),
  fetchGroupMonthlyStats: async (groupId) => (await resolveClient()).fetchGroupMonthlyStats(groupId),

  updateUserSettings: async (payload) => (await resolveClient()).updateUserSettings(payload),
  deleteUserAccount: async (params) => (await resolveClient()).deleteUserAccount(params),

  remindDebtors: async (params) => (await resolveClient()).remindDebtors(params),
  remindStudent: async (paymentId) => (await resolveClient()).remindStudent(paymentId),

  fetchAdminDashboard: async (month, year) => (await resolveClient()).fetchAdminDashboard(month, year),
  fetchAdminTeachers: async () => (await resolveClient()).fetchAdminTeachers(),
  updateAdminTeacher: async (params) => (await resolveClient()).updateAdminTeacher(params),
  createAdminTeacherInvite: async (params) => (await resolveClient()).createAdminTeacherInvite(params),
  fetchAdminRooms: async () => (await resolveClient()).fetchAdminRooms(),
  createAdminRoom: async (params) => (await resolveClient()).createAdminRoom(params),
  deleteAdminRoom: async (roomId) => (await resolveClient()).deleteAdminRoom(roomId),
  fetchAdminPayroll: async (month, year) => (await resolveClient()).fetchAdminPayroll(month, year),
  markAdminSalaryPaid: async (params) => (await resolveClient()).markAdminSalaryPaid(params),

  fetchTeacherSalary: async (month, year) => (await resolveClient()).fetchTeacherSalary(month, year),

  fetchBillingStatus: async () => (await resolveClient()).fetchBillingStatus(),
  createBillingOrder: async (params) => (await resolveClient()).createBillingOrder(params),
  submitBillingPayment: async (params) => (await resolveClient()).submitBillingPayment(params),
  cancelBillingOrder: async (orderId) => (await resolveClient()).cancelBillingOrder(orderId),
  toggleAutoRenew: async (autoRenew) => (await resolveClient()).toggleAutoRenew(autoRenew),
}

export { AuthError, onAuthError } from './types.js'
