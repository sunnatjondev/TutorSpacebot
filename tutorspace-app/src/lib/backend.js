// ─── TutorSpace Backend API Facade ─────────────────────────
// Delegates to src/lib/api/index.js (httpClient by default, or
// mockClient strictly when VITE_PREVIEW_MOCK === 'true').
// Kept as a stable facade so existing hooks and pages remain unchanged.

import { apiClient, isApiConfigured, AuthError, onAuthError } from './api/index.js'
import { getTelegramInitData } from './telegram/bridge.js'

export const isBackendConfigured = isApiConfigured
export { AuthError, onAuthError, getTelegramInitData }

// ─── Auth ──────────────────────────────────────────────────

export function fetchTrustedSession() {
  return apiClient.fetchTrustedSession()
}

export function fetchTrustedUser() {
  return apiClient.fetchTrustedUser()
}

export function saveTrustedRole(role, centerName) {
  return apiClient.saveTrustedRole(role, centerName)
}

export function joinTrustedInvite(inviteToken) {
  return apiClient.joinTrustedInvite(inviteToken)
}

export function joinStudentClaim(claimToken) {
  return apiClient.joinStudentClaim(claimToken)
}

export function joinTeacherInvite(token) {
  return apiClient.joinTeacherInvite(token)
}

// ─── Teacher API ───────────────────────────────────────────

export function fetchTeacherDashboard(month, year) {
  return apiClient.fetchTeacherDashboard(month, year)
}

export function fetchTeacherGroups() {
  return apiClient.fetchTeacherGroups()
}

export function fetchTeacherPayments(filter = 'all') {
  return apiClient.fetchTeacherPayments(filter)
}

export function fetchTeacherSchedule(weekStart, all = false) {
  return apiClient.fetchTeacherSchedule(weekStart, all)
}

export function fetchTeacherAnalytics() {
  return apiClient.fetchTeacherAnalytics()
}

export function fetchTeacherExport(type = 'payments') {
  return apiClient.fetchTeacherExport(type)
}

// ─── Group Management ─────────────────────────────────────

export function createGroup(params) {
  return apiClient.createGroup(params)
}

export function deleteGroup(groupId) {
  return apiClient.deleteGroup(groupId)
}

export function updateGroup(params) {
  return apiClient.updateGroup(params)
}

export function fetchGroupDetail(groupId) {
  return apiClient.fetchGroupDetail(groupId)
}

export function fetchGroupHomework(groupId) {
  return apiClient.fetchGroupHomework(groupId)
}

export function createHomework(params) {
  return apiClient.createHomework(params)
}

export function saveAttendance(params) {
  return apiClient.saveAttendance(params)
}

export function deleteGroupHomework(homeworkId) {
  return apiClient.deleteGroupHomework(homeworkId)
}

// ─── Student Management ───────────────────────────────────

export function createStudent(params) {
  return apiClient.createStudent(params)
}

export function removeStudent(params) {
  return apiClient.removeStudent(params)
}

export function updateStudentRate(params) {
  return apiClient.updateStudentRate(params)
}

// ─── Sessions ─────────────────────────────────────────────

export function createSession(params) {
  return apiClient.createSession(params)
}

export function updateSessionStatus(params) {
  return apiClient.updateSessionStatus(params)
}

export function deleteSession(sessionId) {
  return apiClient.deleteSession(sessionId)
}

// ─── Payments ─────────────────────────────────────────────

export function markPaymentPaid(params) {
  return apiClient.markPaymentPaid(params)
}

export function recordPayment(params) {
  return apiClient.recordPayment(params)
}

export function voidPayment(params) {
  return apiClient.voidPayment(params)
}

export function createPayment(params) {
  return apiClient.createPayment(params)
}

export function unlinkStudent(params) {
  return apiClient.unlinkStudent(params)
}

export function checkStudentClaimConflict(params) {
  return apiClient.checkStudentClaimConflict(params)
}

// ─── Student-side API ─────────────────────────────────────

export function fetchStudentDashboard(studentId) {
  return apiClient.fetchStudentDashboard(studentId)
}

export function fetchStudentGroups(studentId) {
  return apiClient.fetchStudentGroups(studentId)
}

export function fetchStudentPayments(studentId) {
  return apiClient.fetchStudentPayments(studentId)
}

export function fetchStudentSchedule(weekStart, studentId, all = false) {
  return apiClient.fetchStudentSchedule(weekStart, studentId, all)
}

export function fetchStudentHomework(studentId) {
  return apiClient.fetchStudentHomework(studentId)
}

export function fetchParentChildren() {
  return apiClient.fetchParentChildren()
}

export function createParentInvite(studentId) {
  return apiClient.createParentInvite(studentId)
}

export function markHomeworkDone(params) {
  return apiClient.markHomeworkDone(params)
}

// ─── Group Attendance Queries ─────────────────────────────

export function fetchGroupDayAttendance(params) {
  return apiClient.fetchGroupDayAttendance(params)
}

export function fetchGroupMonthlyStats(groupId) {
  return apiClient.fetchGroupMonthlyStats(groupId)
}

// ─── User Settings ────────────────────────────────────────

export function updateUserSettings(payload) {
  return apiClient.updateUserSettings(payload)
}

export function deleteUserAccount(params = {}) {
  return apiClient.deleteUserAccount(params)
}

export function remindDebtors(params = {}) {
  return apiClient.remindDebtors(params)
}

export function remindStudent(paymentId) {
  return apiClient.remindStudent(paymentId)
}

// ─── Center Admin API ──────────────────────────────────────

export function fetchAdminDashboard(month, year) {
  return apiClient.fetchAdminDashboard(month, year)
}

export function fetchAdminTeachers() {
  return apiClient.fetchAdminTeachers()
}

export function updateAdminTeacher(params) {
  return apiClient.updateAdminTeacher(params)
}

export function createAdminTeacherInvite(params) {
  return apiClient.createAdminTeacherInvite(params)
}

export function fetchAdminRooms() {
  return apiClient.fetchAdminRooms()
}

export function createAdminRoom(params) {
  return apiClient.createAdminRoom(params)
}

export function deleteAdminRoom(roomId) {
  return apiClient.deleteAdminRoom(roomId)
}

export function fetchAdminPayroll(month, year) {
  return apiClient.fetchAdminPayroll(month, year)
}

export function markAdminSalaryPaid(params) {
  return apiClient.markAdminSalaryPaid(params)
}

// ─── Teacher Salary API ───────────────────────────────────

export function fetchTeacherSalary(month, year) {
  return apiClient.fetchTeacherSalary(month, year)
}

// ─── Multi-Tenant SaaS Billing API ────────────────────────

export function fetchBillingStatus() {
  return apiClient.fetchBillingStatus()
}

export function createBillingOrder(params) {
  return apiClient.createBillingOrder(params)
}

export function submitBillingPayment(params) {
  return apiClient.submitBillingPayment(params)
}

export function cancelBillingOrder(orderId) {
  return apiClient.cancelBillingOrder(orderId)
}

export function toggleAutoRenew(autoRenew) {
  return apiClient.toggleAutoRenew(autoRenew)
}

// ─── Superadmin-only Test Lab API ─────────────────────────

export function fetchTestLabStatus() {
  return apiClient.fetchTestLabStatus?.() ?? Promise.resolve({ ok: false, profiles: [] })
}

export function testLabConsumeLink(params) {
  return apiClient.testLabConsumeLink?.(params) ?? Promise.reject(new Error('Test Lab unavailable in mock mode'))
}

export function testLabReset(params) {
  return apiClient.testLabReset?.(params) ?? Promise.resolve({ ok: true, removedTelegramIds: [] })
}
