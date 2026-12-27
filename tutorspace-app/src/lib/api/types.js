// @ts-check

/**
 * @typedef {'admin' | 'teacher' | 'student' | 'parent'} UserRole
 */

/**
 * @typedef {Object} AuthErrorOptions
 * @property {string} [code]
 * @property {number} [status]
 */

export class AuthError extends Error {
  /**
   * @param {string} message
   * @param {AuthErrorOptions} [options]
   */
  constructor(message, { code = 'AUTH_EXPIRED', status = 401 } = {}) {
    super(message)
    this.name = 'AuthError'
    this.code = code
    this.status = status
  }
}

/** @typedef {(error: AuthError) => void} AuthErrorListener */

/** @type {Set<AuthErrorListener>} */
const authErrorListeners = new Set()

/**
 * Subscribe to global 401 / auth failures across active ApiClient implementations.
 * @param {AuthErrorListener} listener
 * @returns {() => boolean}
 */
export function onAuthError(listener) {
  authErrorListeners.add(listener)
  return () => authErrorListeners.delete(listener)
}

/**
 * Notify all registered auth error listeners.
 * @param {AuthError} error
 */
export function notifyAuthError(error) {
  authErrorListeners.forEach((listener) => {
    try {
      listener(error)
    } catch (listenerErr) {
      console.error('[AuthError listener]', listenerErr)
    }
  })
}

/**
 * @typedef {Object} ApiClient
 * @property {boolean} isConfigured
 * @property {boolean} isMockMode
 * @property {() => Promise<any>} fetchTrustedSession
 * @property {() => Promise<any>} fetchTrustedUser
 * @property {(role: string, centerName?: string) => Promise<any>} saveTrustedRole
 * @property {(inviteToken: string) => Promise<any>} joinTrustedInvite
 * @property {(claimToken: string) => Promise<any>} joinStudentClaim
 * @property {(token: string) => Promise<any>} joinTeacherInvite
 * @property {(month?: number, year?: number) => Promise<any>} fetchTeacherDashboard
 * @property {() => Promise<any>} fetchTeacherGroups
 * @property {(filter?: string) => Promise<any>} fetchTeacherPayments
 * @property {(weekStart?: string, all?: boolean) => Promise<any>} fetchTeacherSchedule
 * @property {() => Promise<any>} fetchTeacherAnalytics
 * @property {(type?: string) => Promise<any>} fetchTeacherExport
 * @property {(params: { name: string, subject?: string, roomId?: string | null, teacherId?: string | null, color?: string, billing_day?: number, price_per_month?: number }) => Promise<any>} createGroup
 * @property {(groupId: string) => Promise<any>} deleteGroup
 * @property {(params: { groupId: string, name?: string, subject?: string, telegram_group_link?: string, color?: string, billing_day?: number, price_per_month?: number, schedule_template?: any, roomId?: string | null, teacherId?: string | null }) => Promise<any>} updateGroup
 * @property {(groupId: string) => Promise<any>} fetchGroupDetail
 * @property {(groupId: string) => Promise<any>} fetchGroupHomework
 * @property {(params: { groupId: string, title: string, dueDate?: string | null, description?: string }) => Promise<any>} createHomework
 * @property {(params: { sessionId: string, studentId: string, present: boolean }) => Promise<any>} saveAttendance
 * @property {(homeworkId: string) => Promise<any>} deleteGroupHomework
 * @property {(params: { name: string, contact?: string, groupIds: string[], monthlyRate?: number | string }) => Promise<any>} createStudent
 * @property {(params: { groupId: string, studentId: string }) => Promise<any>} removeStudent
 * @property {(params: { groupId: string, studentId: string, amount: number }) => Promise<any>} updateStudentRate
 * @property {(params: { groupId: string, scheduledAt: string, durationMin?: number }) => Promise<any>} createSession
 * @property {(params: { sessionId: string, status?: string, notes?: string }) => Promise<any>} updateSessionStatus
 * @property {(sessionId: string) => Promise<any>} deleteSession
 * @property {(params: { paymentId: string, method?: string, note?: string }) => Promise<any>} markPaymentPaid
 * @property {(params: { paymentId: string, amount?: number, method?: string, note?: string }) => Promise<any>} recordPayment
 * @property {(params: { paymentId: string, reason: string }) => Promise<any>} voidPayment
 * @property {(params: { studentId: string, groupId: string, teacherId?: string, amount: number, month?: number, year?: number }) => Promise<any>} createPayment
 * @property {(params: { studentId: string }) => Promise<any>} unlinkStudent
 * @property {(params: { studentId: string, telegramId?: number }) => Promise<any>} checkStudentClaimConflict
 * @property {(studentId?: string) => Promise<any>} fetchStudentDashboard
 * @property {(studentId?: string) => Promise<any>} fetchStudentGroups
 * @property {(studentId?: string) => Promise<any>} fetchStudentPayments
 * @property {(weekStart?: string, studentId?: string, all?: boolean) => Promise<any>} fetchStudentSchedule
 * @property {(studentId?: string) => Promise<any>} fetchStudentHomework
 * @property {() => Promise<any>} fetchParentChildren
 * @property {(studentId?: string) => Promise<any>} createParentInvite
 * @property {(params: { submissionId: string, done: boolean }) => Promise<any>} markHomeworkDone
 * @property {(params: { groupId: string, date?: Date | string, startDate?: Date | string, endDate?: Date | string }) => Promise<any>} fetchGroupDayAttendance
 * @property {(groupId: string) => Promise<any>} fetchGroupMonthlyStats
 * @property {(payload: Record<string, any>) => Promise<any>} updateUserSettings
 * @property {(params?: { transferOwnerId?: string, confirmDeleteCenter?: boolean }) => Promise<any>} deleteUserAccount
 * @property {(params?: Record<string, any>) => Promise<any>} remindDebtors
 * @property {(paymentId: string) => Promise<any>} remindStudent
 * @property {(month?: number, year?: number) => Promise<any>} fetchAdminDashboard
 * @property {() => Promise<any>} fetchAdminTeachers
 * @property {(params: { teacherId: string, salary_type?: string, salary_rate?: number }) => Promise<any>} updateAdminTeacher
 * @property {(params: { salary_type?: string, salary_rate?: number }) => Promise<any>} createAdminTeacherInvite
 * @property {() => Promise<any>} fetchAdminRooms
 * @property {(params: { name: string, capacity?: number, color?: string }) => Promise<any>} createAdminRoom
 * @property {(roomId: string) => Promise<any>} deleteAdminRoom
 * @property {(month?: number, year?: number) => Promise<any>} fetchAdminPayroll
 * @property {(params: { teacherId: string, month: number, year: number, amount?: number }) => Promise<any>} markAdminSalaryPaid
 * @property {(month?: number, year?: number) => Promise<any>} fetchTeacherSalary
 * @property {() => Promise<any>} fetchBillingStatus
 * @property {(params: { planId: string }) => Promise<any>} createBillingOrder
 * @property {(params: { orderId: string, note?: string }) => Promise<any>} submitBillingPayment
 * @property {(orderId: string) => Promise<any>} cancelBillingOrder
 * @property {(autoRenew: boolean) => Promise<any>} toggleAutoRenew
 */

/**
 * @typedef {Object} TelegramUser
 * @property {number} id
 * @property {string} first_name
 * @property {string} [last_name]
 * @property {string} [username]
 * @property {string} [photo_url]
 * @property {string} [language_code]
 */

/**
 * @typedef {Object} TelegramPopupButton
 * @property {string} [id]
 * @property {'default' | 'ok' | 'close' | 'cancel' | 'destructive'} [type]
 * @property {string} [text]
 */

/**
 * @typedef {Object} TelegramPopupParams
 * @property {string} [title]
 * @property {string} message
 * @property {TelegramPopupButton[]} [buttons]
 */

export {}
