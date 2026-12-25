import { createServer } from 'http'
import { config } from './config.js'
import { verifyTelegramInitData } from './auth.js'
import { checkRateLimit } from './rateLimiter.js'
import { validate, validationSchemas } from './validation.js'
import * as authService from './services/authService.js'
import * as groupService from './services/groupService.js'
import * as sessionService from './services/sessionService.js'
import * as billingService from './services/billingService.js'
import * as studentService from './services/studentService.js'
import * as teacherService from './services/teacherService.js'
import * as userService from './services/userService.js'
import * as exportService from './services/exportService.js'

import * as adminService from './services/adminService.js'

const apiRoutes = {
  '/api/auth/session': authService.handleAuthSession,
  '/api/auth/role': authService.handleAuthRole,
  '/api/auth/invite/join': authService.handleInviteJoin,
  '/api/auth/teacher-invite/join': authService.handleTeacherInviteJoin,
  '/api/auth/student-claim/join': authService.handleStudentClaimJoin,

  '/api/admin/dashboard': adminService.handleAdminDashboard,
  '/api/admin/teachers': adminService.handleAdminTeachers,
  '/api/admin/teachers/update': adminService.handleAdminUpdateTeacher,
  '/api/admin/teachers/invite': adminService.handleAdminCreateTeacherInvite,
  '/api/admin/rooms': adminService.handleAdminRooms,
  '/api/admin/rooms/create': adminService.handleAdminCreateRoom,
  '/api/admin/rooms/delete': adminService.handleAdminDeleteRoom,
  '/api/admin/payroll': adminService.handleAdminPayroll,
  '/api/admin/payroll/mark-paid': adminService.handleAdminMarkSalaryPaid,

  '/api/teacher/dashboard': teacherService.handleTeacherDashboard,
  '/api/teacher/groups': teacherService.handleTeacherGroups,
  '/api/teacher/payments': teacherService.handleTeacherPayments,
  '/api/teacher/payments/generate': teacherService.handleTeacherGenerateMonthlyPayments,
  '/api/teacher/schedule': teacherService.handleTeacherSchedule,
  '/api/teacher/remind-debtors': teacherService.handleTeacherRemindDebtors,
  '/api/teacher/remind-student': teacherService.handleTeacherRemindStudent,
  '/api/teacher/analytics': teacherService.handleTeacherAnalytics,
  '/api/teacher/export': exportService.handleTeacherExport,
  '/api/teacher/my-salary': teacherService.handleTeacherSalary,

  '/api/groups/create': groupService.handleGroupCreate,
  '/api/groups/delete': groupService.handleGroupDelete,
  '/api/groups/update': groupService.handleGroupUpdate,
  '/api/groups/detail': groupService.handleGroupDetail,
  '/api/groups/homework': groupService.handleGroupHomework,
  '/api/groups/homework/create': groupService.handleHomeworkCreate,
  '/api/groups/homework/delete': groupService.handleGroupHomeworkDelete,
  '/api/groups/attendance': groupService.handleAttendanceSave,
  '/api/groups/day-attendance': userService.handleGroupDayAttendance,
  '/api/groups/monthly-stats': userService.handleGroupMonthlyStats,

  '/api/students/create': groupService.handleStudentCreate,
  '/api/students/remove': groupService.handleStudentRemove,
  '/api/students/rate': groupService.handleStudentRate,

  '/api/sessions/create': sessionService.handleSessionCreate,
  '/api/sessions/update': sessionService.handleSessionUpdate,
  '/api/sessions/delete': sessionService.handleSessionDelete,

  '/api/payments/mark-paid': billingService.handlePaymentMarkPaid,
  '/api/payments/create': billingService.handlePaymentCreate,

  '/api/student/dashboard': studentService.handleStudentDashboard,
  '/api/student/groups': studentService.handleStudentGroups,
  '/api/student/payments': studentService.handleStudentPayments,
  '/api/student/schedule': studentService.handleStudentSchedule,
  '/api/student/homework': studentService.handleStudentHomework,
  '/api/student/homework/done': studentService.handleStudentHomeworkDone,

  '/api/parent/children': studentService.handleParentChildren,
  '/api/parent/invites/create': studentService.handleParentInviteCreate,


  '/api/billing/create-order': billingService.handleBillingCreateOrder,
  '/api/billing/submit-payment': billingService.handleBillingSubmitPayment,
  '/api/billing/cancel-order': billingService.handleBillingCancelOrder,
  '/api/billing/status': billingService.handleBillingStatus,
  '/api/billing/auto-renew': billingService.handleToggleAutoRenew,

  '/api/user/settings': userService.handleUserSettings,
  '/api/user/delete': userService.handleUserDelete,
}

function getCorsOrigin(originHeader) {
  const allowedOrigins = [
    config.WEBAPP_URL,
    config.WEBAPP_ORIGIN,
    'http://localhost:5173'
  ].filter(Boolean)
  
  if (originHeader && allowedOrigins.includes(originHeader)) {
    return originHeader
  }
  // Don't reflect unknown origins — return first allowed or reject
  return allowedOrigins[0] || 'null'
}

function sendJson(res, statusCode, data, origin = '*') {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  })
  res.end(JSON.stringify(data))
}

function readBody(req) {
  const MAX_BODY_SIZE = 1_000_000 // 1 MB
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', chunk => {
      raw += chunk
      if (raw.length > MAX_BODY_SIZE) {
        req.destroy()
        reject(new Error('Request body too large'))
      }
    })
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {})
      } catch (e) {
        reject(new Error('Invalid JSON body'))
      }
    })
    req.on('error', reject)
  })
}

export function startApiServer() {
  const server = createServer(async (req, res) => {
    const origin = getCorsOrigin(req.headers.origin)

    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {}, origin)
      return
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`)

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, timestamp: new Date().toISOString() }, origin)
      return
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' }, origin)
      return
    }

    try {
      const body = await readBody(req)

      const handler = apiRoutes[url.pathname]
      if (!handler) {
        sendJson(res, 404, { ok: false, error: 'Not found' }, origin)
        return
      }

      const initDataHeader = req.headers.authorization?.startsWith('tma ') 
        ? req.headers.authorization.slice(4) 
        : body.initData
      const telegramUser = verifyTelegramInitData(initDataHeader)

      if (!checkRateLimit(telegramUser.id)) {
        sendJson(res, 429, { ok: false, error: 'Too many requests. Please slow down.' }, origin)
        return
      }

      // Validate request body against zod schema
      const schema = validationSchemas[url.pathname]
      const validatedBody = schema ? validate(body, schema) : body

      const result = await handler(telegramUser, validatedBody)
      sendJson(res, 200, result, origin)
    } catch (error) {
      const status = error.status || 400
      console.error(`API ${url.pathname} error:`, error.message)
      const payload = { ok: false, error: error.message }
      if (error.code) payload.code = error.code
      sendJson(res, status, payload, origin)
    }
  })

  server.listen(config.API_PORT, '0.0.0.0', () => {
    console.log(`API server listening on port ${config.API_PORT}`)
  })
  
  return server
}
