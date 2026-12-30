import { createServer } from 'http'
import { config } from './config.js'
import { verifyTelegramInitData } from './auth.js'
import { checkIpRateLimit, checkRateLimit } from './rateLimiter.js'
import { validate, validationSchemas } from './validation.js'
import { getUrlOrigin } from './helpers.js'
import { hasSupabase } from './config.js'
import { isMutatingApiRoute } from './lib/subscriptionAccess.js'
import { resolveTestActor } from './lib/testLab.js'
import { isSuperAdmin } from './db.js'
import { enforceSubscriptionWriteAccess } from './services/subscriptionService.js'
import * as authService from './services/authService.js'
import * as groupService from './services/groupService.js'
import * as sessionService from './services/sessionService.js'
import * as billingService from './services/billingService.js'
import * as studentService from './services/studentService.js'
import * as teacherService from './services/teacherService.js'
import * as userService from './services/userService.js'
import * as exportService from './services/exportService.js'
import * as adminService from './services/adminService.js'
import * as testLabService from './services/testLabService.js'

const MAX_BODY_BYTES = 1_000_000 // 1 MB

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
  '/api/students/unlink': groupService.handleStudentUnlink,
  '/api/students/claim/conflict-check': groupService.handleStudentClaimConflictCheck,

  '/api/sessions/create': sessionService.handleSessionCreate,
  '/api/sessions/update': sessionService.handleSessionUpdate,
  '/api/sessions/delete': sessionService.handleSessionDelete,

  '/api/payments/mark-paid': billingService.handlePaymentMarkPaid,
  '/api/payments/record': billingService.handlePaymentRecord,
  '/api/payments/void': billingService.handlePaymentVoid,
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

  '/api/dev/test-lab/status': testLabService.handleTestLabStatus,
  '/api/dev/test-lab/consume-link': testLabService.handleTestLabConsumeLink,
  '/api/dev/test-lab/reset': testLabService.handleTestLabReset,
}

export function getAllowedOrigins() {
  const isProd = process.env.NODE_ENV === 'production'
  const origins = new Set()
  const webappOrigin = getUrlOrigin(config.WEBAPP_URL)
  const explicitOrigin = getUrlOrigin(config.WEBAPP_ORIGIN)
  if (webappOrigin) origins.add(webappOrigin)
  if (explicitOrigin) origins.add(explicitOrigin)
  if (!isProd) {
    origins.add('http://localhost:5173')
    origins.add('http://127.0.0.1:5173')
  }
  return Array.from(origins)
}

function getCorsOrigin(originHeader) {
  if (!originHeader) return null
  const normalized = getUrlOrigin(originHeader)
  if (!normalized) return null
  const allowed = getAllowedOrigins()
  return allowed.includes(normalized) ? normalized : null
}

function buildHeaders(corsOrigin, contentType = 'application/json') {
  const headers = {
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Test-Act-As',
  }
  if (contentType) headers['Content-Type'] = contentType
  if (corsOrigin) headers['Access-Control-Allow-Origin'] = corsOrigin
  return headers
}

function sendJson(res, statusCode, data, corsOrigin) {
  if (statusCode === 204) {
    res.writeHead(204, buildHeaders(corsOrigin, null))
    res.end()
    return
  }
  res.writeHead(statusCode, buildHeaders(corsOrigin, 'application/json'))
  res.end(JSON.stringify(data))
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim()
  }
  return req.socket?.remoteAddress || 'unknown'
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0
    const chunks = []
    let settled = false

    const fail = (message, status) => {
      if (settled) return
      settled = true
      const err = new Error(message)
      err.status = status
      reject(err)
    }

    req.on('data', (chunk) => {
      if (settled) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      totalBytes += buf.length
      if (totalBytes > MAX_BODY_BYTES) {
        chunks.length = 0
        req.pause()
        fail('Request body too large', 413)
        return
      }
      chunks.push(buf)
    })

    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        if (!raw) {
          resolve({})
          return
        }
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON body must be an object')
          err.status = 400
          reject(err)
          return
        }
        resolve(parsed)
      } catch {
        const err = new Error('Invalid JSON body')
        err.status = 400
        reject(err)
      }
    })

    req.on('error', (err) => {
      if (settled) return
      settled = true
      reject(err)
    })
  })
}

export function createApiServer(options = {}) {
  const routes = options.routes || apiRoutes
  const verifyInitData = options.verifyInitData || verifyTelegramInitData
  const checkUserRate = options.checkRateLimit || checkRateLimit
  const checkIpRate = options.checkIpRateLimit || checkIpRateLimit
  const enforceWriteAccess = options.enforceWriteAccess
    || ((!options.routes && hasSupabase) ? enforceSubscriptionWriteAccess : null)

  const server = createServer(async (req, res) => {
    const corsOrigin = getCorsOrigin(req.headers.origin)

    if (req.method === 'OPTIONS') {
      sendJson(res, 204, null, corsOrigin)
      return
    }

    let url
    try {
      url = new URL(req.url || '/', 'http://localhost')
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid request URL' }, corsOrigin)
      return
    }

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, timestamp: new Date().toISOString() }, corsOrigin)
      return
    }

    if (!checkIpRate(getClientIp(req))) {
      sendJson(res, 429, { ok: false, error: 'Too many requests. Please slow down.' }, corsOrigin)
      return
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed' }, corsOrigin)
      return
    }

    const handler = routes[url.pathname]
    if (!handler) {
      sendJson(res, 404, { ok: false, error: 'Not found' }, corsOrigin)
      return
    }

    try {
      const contentLength = Number(req.headers['content-length'])
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        res.setHeader('Connection', 'close')
        sendJson(res, 413, { ok: false, error: 'Request body too large' }, corsOrigin)
        return
      }
      const body = await readBody(req)

      const authHeader = req.headers.authorization
      const initDataHeader = typeof authHeader === 'string' && authHeader.startsWith('tma ')
        ? authHeader.slice(4)
        : body.initData
      const telegramUser = verifyInitData(initDataHeader)

      if (!checkUserRate(telegramUser.id, url.pathname)) {
        sendJson(res, 429, { ok: false, error: 'Too many requests. Please slow down.' }, corsOrigin)
        return
      }

      const isTestLabRoute = url.pathname.startsWith('/api/dev/test-lab/')
      const effectiveUser = isTestLabRoute
        ? telegramUser
        : resolveTestActor(telegramUser, req.headers['x-test-act-as'])

      if (!isTestLabRoute && typeof enforceWriteAccess === 'function' && isMutatingApiRoute(url.pathname)) {
        await enforceWriteAccess(effectiveUser, body)
      }

      const schema = validationSchemas[url.pathname]
      const validatedBody = schema ? validate(body, schema) : body

      const result = await handler(effectiveUser, validatedBody)
      if (url.pathname === '/api/auth/session' && result && typeof result === 'object') {
        result.isSuperAdmin = isSuperAdmin(telegramUser)
      }
      sendJson(res, 200, result, corsOrigin)
    } catch (error) {
      const status = Number.isInteger(error?.status) && error.status >= 400 && error.status < 600
        ? error.status
        : 500
      if (status === 413) res.setHeader('Connection', 'close')
      const publicMessage = status >= 500
        ? 'Internal server error'
        : (error?.message || 'Request failed')
      console.error(`API ${url.pathname} error (${status}):`, error?.message || error)
      const payload = { ok: false, error: publicMessage }
      if (status < 500 && error?.code) payload.code = error.code
      sendJson(res, status, payload, corsOrigin)
    }
  })

  server.requestTimeout = 30_000
  server.headersTimeout = 15_000
  server.keepAliveTimeout = 65_000

  return server
}

export function startApiServer(options = {}) {
  const server = createApiServer(options)
  const port = options.port ?? config.API_PORT
  server.listen(port, '0.0.0.0', () => {
    console.log(`API server listening on port ${port}`)
  })
  return server
}
