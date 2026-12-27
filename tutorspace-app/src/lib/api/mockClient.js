// @ts-check
import { getPreviewRole } from '../telegram/bridge.js'
import { LS_PREVIEW_SUBSCRIPTION_KEY } from '../constants.js'

/**
 * @typedef {import('./types.js').ApiClient} ApiClient
 */

const CENTER_ID = 'center-1'

/**
 * @param {number} daysOffset
 * @param {number} hour
 * @param {number} [minute]
 * @returns {string}
 */
function atDay(daysOffset, hour, minute = 0) {
  const d = new Date()
  d.setDate(d.getDate() + daysOffset)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

/**
 * @param {number} monthsOffset
 * @param {number} [day]
 * @returns {Date}
 */
function atMonth(monthsOffset, day = 10) {
  const d = new Date()
  d.setMonth(d.getMonth() + monthsOffset, day)
  d.setHours(10, 0, 0, 0)
  return d
}

/**
 * @param {number} [ms]
 */
function delay(ms = 120) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

let idSeq = 100
/** @param {string} prefix */
function nextId(prefix) {
  idSeq += 1
  return `${prefix}-${idSeq}`
}

function createInitialStore() {
  const now = new Date()
  const curMonth = now.getMonth() + 1
  const curYear = now.getFullYear()
  const prevDate = new Date(curYear, now.getMonth() - 1, 1)
  const prevMonth = prevDate.getMonth() + 1
  const prevYear = prevDate.getFullYear()

  const users = [
    {
      id: 'u-admin-1',
      telegram_id: 900001,
      first_name: 'Sardor',
      last_name: 'Karimov',
      username: 'sardor_admin',
      photo_url: null,
      role: 'admin',
      center_id: CENTER_ID,
      language: 'uz',
      lesson_reminders_enabled: true,
      payment_alerts_enabled: true,
      post_lesson_enabled: false,
      salary_type: 'fixed',
      salary_rate: 0,
      created_at: atMonth(-8, 1).toISOString(),
    },
    {
      id: 'u-teacher-1',
      telegram_id: 900002,
      first_name: 'Aziza',
      last_name: 'Nazarova',
      username: 'aziza_english',
      photo_url: null,
      role: 'teacher',
      center_id: CENTER_ID,
      language: 'uz',
      lesson_reminders_enabled: true,
      payment_alerts_enabled: true,
      post_lesson_enabled: false,
      salary_type: 'percent',
      salary_rate: 45,
      created_at: atMonth(-6, 5).toISOString(),
    },
    {
      id: 'u-teacher-2',
      telegram_id: 900012,
      first_name: 'Bekzod',
      last_name: 'Alimov',
      username: 'bekzod_math',
      photo_url: null,
      role: 'teacher',
      center_id: CENTER_ID,
      language: 'uz',
      lesson_reminders_enabled: true,
      payment_alerts_enabled: true,
      post_lesson_enabled: false,
      salary_type: 'fixed',
      salary_rate: 120000,
      created_at: atMonth(-5, 12).toISOString(),
    },
    {
      id: 'u-student-1',
      telegram_id: 900003,
      first_name: 'Jasur',
      last_name: 'Toshmatov',
      username: 'jasur_st',
      photo_url: null,
      role: 'student',
      center_id: CENTER_ID,
      language: 'uz',
      lesson_reminders_enabled: true,
      payment_alerts_enabled: true,
      created_at: atMonth(-4, 3).toISOString(),
    },
    {
      id: 'u-student-2',
      telegram_id: 900022,
      first_name: 'Malika',
      last_name: 'Toshmatova',
      username: 'malika_t',
      photo_url: null,
      role: 'student',
      center_id: CENTER_ID,
      language: 'uz',
      lesson_reminders_enabled: true,
      payment_alerts_enabled: true,
      created_at: atMonth(-3, 7).toISOString(),
    },
    {
      id: 'u-student-3',
      telegram_id: 900023,
      first_name: 'Otabek',
      last_name: 'Raximov',
      username: 'otabek_r',
      photo_url: null,
      role: 'student',
      center_id: CENTER_ID,
      language: 'uz',
      created_at: atMonth(-3, 14).toISOString(),
    },
    {
      id: 'u-student-4',
      telegram_id: 900024,
      first_name: 'Madina',
      last_name: 'Yusupova',
      username: 'madina_y',
      photo_url: null,
      role: 'student',
      center_id: CENTER_ID,
      language: 'ru',
      created_at: atMonth(-2, 4).toISOString(),
    },
    {
      id: 'u-student-5',
      telegram_id: 900025,
      first_name: 'Diyor',
      last_name: 'Xolmatov',
      username: null,
      photo_url: null,
      role: 'student',
      center_id: CENTER_ID,
      language: 'uz',
      created_at: atMonth(-1, 9).toISOString(),
    },
    {
      id: 'u-student-6',
      telegram_id: 900026,
      first_name: 'Shahnoza',
      last_name: 'Ergasheva',
      username: 'shahnoza_e',
      photo_url: null,
      role: 'student',
      center_id: CENTER_ID,
      language: 'uz',
      linked_other_center: true,
      created_at: atMonth(0, 2).toISOString(),
    },
    {
      id: 'u-parent-1',
      telegram_id: 900004,
      first_name: 'Dilnoza',
      last_name: 'Toshmatova',
      username: 'dilnoza_p',
      photo_url: null,
      role: 'parent',
      center_id: CENTER_ID,
      language: 'uz',
      lesson_reminders_enabled: true,
      payment_alerts_enabled: true,
      created_at: atMonth(-3, 8).toISOString(),
    },
  ]

  const center = { id: CENTER_ID, name: 'Nur Education', owner_id: 'u-admin-1' }

  const rooms = [
    { id: 'room-1', center_id: CENTER_ID, name: 'Xona 101', capacity: 16, color: 'blue', created_at: atMonth(-6, 1).toISOString() },
    { id: 'room-2', center_id: CENTER_ID, name: 'Xona 102', capacity: 12, color: 'purple', created_at: atMonth(-6, 1).toISOString() },
    { id: 'room-3', center_id: CENTER_ID, name: 'Lab 201', capacity: 10, color: 'green', created_at: atMonth(-4, 1).toISOString() },
  ]

  const groups = [
    {
      id: 'grp-1',
      center_id: CENTER_ID,
      teacher_id: 'u-teacher-1',
      room_id: 'room-1',
      name: 'IELTS Intensive',
      subject: 'English',
      color: 'blue',
      billing_day: 1,
      price_per_month: 650000,
      telegram_group_link: 'https://t.me/tutorspace_ielts_mock',
      invite_token: 'mock_ielts_01',
      schedule_template: [
        { day: 1, time: '14:00' },
        { day: 3, time: '14:00' },
        { day: 5, time: '14:00' },
      ],
      created_at: atMonth(-4, 1).toISOString(),
    },
    {
      id: 'grp-2',
      center_id: CENTER_ID,
      teacher_id: 'u-teacher-1',
      room_id: 'room-2',
      name: 'General English B1',
      subject: 'English',
      color: 'purple',
      billing_day: 5,
      price_per_month: 480000,
      telegram_group_link: 'https://t.me/tutorspace_b1_mock',
      invite_token: 'mock_b1_02',
      schedule_template: [
        { day: 2, time: '16:00' },
        { day: 4, time: '16:00' },
        { day: 6, time: '10:00' },
      ],
      created_at: atMonth(-3, 5).toISOString(),
    },
    {
      id: 'grp-3',
      center_id: CENTER_ID,
      teacher_id: 'u-teacher-2',
      room_id: 'room-3',
      name: 'DTM Matematika',
      subject: 'Matematika',
      color: 'green',
      billing_day: 10,
      price_per_month: 520000,
      telegram_group_link: null,
      invite_token: 'mock_math_03',
      schedule_template: [
        { day: 1, time: '16:30' },
        { day: 3, time: '16:30' },
        { day: 5, time: '16:30' },
      ],
      created_at: atMonth(-2, 10).toISOString(),
    },
  ]

  const memberships = [
    { id: 'gm-1', group_id: 'grp-1', student_id: 'u-student-1', joined_at: atMonth(-4, 3).toISOString() },
    { id: 'gm-2', group_id: 'grp-1', student_id: 'u-student-3', joined_at: atMonth(-3, 14).toISOString() },
    { id: 'gm-3', group_id: 'grp-1', student_id: 'u-student-4', joined_at: atMonth(-2, 4).toISOString() },
    { id: 'gm-4', group_id: 'grp-1', student_id: 'u-student-5', joined_at: atMonth(-1, 9).toISOString() },
    { id: 'gm-5', group_id: 'grp-2', student_id: 'u-student-2', joined_at: atMonth(-3, 7).toISOString() },
    { id: 'gm-6', group_id: 'grp-2', student_id: 'u-student-6', joined_at: atMonth(0, 2).toISOString() },
    { id: 'gm-7', group_id: 'grp-3', student_id: 'u-student-1', joined_at: atMonth(-2, 10).toISOString() },
    { id: 'gm-8', group_id: 'grp-3', student_id: 'u-student-2', joined_at: atMonth(-2, 11).toISOString() },
    { id: 'gm-9', group_id: 'grp-3', student_id: 'u-student-3', joined_at: atMonth(-1, 15).toISOString() },
  ]

  const parentRelations = [
    { parent_id: 'u-parent-1', student_id: 'u-student-1', center_id: CENTER_ID },
    { parent_id: 'u-parent-1', student_id: 'u-student-2', center_id: CENTER_ID },
  ]

  const sessions = [
    { id: 'ses-1', group_id: 'grp-1', scheduled_at: atDay(-3, 14, 0), duration_min: 90, status: 'done', notes: 'Reading Task 1–2 reviewed' },
    { id: 'ses-2', group_id: 'grp-1', scheduled_at: atDay(-1, 14, 0), duration_min: 90, status: 'pending_review', notes: '' },
    { id: 'ses-3', group_id: 'grp-1', scheduled_at: atDay(0, 14, 0), duration_min: 90, status: 'upcoming', notes: 'Speaking Mock Part 2' },
    { id: 'ses-4', group_id: 'grp-2', scheduled_at: atDay(0, 17, 30), duration_min: 90, status: 'upcoming', notes: '' },
    { id: 'ses-5', group_id: 'grp-1', scheduled_at: atDay(2, 14, 0), duration_min: 90, status: 'upcoming', notes: '' },
    { id: 'ses-6', group_id: 'grp-2', scheduled_at: atDay(-2, 16, 0), duration_min: 90, status: 'done', notes: 'Unit 4 Vocabulary' },
    { id: 'ses-7', group_id: 'grp-3', scheduled_at: atDay(0, 16, 30), duration_min: 90, status: 'upcoming', notes: 'Kvadrat tenglamalar' },
    { id: 'ses-8', group_id: 'grp-3', scheduled_at: atDay(-2, 16, 30), duration_min: 90, status: 'done', notes: 'Logarifmlar' },
  ]

  const attendance = [
    { session_id: 'ses-1', student_id: 'u-student-1', present: true },
    { session_id: 'ses-1', student_id: 'u-student-3', present: true },
    { session_id: 'ses-1', student_id: 'u-student-4', present: false },
    { session_id: 'ses-1', student_id: 'u-student-5', present: true },
    { session_id: 'ses-6', student_id: 'u-student-2', present: true },
    { session_id: 'ses-6', student_id: 'u-student-6', present: true },
    { session_id: 'ses-8', student_id: 'u-student-1', present: true },
    { session_id: 'ses-8', student_id: 'u-student-2', present: false },
    { session_id: 'ses-8', student_id: 'u-student-3', present: true },
  ]

  const homework = [
    {
      id: 'hw-1',
      group_id: 'grp-1',
      title: 'IELTS Writing Task 2 Essay',
      description: 'Write a 250-word opinion essay on remote education.',
      due_at: atDay(2, 18, 0),
      created_at: atDay(-2, 10, 0),
    },
    {
      id: 'hw-2',
      group_id: 'grp-1',
      title: 'Listening Test 4 (Sections 1–4)',
      description: 'Complete in Cambridge 18 and submit answers.',
      due_at: atDay(4, 18, 0),
      created_at: atDay(-1, 10, 0),
    },
    {
      id: 'hw-3',
      group_id: 'grp-2',
      title: 'Present Perfect Exercises',
      description: 'Workbook pages 34–35.',
      due_at: atDay(3, 18, 0),
      created_at: atDay(-1, 12, 0),
    },
    {
      id: 'hw-4',
      group_id: 'grp-3',
      title: 'Logarifm misollari #1–15',
      description: 'Darslik 48-bet.',
      due_at: atDay(-1, 18, 0),
      created_at: atDay(-4, 12, 0),
    },
  ]

  const homeworkSubmissions = [
    { id: 'hws-1', homework_id: 'hw-1', student_id: 'u-student-1', status: 'pending', submitted_at: null },
    { id: 'hws-2', homework_id: 'hw-1', student_id: 'u-student-3', status: 'done', submitted_at: atDay(-1, 19, 0) },
    { id: 'hws-3', homework_id: 'hw-1', student_id: 'u-student-4', status: 'pending', submitted_at: null },
    { id: 'hws-4', homework_id: 'hw-1', student_id: 'u-student-5', status: 'pending', submitted_at: null },
    { id: 'hws-5', homework_id: 'hw-2', student_id: 'u-student-1', status: 'done', submitted_at: atDay(0, 8, 30) },
    { id: 'hws-6', homework_id: 'hw-2', student_id: 'u-student-3', status: 'pending', submitted_at: null },
    { id: 'hws-7', homework_id: 'hw-3', student_id: 'u-student-2', status: 'pending', submitted_at: null },
    { id: 'hws-8', homework_id: 'hw-3', student_id: 'u-student-6', status: 'done', submitted_at: atDay(0, 9, 0) },
    { id: 'hws-9', homework_id: 'hw-4', student_id: 'u-student-1', status: 'pending', submitted_at: null },
    { id: 'hws-10', homework_id: 'hw-4', student_id: 'u-student-2', status: 'done', submitted_at: atDay(-2, 17, 0) },
  ]

  const payments = [
    { id: 'pay-1', student_id: 'u-student-1', teacher_id: 'u-teacher-1', group_id: 'grp-1', amount: 650000, paid_amount: 650000, status: 'paid', method: 'click', note: '', period_month: curMonth, period_year: curYear, paid_at: atDay(-2, 11, 0), created_at: atMonth(0, 1).toISOString() },
    { id: 'pay-2', student_id: 'u-student-3', teacher_id: 'u-teacher-1', group_id: 'grp-1', amount: 650000, paid_amount: 0, status: 'unpaid', method: null, note: '', period_month: curMonth, period_year: curYear, paid_at: null, created_at: atMonth(0, 1).toISOString() },
    { id: 'pay-3', student_id: 'u-student-4', teacher_id: 'u-teacher-1', group_id: 'grp-1', amount: 650000, paid_amount: 650000, status: 'paid', method: 'cash', note: '', period_month: curMonth, period_year: curYear, paid_at: atDay(-1, 15, 0), created_at: atMonth(0, 1).toISOString() },
    { id: 'pay-4', student_id: 'u-student-5', teacher_id: 'u-teacher-1', group_id: 'grp-1', amount: 650000, paid_amount: 300000, status: 'partial', method: 'card', note: '300k paid', period_month: curMonth, period_year: curYear, paid_at: null, created_at: atMonth(0, 1).toISOString() },
    { id: 'pay-5', student_id: 'u-student-2', teacher_id: 'u-teacher-1', group_id: 'grp-2', amount: 480000, paid_amount: 480000, status: 'paid', method: 'payme', note: '', period_month: curMonth, period_year: curYear, paid_at: atDay(-3, 14, 0), created_at: atMonth(0, 5).toISOString() },
    { id: 'pay-6', student_id: 'u-student-6', teacher_id: 'u-teacher-1', group_id: 'grp-2', amount: 480000, paid_amount: 0, status: 'unpaid', method: null, note: '', period_month: curMonth, period_year: curYear, paid_at: null, created_at: atMonth(0, 5).toISOString() },
    { id: 'pay-7', student_id: 'u-student-1', teacher_id: 'u-teacher-2', group_id: 'grp-3', amount: 520000, paid_amount: 0, status: 'unpaid', method: null, note: '', period_month: curMonth, period_year: curYear, paid_at: null, created_at: atMonth(0, 10).toISOString() },
    { id: 'pay-8', student_id: 'u-student-2', teacher_id: 'u-teacher-2', group_id: 'grp-3', amount: 520000, paid_amount: 520000, status: 'paid', method: 'cash', note: '', period_month: curMonth, period_year: curYear, paid_at: atDay(-4, 12, 0), created_at: atMonth(0, 10).toISOString() },
    { id: 'pay-9', student_id: 'u-student-1', teacher_id: 'u-teacher-1', group_id: 'grp-1', amount: 650000, paid_amount: 650000, status: 'paid', method: 'click', note: '', period_month: prevMonth, period_year: prevYear, paid_at: atMonth(-1, 5).toISOString(), created_at: atMonth(-1, 1).toISOString() },
    { id: 'pay-10', student_id: 'u-student-3', teacher_id: 'u-teacher-1', group_id: 'grp-1', amount: 650000, paid_amount: 650000, status: 'paid', method: 'cash', note: '', period_month: prevMonth, period_year: prevYear, paid_at: atMonth(-1, 8).toISOString(), created_at: atMonth(-1, 1).toISOString() },
    { id: 'pay-11', student_id: 'u-student-4', teacher_id: 'u-teacher-1', group_id: 'grp-1', amount: 650000, paid_amount: 650000, status: 'paid', method: 'payme', note: '', period_month: prevMonth, period_year: prevYear, paid_at: atMonth(-1, 9).toISOString(), created_at: atMonth(-1, 1).toISOString() },
  ]

  const salaryPayouts = [
    {
      id: 'sal-1',
      center_id: CENTER_ID,
      teacher_id: 'u-teacher-1',
      period_month: prevMonth,
      period_year: prevYear,
      lessons_count: 14,
      total_revenue: 1950000,
      amount: 877500,
      status: 'paid',
      paid_at: atMonth(-1, 28).toISOString(),
    },
  ]

  const plans = [
    { id: 'plan-solo', slug: 'solo', name_uz: 'Solo', name_ru: 'Solo', price_uzs: 99000, max_teachers: 1, max_groups: 5, max_students: 50, is_active: true },
    { id: 'plan-pro', slug: 'pro', name_uz: 'Pro', name_ru: 'Pro', price_uzs: 249000, max_teachers: 5, max_groups: 15, max_students: 150, is_active: true },
    { id: 'plan-center', slug: 'center', name_uz: 'Center', name_ru: 'Center', price_uzs: 499000, max_teachers: 25, max_groups: 100, max_students: 1000, is_active: true },
  ]

  const subscription = {
    id: 'sub-1',
    centerId: CENTER_ID,
    active: true,
    status: 'active',
    startsAt: atDay(-14, 0, 0),
    expiresAt: atDay(16, 23, 59),
    expires_at: atDay(16, 23, 59),
    daysLeft: 16,
    autoRenew: true,
    auto_renew: true,
    access: 'active',
    graceEndsAt: atDay(19, 23, 59),
    graceDaysLeft: 0,
    plan: plans[1],
    limits: { maxTeachers: 5, maxGroups: 15, maxStudents: 150 },
  }

  const transactions = [
    {
      id: 'tx-1',
      reference_code: 'TS-48291A',
      amount: 249000,
      status: 'paid',
      receipt_type: 'card_transfer',
      receipt_note: 'Paid via Uzcard',
      rejection_reason: null,
      created_at: atDay(-14, 10, 0),
      submitted_at: atDay(-14, 10, 15),
      completed_at: atDay(-14, 11, 0),
      plan_id: 'plan-pro',
      plan: { slug: 'pro', name_uz: 'Pro', name_ru: 'Pro' },
    },
  ]

  return {
    center,
    users,
    rooms,
    groups,
    memberships,
    parentRelations,
    sessions,
    attendance,
    homework,
    homeworkSubmissions,
    payments,
    salaryPayouts,
    plans,
    subscription,
    transactions,
  }
}

let store = createInitialStore()

export function resetMockStore() {
  store = createInitialStore()
}

function getCurrentUser() {
  const role = getPreviewRole()
  return store.users.find((u) => u.role === role) || store.users[1]
}

function mockError(message, { status, code } = {}) {
  const err = /** @type {Error & { status?: number, code?: string }} */ (new Error(message))
  if (status) err.status = status
  if (code) err.code = code
  return err
}

function getPreviewSubscriptionAccess() {
  try {
    const value = localStorage.getItem(LS_PREVIEW_SUBSCRIPTION_KEY)
    if (value === 'grace' || value === 'expired' || value === 'active') return value
  } catch {
    // Ignore storage failures in private browsing.
  }
  return 'active'
}

function applyPreviewSubscription() {
  const access = getPreviewSubscriptionAccess()
  const now = Date.now()
  if (access === 'grace') {
    store.subscription.access = 'grace'
    store.subscription.active = true
    store.subscription.status = 'expired'
    store.subscription.daysLeft = 0
    store.subscription.graceDaysLeft = 2
    store.subscription.expiresAt = new Date(now - 12 * 60 * 60 * 1000).toISOString()
    store.subscription.expires_at = store.subscription.expiresAt
    store.subscription.graceEndsAt = new Date(now + 2 * 24 * 60 * 60 * 1000).toISOString()
    return
  }
  if (access === 'expired') {
    store.subscription.access = 'expired'
    store.subscription.active = false
    store.subscription.status = 'expired'
    store.subscription.daysLeft = 0
    store.subscription.graceDaysLeft = 0
    store.subscription.expiresAt = new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString()
    store.subscription.expires_at = store.subscription.expiresAt
    store.subscription.graceEndsAt = new Date(now - 2 * 24 * 60 * 60 * 1000).toISOString()
    return
  }
  store.subscription.access = 'active'
  store.subscription.active = true
  store.subscription.status = 'active'
  store.subscription.daysLeft = 16
  store.subscription.graceDaysLeft = 0
}

function assertMockWrite({ addCapacity = false } = {}) {
  applyPreviewSubscription()
  const access = store.subscription.access
  if (access === 'expired') {
    throw mockError('subscription_expired', { status: 402, code: 'SUBSCRIPTION_EXPIRED' })
  }
  if (addCapacity && access === 'grace') {
    throw mockError('subscription_grace_read_only', { status: 402, code: 'SUBSCRIPTION_GRACE_READ_ONLY' })
  }
}

function paymentPaidAmount(payment) {
  if (!payment) return 0
  if (payment.paid_amount != null) return Math.max(Number(payment.paid_amount) || 0, 0)
  if (payment.status === 'paid') return Math.max(Number(payment.amount) || 0, 0)
  return 0
}

function encodeCsv(csv, filename) {
  const base64Csv = btoa(unescape(encodeURIComponent(csv)))
  return { ok: true, data: base64Csv, filename }
}

/** @param {string} id */
function findUser(id) {
  return store.users.find((u) => u.id === id) || null
}

/** @param {string} id */
function findGroup(id) {
  return store.groups.find((g) => g.id === id) || null
}

/** @param {any} user */
function fullName(user) {
  if (!user) return "Ism yo'q"
  return `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.username || "Ism yo'q"
}

/** @param {string} groupId */
function groupMemberCount(groupId) {
  return store.memberships.filter((m) => m.group_id === groupId).length
}

/**
 * @param {any} user
 * @returns {any[]}
 */
function visibleGroupsFor(user) {
  if (user.role === 'admin') return store.groups
  return store.groups.filter((g) => g.teacher_id === user.id)
}

/**
 * @param {any} teacher
 * @param {number} month
 * @param {number} year
 */
function computeSalary(teacher, month, year) {
  const groups = store.groups.filter((g) => g.teacher_id === teacher.id)
  const groupIds = new Set(groups.map((g) => g.id))
  const lessonsCount = store.sessions.filter((s) => {
    const d = new Date(s.scheduled_at)
    return groupIds.has(s.group_id) && s.status === 'done' && d.getMonth() + 1 === month && d.getFullYear() === year
  }).length
  const totalRevenue = store.payments
    .filter((p) => groupIds.has(p.group_id) && (p.status === 'paid' || p.status === 'partial') && p.period_month === month && p.period_year === year)
    .reduce((sum, p) => sum + paymentPaidAmount(p), 0)
  const salaryType = teacher.salary_type || 'fixed'
  const salaryRate = Number(teacher.salary_rate) || 0
  const calculatedAmount = salaryType === 'percent'
    ? Math.round((totalRevenue * salaryRate) / 100)
    : lessonsCount * salaryRate
  return {
    salaryType,
    salaryRate,
    lessonsCount,
    totalRevenue,
    calculatedAmount,
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      subject: g.subject,
      studentsCount: groupMemberCount(g.id),
      lessonsCount: store.sessions.filter((s) => {
        const d = new Date(s.scheduled_at)
        return s.group_id === g.id && s.status === 'done' && d.getMonth() + 1 === month && d.getFullYear() === year
      }).length,
      revenue: store.payments
        .filter((p) => p.group_id === g.id && (p.status === 'paid' || p.status === 'partial') && p.period_month === month && p.period_year === year)
        .reduce((sum, p) => sum + paymentPaidAmount(p), 0),
    })),
  }
}

function getUsage() {
  return {
    teachersCount: store.users.filter((u) => u.role === 'teacher').length,
    pendingInvitesCount: 0,
    groupsCount: store.groups.length,
    studentsCount: store.users.filter((u) => u.role === 'student').length,
  }
}

/** @param {string} [requestedId] */
function resolveTargetStudentId(requestedId) {
  const user = getCurrentUser()
  if (user.role === 'parent') {
    if (requestedId) return requestedId
    const rel = store.parentRelations.find((r) => r.parent_id === user.id)
    return rel ? rel.student_id : null
  }
  return requestedId || user.id
}

/** @param {any} session */
function decorateSession(session) {
  const group = findGroup(session.group_id)
  const teacher = group ? findUser(group.teacher_id) : null
  return {
    ...session,
    group: group
      ? {
          id: group.id,
          name: group.name,
          subject: group.subject,
          color: group.color,
          room_id: group.room_id,
          group_members: [{ count: groupMemberCount(group.id) }],
          teacher: teacher ? { first_name: teacher.first_name, last_name: teacher.last_name } : null,
        }
      : null,
    attendance: store.attendance.filter((a) => a.session_id === session.id).map((a) => ({
      present: a.present,
      student_id: a.student_id,
    })),
  }
}

/** @type {ApiClient} */
export const mockClient = {
  isConfigured: true,
  isMockMode: true,

  async fetchTrustedSession() {
    await delay(60)
    return { ok: true, user: clone(getCurrentUser()), session: { preview: true } }
  },

  async fetchTrustedUser() {
    await delay(60)
    return { ok: true, user: clone(getCurrentUser()), session: { preview: true } }
  },

  async saveTrustedRole(role, centerName) {
    await delay(100)
    const user = getCurrentUser()
    user.role = role
    if (centerName) store.center.name = centerName
    return { ok: true, user: clone(user), session: { preview: true } }
  },

  async joinTrustedInvite(inviteToken) {
    await delay(120)
    const group = store.groups.find((g) => g.invite_token === inviteToken) || store.groups[0]
    if (!group) return { ok: false, success: false, message: 'Invite not found' }
    return { ok: true, success: true, groupName: group.name, role: 'student', user: clone(getCurrentUser()) }
  },

  async joinStudentClaim() {
    await delay(120)
    return { ok: true, success: true, user: clone(getCurrentUser()) }
  },

  async joinTeacherInvite() {
    await delay(120)
    return { ok: true, user: clone(getCurrentUser()) }
  },

  async fetchTeacherDashboard(month, year) {
    await delay()
    applyPreviewSubscription()
    const user = getCurrentUser()
    const groups = visibleGroupsFor(user)
    const groupIds = new Set(groups.map((g) => g.id))
    const now = new Date()
    const targetMonth = Number(month) || now.getMonth() + 1
    const targetYear = Number(year) || now.getFullYear()
    const todayStr = now.toDateString()

    const totalStudents = groups.reduce((sum, g) => sum + groupMemberCount(g.id), 0)
    const unpaidRows = store.payments
      .filter((p) => (user.role === 'admin' ? groupIds.has(p.group_id) : p.teacher_id === user.id) && ['unpaid', 'partial'].includes(p.status))
      .map((p) => {
        const student = findUser(p.student_id)
        return {
          ...p,
          student: student
            ? { first_name: student.first_name, last_name: student.last_name, username: student.username }
            : null,
        }
      })

    const todaySessions = store.sessions
      .filter((s) => groupIds.has(s.group_id) && new Date(s.scheduled_at).toDateString() === todayStr)
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())
      .map((s) => decorateSession(s))

    const overdueSessions = store.sessions
      .filter((s) => groupIds.has(s.group_id) && (s.status === 'upcoming' || s.status === 'pending_review') && new Date(s.scheduled_at).toDateString() !== todayStr && new Date(s.scheduled_at) < now)
      .map((s) => {
        const group = findGroup(s.group_id)
        return { ...s, groups: group ? { name: group.name } : null }
      })

    const upcomingHomeworks = store.homework
      .filter((h) => groupIds.has(h.group_id) && new Date(h.due_at) >= now)
      .slice(0, 3)
      .map((h) => {
        const group = findGroup(h.group_id)
        return { ...h, group: group ? { name: group.name } : null }
      })

    let totalRecords = 0
    let totalPresent = 0
    const groupAttendance = groups.map((g) => {
      const gSessions = store.sessions.filter((s) => {
        const d = new Date(s.scheduled_at)
        return s.group_id === g.id && s.status !== 'cancelled' && d.getMonth() + 1 === targetMonth && d.getFullYear() === targetYear
      })
      const gSessionIds = new Set(gSessions.map((s) => s.id))
      const gAtt = store.attendance.filter((a) => gSessionIds.has(a.session_id))
      const present = gAtt.filter((a) => a.present).length
      totalRecords += gAtt.length
      totalPresent += present
      /** @type {Record<string, { studentId: string, name: string, presentCount: number, totalCount: number, percent: number }>} */
      const map = {}
      gAtt.forEach((r) => {
        if (!map[r.student_id]) {
          map[r.student_id] = { studentId: r.student_id, name: fullName(findUser(r.student_id)), presentCount: 0, totalCount: 0, percent: 0 }
        }
        map[r.student_id].totalCount += 1
        if (r.present) map[r.student_id].presentCount += 1
      })
      const students = Object.values(map).map((s) => ({
        ...s,
        percent: s.totalCount > 0 ? Math.round((s.presentCount / s.totalCount) * 100) : 0,
      }))
      return {
        groupId: g.id,
        percent: gAtt.length > 0 ? Math.round((present / gAtt.length) * 100) : 0,
        present,
        total: gAtt.length,
        students,
      }
    })

    return clone({
      ok: true,
      totalGroups: groups.length,
      totalStudents,
      unpaidCount: unpaidRows.length,
      unpaidAmount: unpaidRows.reduce((sum, p) => sum + (p.amount || 0), 0),
      todaySessions,
      unpaidStudents: unpaidRows,
      subscription: { ...store.subscription, usage: getUsage() },
      attendancePercent: totalRecords > 0 ? Math.round((totalPresent / totalRecords) * 100) : 0,
      attendancePresent: totalPresent,
      attendanceTotalRecords: totalRecords,
      groupAttendance,
      overdueSessions,
      upcomingHomeworks,
    })
  },

  async fetchTeacherGroups() {
    await delay()
    const user = getCurrentUser()
    const now = new Date()
    const curMonth = now.getMonth() + 1
    const curYear = now.getFullYear()
    const groups = visibleGroupsFor(user).map((g) => {
      const totalStudents = groupMemberCount(g.id)
      const gSessions = store.sessions.filter((s) => s.group_id === g.id && s.status !== 'cancelled').map((s) => ({
        id: s.id,
        scheduled_at: s.scheduled_at,
        status: s.status,
        attendance: store.attendance.filter((a) => a.session_id === s.id).map((a) => ({ present: a.present })),
      }))
      let totalAtt = 0
      let presentAtt = 0
      gSessions.forEach((s) => {
        totalAtt += s.attendance.length
        presentAtt += s.attendance.filter((r) => r.present).length
      })
      const paidSet = new Set(
        store.payments
          .filter((p) => p.group_id === g.id && p.status === 'paid' && p.period_month === curMonth && p.period_year === curYear)
          .map((p) => p.student_id),
      )
      return {
        ...g,
        group_members: [{ count: totalStudents }],
        sessions: gSessions,
        attendancePercent: totalAtt > 0 ? Math.round((presentAtt / totalAtt) * 100) : 0,
        paidPercent: totalStudents > 0 ? Math.round((paidSet.size / totalStudents) * 100) : 0,
      }
    })
    return clone({ ok: true, groups })
  },

  async fetchTeacherPayments(filter = 'all') {
    await delay()
    const user = getCurrentUser()
    const groupIds = new Set(visibleGroupsFor(user).map((g) => g.id))
    let rows = store.payments.filter((p) => (user.role === 'admin' ? groupIds.has(p.group_id) : p.teacher_id === user.id))
    if (filter === 'paid') rows = rows.filter((p) => p.status === 'paid')
    if (filter === 'unpaid') rows = rows.filter((p) => p.status === 'unpaid' || p.status === 'partial')
    const payments = rows.map((p) => {
      const student = findUser(p.student_id)
      const group = findGroup(p.group_id)
      return {
        ...p,
        student: student
          ? { first_name: student.first_name, last_name: student.last_name, username: student.username }
          : null,
        group: group ? { name: group.name, subject: group.subject } : null,
      }
    })
    return clone({ ok: true, payments })
  },

  async fetchTeacherSchedule(weekStart, all = false) {
    await delay()
    const user = getCurrentUser()
    const groupIds = new Set(visibleGroupsFor(user).map((g) => g.id))
    let list = store.sessions.filter((s) => groupIds.has(s.group_id) && s.status !== 'cancelled')
    if (weekStart && !all) {
      const start = new Date(weekStart)
      start.setHours(0, 0, 0, 0)
      const end = new Date(start)
      end.setDate(end.getDate() + 7)
      end.setHours(23, 59, 59, 999)
      list = list.filter((s) => {
        const t = new Date(s.scheduled_at).getTime()
        return t >= start.getTime() && t <= end.getTime()
      })
    }
    list.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())
    return clone({ ok: true, sessions: list.map((s) => decorateSession(s)) })
  },

  async fetchTeacherAnalytics() {
    await delay()
    const now = new Date()
    const revenueData = []
    const studentData = []
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const month = String(d.getMonth() + 1).padStart(2, '0')
      const base = 1800000 + (5 - i) * 320000
      revenueData.push({
        month,
        year: d.getFullYear(),
        earned: Math.round(base * (0.78 + (i % 2) * 0.08)),
        expected: base + 400000,
      })
      studentData.push({ month, year: d.getFullYear(), newStudents: 2 + ((5 - i) % 4) })
    }
    const attendanceByDay = {
      1: { total: 18, present: 16 },
      2: { total: 14, present: 12 },
      3: { total: 16, present: 13 },
      4: { total: 12, present: 11 },
      5: { total: 15, present: 12 },
      6: { total: 10, present: 9 },
      0: { total: 0, present: 0 },
    }
    const topDebtors = store.payments
      .filter((p) => p.status === 'unpaid' || p.status === 'partial')
      .map((p) => ({
        studentId: p.student_id,
        name: fullName(findUser(p.student_id)),
        debt: p.amount,
        months: 1,
      }))
    return clone({ ok: true, isCenter: true, revenueData, studentData, attendanceByDay, topDebtors })
  },

  async fetchTeacherExport(type = 'payments') {
    await delay(150)
    applyPreviewSubscription()
    const exportType = type || 'payments'
    if (exportType === 'students') {
      const header = 'Student,Username,Linked,Groups'
      const students = store.users.filter((u) => u.role === 'student')
      const lines = students.map((s) => {
        const groups = store.memberships
          .filter((m) => m.student_id === s.id)
          .map((m) => findGroup(m.group_id)?.name || '')
          .filter(Boolean)
          .join('; ')
        return [fullName(s), s.username || '', s.telegram_id ? 'yes' : 'no', groups].join(',')
      })
      return encodeCsv([header, ...lines].join('\n'), `students_preview_${Date.now()}.csv`)
    }
    if (exportType === 'attendance') {
      const header = 'Date,Group,Student,Present'
      const lines = store.attendance.map((row) => {
        const session = store.sessions.find((s) => s.id === row.session_id)
        return [
          session?.scheduled_at || '',
          findGroup(session?.group_id)?.name || '',
          fullName(findUser(row.student_id)),
          row.present ? 'present' : 'absent',
        ].join(',')
      })
      return encodeCsv([header, ...lines].join('\n'), `attendance_preview_${Date.now()}.csv`)
    }
    const header = 'Student,Group,Amount,PaidAmount,Status,Month,Year'
    const lines = store.payments.map((p) => [
      fullName(findUser(p.student_id)),
      findGroup(p.group_id)?.name || '',
      p.amount,
      paymentPaidAmount(p),
      p.status,
      p.period_month,
      p.period_year,
    ].join(','))
    return encodeCsv([header, ...lines].join('\n'), `payments_preview_${Date.now()}.csv`)
  },

  async createGroup({ name, subject = 'English', roomId = null, teacherId = null, color = 'blue', billing_day = 1, price_per_month = 500000 }) {
    await delay()
    assertMockWrite({ addCapacity: true })
    const user = getCurrentUser()
    const group = {
      id: nextId('grp'),
      center_id: CENTER_ID,
      teacher_id: teacherId || user.id,
      room_id: roomId,
      name,
      subject,
      color,
      billing_day,
      price_per_month,
      telegram_group_link: null,
      invite_token: `mock_${Date.now().toString(36)}`,
      schedule_template: [],
      created_at: new Date().toISOString(),
    }
    store.groups.unshift(group)
    return clone({ ok: true, group })
  },

  async deleteGroup(groupId) {
    await delay()
    assertMockWrite()
    store.groups = store.groups.filter((g) => g.id !== groupId)
    store.memberships = store.memberships.filter((m) => m.group_id !== groupId)
    return { ok: true }
  },

  async updateGroup({ groupId, name, subject, telegram_group_link, color, billing_day, price_per_month, schedule_template, roomId, teacherId }) {
    await delay()
    assertMockWrite()
    const group = findGroup(groupId)
    if (!group) throw new Error('Group not found')
    if (name !== undefined) group.name = name
    if (subject !== undefined) group.subject = subject
    if (telegram_group_link !== undefined) group.telegram_group_link = telegram_group_link
    if (color !== undefined) group.color = color
    if (billing_day !== undefined) group.billing_day = billing_day
    if (price_per_month !== undefined) group.price_per_month = price_per_month
    if (schedule_template !== undefined) group.schedule_template = schedule_template
    if (roomId !== undefined) group.room_id = roomId
    if (teacherId !== undefined) group.teacher_id = teacherId
    return clone({ ok: true, group })
  },

  async fetchGroupDetail(groupId) {
    await delay()
    const group = findGroup(groupId)
    if (!group) return { ok: true, group: null, students: [] }
    const mems = store.memberships.filter((m) => m.group_id === groupId)
    const students = mems.map((m) => {
      const s = findUser(m.student_id)
      const payment = store.payments.find((p) => p.group_id === groupId && p.student_id === m.student_id)
      return {
        id: s?.id || m.student_id,
        name: fullName(s),
        username: s?.username || null,
        amount: payment?.amount || group.price_per_month || 0,
        paid_amount: paymentPaidAmount(payment),
        status: payment?.status || 'unpaid',
        payment_id: payment?.id || null,
        joined_at: m.joined_at,
        linked: Boolean(s?.telegram_id),
      }
    })
    return clone({
      ok: true,
      group: { ...group, group_members: [{ count: mems.length }] },
      students,
    })
  },

  async fetchGroupHomework(groupId) {
    await delay()
    const rows = store.homework
      .filter((h) => h.group_id === groupId)
      .map((h) => {
        const subs = store.homeworkSubmissions.filter((s) => s.homework_id === h.id)
        const doneCount = subs.filter((s) => s.status === 'done' || s.status === 'graded').length
        return { ...h, doneCount, totalCount: subs.length }
      })
    return clone({ ok: true, homework: rows })
  },

  async createHomework({ groupId, title, dueDate, description = '' }) {
    await delay()
    assertMockWrite()
    const hw = {
      id: nextId('hw'),
      group_id: groupId,
      title,
      due_at: dueDate || atDay(3, 18, 0),
      description,
      created_at: new Date().toISOString(),
    }
    store.homework.unshift(hw)
    store.memberships
      .filter((m) => m.group_id === groupId)
      .forEach((m) => {
        store.homeworkSubmissions.push({
          id: nextId('hws'),
          homework_id: hw.id,
          student_id: m.student_id,
          status: 'pending',
          submitted_at: null,
        })
      })
    return clone({ ok: true, homework: hw })
  },

  async saveAttendance({ sessionId, studentId, present }) {
    await delay(60)
    assertMockWrite()
    const existing = store.attendance.find((a) => a.session_id === sessionId && a.student_id === studentId)
    if (existing) existing.present = present
    else store.attendance.push({ session_id: sessionId, student_id: studentId, present })
    return { ok: true }
  },

  async deleteGroupHomework(homeworkId) {
    await delay()
    assertMockWrite()
    store.homework = store.homework.filter((h) => h.id !== homeworkId)
    store.homeworkSubmissions = store.homeworkSubmissions.filter((s) => s.homework_id !== homeworkId)
    return { ok: true }
  },

  async createStudent({ name, contact, groupIds, monthlyRate }) {
    await delay()
    assertMockWrite()
    const parts = String(name || 'Talaba').trim().split(/\s+/)
    const student = {
      id: nextId('u-student'),
      telegram_id: null,
      first_name: parts[0] || 'Talaba',
      last_name: parts.slice(1).join(' '),
      username: contact?.startsWith('@') ? contact.slice(1) : null,
      photo_url: null,
      role: 'student',
      center_id: CENTER_ID,
      language: 'uz',
      created_at: new Date().toISOString(),
    }
    store.users.push(student)
    const now = new Date()
    const amount = Number(String(monthlyRate || '0').replace(/\s+/g, '')) || 0
    ;(groupIds || []).forEach((gid) => {
      store.memberships.push({ id: nextId('gm'), group_id: gid, student_id: student.id, joined_at: now.toISOString() })
      const group = findGroup(gid)
      if (amount > 0) {
        store.payments.unshift({
          id: nextId('pay'),
          student_id: student.id,
          teacher_id: group?.teacher_id || 'u-teacher-1',
          group_id: gid,
          amount,
          paid_amount: 0,
          status: 'unpaid',
          method: null,
          note: '',
          period_month: now.getMonth() + 1,
          period_year: now.getFullYear(),
          paid_at: null,
          created_at: now.toISOString(),
        })
      }
    })
    const token = `claim_mock_${Date.now().toString(36)}`
    return {
      ok: true,
      student: { id: student.id, name: fullName(student), username: student.username, amount, status: 'unpaid' },
      groupIds,
      primaryGroupId: groupIds?.[0] || null,
      claimToken: token,
      claimExpiresAt: atDay(7, 23, 59),
      claimLink: `https://t.me/tutorspace_app_bot?start=claim_${token}`,
    }
  },

  async removeStudent({ groupId, studentId }) {
    await delay()
    assertMockWrite()
    store.memberships = store.memberships.filter((m) => !(m.group_id === groupId && m.student_id === studentId))
    return { ok: true }
  },

  async updateStudentRate({ groupId, studentId, amount }) {
    await delay()
    assertMockWrite()
    const payment = store.payments.find((p) => p.group_id === groupId && p.student_id === studentId && p.status !== 'paid')
    if (payment) payment.amount = Number(amount) || 0
    return { ok: true }
  },

  async createSession({ groupId, scheduledAt, durationMin = 90 }) {
    await delay()
    assertMockWrite()
    const session = {
      id: nextId('ses'),
      group_id: groupId,
      scheduled_at: scheduledAt,
      duration_min: durationMin,
      status: 'upcoming',
      notes: '',
    }
    store.sessions.push(session)
    return clone({ ok: true, session: decorateSession(session) })
  },

  async updateSessionStatus({ sessionId, status, notes }) {
    await delay()
    assertMockWrite()
    const session = store.sessions.find((s) => s.id === sessionId)
    if (!session) throw new Error('Session not found')
    if (status !== undefined) session.status = status
    if (notes !== undefined) session.notes = notes
    return clone({ ok: true, session: decorateSession(session) })
  },

  async deleteSession(sessionId) {
    await delay()
    assertMockWrite()
    store.sessions = store.sessions.filter((s) => s.id !== sessionId)
    store.attendance = store.attendance.filter((a) => a.session_id !== sessionId)
    return { ok: true }
  },

  async markPaymentPaid({ paymentId, method = 'cash', note = '' }) {
    return this.recordPayment({ paymentId, method, note })
  },

  async recordPayment({ paymentId, amount, method = 'cash', note = '' }) {
    await delay()
    assertMockWrite()
    const payment = store.payments.find((p) => p.id === paymentId)
    if (!payment) throw mockError('Payment not found', { status: 404 })
    if (payment.status === 'paid') {
      return { ok: true, alreadyPaid: true, paid_amount: paymentPaidAmount(payment), status: 'paid', paid_at: payment.paid_at || null, payment: clone(payment) }
    }
    const invoiceAmount = Math.max(Number(payment.amount) || 0, 0)
    const currentPaid = paymentPaidAmount(payment)
    const remaining = Math.max(invoiceAmount - currentPaid, 0)
    const increment = amount === undefined || amount === null || amount === ''
      ? remaining
      : Math.round(Number(amount))
    if (!Number.isFinite(increment) || increment <= 0) {
      throw mockError('amount must be > 0', { status: 400 })
    }
    if (increment > remaining) {
      throw mockError('amount exceeds remaining balance', { status: 400, code: 'PAYMENT_AMOUNT_EXCEEDS_BALANCE' })
    }
    const nextPaid = currentPaid + increment
    payment.paid_amount = nextPaid
    payment.status = nextPaid >= invoiceAmount ? 'paid' : 'partial'
    payment.method = method || payment.method || 'cash'
    payment.note = note !== undefined && note !== null ? note : (payment.note || '')
    payment.paid_at = payment.status === 'paid' ? new Date().toISOString() : (payment.paid_at || null)
    payment.voided_at = null
    payment.void_reason = null
    return {
      ok: true,
      alreadyPaid: false,
      status: payment.status,
      paid_amount: payment.paid_amount,
      paid_at: payment.paid_at,
      payment: clone(payment),
    }
  },

  async voidPayment({ paymentId, reason }) {
    await delay()
    assertMockWrite()
    const trimmed = typeof reason === 'string' ? reason.trim() : ''
    if (trimmed.length < 3) {
      throw mockError('reason is required to void a payment', { status: 400, code: 'VOID_REASON_REQUIRED' })
    }
    const payment = store.payments.find((p) => p.id === paymentId)
    if (!payment) throw mockError('Payment not found', { status: 404 })
    if (payment.status === 'unpaid' && paymentPaidAmount(payment) <= 0) {
      throw mockError('Payment has no recorded amount to void', { status: 409, code: 'PAYMENT_NOT_VOIDABLE' })
    }
    payment.status = 'unpaid'
    payment.paid_amount = 0
    payment.paid_at = null
    payment.voided_at = new Date().toISOString()
    payment.void_reason = trimmed.slice(0, 500)
    return { ok: true, payment: clone(payment), status: 'unpaid', paid_amount: 0 }
  },

  async unlinkStudent({ studentId }) {
    await delay()
    assertMockWrite()
    const student = findUser(studentId)
    if (!student || student.role !== 'student') throw mockError('Student not found', { status: 404 })
    if (student.linked_other_center) {
      throw mockError('Cannot unlink student account that is also enrolled in another center', {
        status: 409,
        code: 'STUDENT_LINKED_OTHER_CENTER',
      })
    }
    student.telegram_id = null
    student.username = null
    student.photo_url = null
    const claimToken = `claim_unlink_${Date.now().toString(36)}`
    const claimExpiresAt = atDay(14, 23, 59)
    return {
      ok: true,
      unlinked: true,
      student: { id: student.id, telegram_id: null, name: fullName(student) },
      claimToken,
      claimExpiresAt,
      claimLink: `https://t.me/tutorspace_app_bot?start=claim_${claimToken}`,
    }
  },

  async checkStudentClaimConflict({ studentId, telegramId }) {
    await delay()
    const student = findUser(studentId)
    if (!student || student.role !== 'student') throw mockError('Student not found', { status: 404 })
    const reasons = []
    if (student.deactivated_at) reasons.push('deactivated')
    if (student.telegram_id != null) reasons.push('already_linked')
    if (telegramId) {
      const existing = store.users.find((u) => Number(u.telegram_id) === Number(telegramId) && u.id !== student.id)
      if (existing) reasons.push('telegram_taken')
    }
    return {
      ok: true,
      conflict: reasons.length > 0,
      reasons,
      student: { id: student.id, linked: student.telegram_id != null },
    }
  },

  async createPayment({ studentId, groupId, teacherId, amount, month, year }) {
    await delay()
    assertMockWrite()
    const now = new Date()
    const payment = {
      id: nextId('pay'),
      student_id: studentId,
      group_id: groupId,
      teacher_id: teacherId || 'u-teacher-1',
      amount: Number(amount) || 0,
      paid_amount: 0,
      status: 'unpaid',
      method: null,
      note: '',
      period_month: month || now.getMonth() + 1,
      period_year: year || now.getFullYear(),
      paid_at: null,
      created_at: now.toISOString(),
    }
    store.payments.unshift(payment)
    return clone({ ok: true, payment })
  },

  async fetchStudentDashboard(studentId) {
    await delay()
    const targetId = resolveTargetStudentId(studentId)
    const groupIds = new Set(store.memberships.filter((m) => m.student_id === targetId).map((m) => m.group_id))
    const pendingSubs = store.homeworkSubmissions.filter((sub) => sub.student_id === targetId && sub.status === 'pending')
    const now = new Date()
    const overdue = pendingSubs.filter((sub) => {
      const hw = store.homework.find((h) => h.id === sub.homework_id)
      return hw?.due_at && new Date(hw.due_at) < now
    }).length
    const balance = -store.payments
      .filter((p) => p.student_id === targetId && ['unpaid', 'partial'].includes(p.status))
      .reduce((sum, p) => sum + (p.amount || 0), 0)
    const attRows = store.attendance.filter((a) => a.student_id === targetId)
    const attendance = attRows.length > 0 ? Math.round((attRows.filter((a) => a.present).length / attRows.length) * 100) : 0
    const nextSession = store.sessions
      .filter((s) => groupIds.has(s.group_id) && s.status !== 'done' && new Date(s.scheduled_at) >= new Date(Date.now() - 2 * 3600000))
      .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())[0] || null

    return clone({
      ok: true,
      homeworkCount: pendingSubs.length,
      homeworkOverdue: overdue,
      balance,
      attendance,
      nextLesson: nextSession ? decorateSession(nextSession) : null,
    })
  },

  async fetchStudentGroups(studentId) {
    await delay()
    const targetId = resolveTargetStudentId(studentId)
    const rows = store.memberships
      .filter((m) => m.student_id === targetId)
      .map((m) => {
        const g = findGroup(m.group_id)
        if (!g) return null
        const teacher = findUser(g.teacher_id)
        return {
          group: {
            id: g.id,
            name: g.name,
            subject: g.subject,
            telegram_group_link: g.telegram_group_link,
            color: g.color,
            center_id: g.center_id,
            teacher: teacher ? { first_name: teacher.first_name, last_name: teacher.last_name } : null,
            group_members: [{ count: groupMemberCount(g.id) }],
            sessions: store.sessions.filter((s) => s.group_id === g.id),
          },
        }
      })
      .filter(Boolean)
    return clone({ ok: true, groups: rows })
  },

  async fetchStudentPayments(studentId) {
    await delay()
    const targetId = resolveTargetStudentId(studentId)
    const rows = store.payments
      .filter((p) => p.student_id === targetId)
      .map((p) => {
        const g = findGroup(p.group_id)
        const teacher = findUser(p.teacher_id)
        return {
          ...p,
          group: g ? { name: g.name, subject: g.subject, center_id: g.center_id } : null,
          teacher: teacher ? { username: teacher.username, telegram_id: teacher.telegram_id } : null,
        }
      })
    return clone({ ok: true, payments: rows })
  },

  async fetchStudentSchedule(weekStart, studentId, all = false) {
    await delay()
    const targetId = resolveTargetStudentId(studentId)
    const groupIds = new Set(store.memberships.filter((m) => m.student_id === targetId).map((m) => m.group_id))
    let list = store.sessions.filter((s) => groupIds.has(s.group_id) && s.status !== 'cancelled')
    if (weekStart && !all) {
      const start = new Date(weekStart)
      start.setHours(0, 0, 0, 0)
      const end = new Date(start)
      end.setDate(end.getDate() + 7)
      end.setHours(23, 59, 59, 999)
      list = list.filter((s) => {
        const t = new Date(s.scheduled_at).getTime()
        return t >= start.getTime() && t <= end.getTime()
      })
    }
    list.sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())
    return clone({ ok: true, sessions: list.map((s) => decorateSession(s)) })
  },

  async fetchStudentHomework(studentId) {
    await delay()
    const targetId = resolveTargetStudentId(studentId)
    const rows = store.homeworkSubmissions
      .filter((sub) => sub.student_id === targetId)
      .map((sub) => {
        const hw = store.homework.find((h) => h.id === sub.homework_id)
        const group = hw ? findGroup(hw.group_id) : null
        return {
          id: sub.id,
          status: sub.status,
          submitted_at: sub.submitted_at,
          homework: hw
            ? {
                id: hw.id,
                title: hw.title,
                due_at: hw.due_at,
                description: hw.description,
                group_id: hw.group_id,
                group: group ? { subject: group.subject, center_id: group.center_id } : null,
              }
            : null,
        }
      })
      .filter((r) => r.homework)
    return clone({ ok: true, homework: rows })
  },

  async fetchParentChildren() {
    await delay()
    const user = getCurrentUser()
    const children = store.parentRelations
      .filter((r) => r.parent_id === user.id)
      .map((r) => {
        const student = findUser(r.student_id)
        if (!student) return null
        return {
          id: student.id,
          first_name: student.first_name,
          last_name: student.last_name,
          telegram_id: student.telegram_id,
          username: student.username,
          photo_url: student.photo_url,
          center_id: r.center_id,
          relationKey: `${student.id}:${r.center_id}`,
        }
      })
      .filter(Boolean)
    return clone({ ok: true, children })
  },

  async createParentInvite(studentId) {
    await delay()
    return {
      ok: true,
      token: `parent_mock_${studentId || 'self'}`,
      expiresAt: atDay(1, 23, 59),
    }
  },

  async markHomeworkDone({ submissionId, done }) {
    await delay(60)
    const user = getCurrentUser()
    if (user.role === 'parent') {
      throw mockError('Parents can only view homework', { status: 403, code: 'PARENT_HOMEWORK_READ_ONLY' })
    }
    assertMockWrite()
    const sub = store.homeworkSubmissions.find((s) => s.id === submissionId)
    if (sub) {
      sub.status = done ? 'done' : 'pending'
      sub.submitted_at = done ? new Date().toISOString() : null
    }
    return { ok: true }
  },

  async fetchGroupDayAttendance({ groupId, date, startDate, endDate }) {
    await delay(80)
    let list = store.sessions.filter((s) => s.group_id === groupId && s.status !== 'cancelled')
    if (startDate && endDate) {
      const start = new Date(startDate)
      start.setHours(0, 0, 0, 0)
      const end = new Date(endDate)
      end.setHours(23, 59, 59, 999)
      list = list.filter((s) => {
        const t = new Date(s.scheduled_at).getTime()
        return t >= start.getTime() && t <= end.getTime()
      })
    } else if (date) {
      const dStr = new Date(date).toDateString()
      list = list.filter((s) => new Date(s.scheduled_at).toDateString() === dStr)
    }
    const rows = list.map((s) => ({
      id: s.id,
      notes: s.notes,
      scheduled_at: s.scheduled_at,
      status: s.status,
      attendance: store.attendance.filter((a) => a.session_id === s.id).map((a) => ({
        student_id: a.student_id,
        present: a.present,
      })),
    }))
    return clone({ ok: true, sessions: rows })
  },

  async fetchGroupMonthlyStats(groupId) {
    await delay(80)
    const now = new Date()
    const gSessions = store.sessions.filter((s) => {
      const d = new Date(s.scheduled_at)
      return s.group_id === groupId && s.status !== 'cancelled' && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
    })
    const ids = new Set(gSessions.map((s) => s.id))
    const rows = store.attendance.filter((a) => ids.has(a.session_id))
    const present = rows.filter((a) => a.present).length
    const absent = rows.length - present
    return {
      ok: true,
      totalClasses: gSessions.length,
      averageAttendance: rows.length > 0 ? Math.round((present / rows.length) * 100) : 0,
      monthAbsentCount: absent,
    }
  },

  async updateUserSettings(payload) {
    await delay(80)
    const user = getCurrentUser()
    Object.assign(user, payload)
    return { ok: true, user: clone(user) }
  },

  async deleteUserAccount() {
    await delay(120)
    return { ok: true, deleted: true, mode: 'preview_noop' }
  },

  async remindDebtors() {
    await delay(150)
    assertMockWrite()
    const unpaid = store.payments.filter((p) => p.status === 'unpaid')
    return { ok: true, sentCount: unpaid.length, failedCount: 0, failedStudents: [] }
  },

  async remindStudent() {
    await delay(120)
    assertMockWrite()
    return { ok: true, sent: true, text: 'To\'lov eslatmasi (preview mode)' }
  },

  async fetchAdminDashboard(month, year) {
    await delay()
    applyPreviewSubscription()
    const now = new Date()
    const targetMonth = Number(month) || now.getMonth() + 1
    const targetYear = Number(year) || now.getFullYear()
    const periodPayments = store.payments.filter((p) => p.period_month === targetMonth && p.period_year === targetYear)
    const earnedRevenue = periodPayments.filter((p) => p.status === 'paid').reduce((sum, p) => sum + p.amount, 0)
    const unpaidDebt = periodPayments.filter((p) => p.status === 'unpaid' || p.status === 'partial').reduce((sum, p) => sum + p.amount, 0)
    const todayStr = now.toDateString()
    const todaySessions = store.sessions
      .filter((s) => new Date(s.scheduled_at).toDateString() === todayStr && s.status !== 'cancelled')
      .map((s) => decorateSession(s))

    return clone({
      ok: true,
      center: store.center,
      subscription: { ...store.subscription, usage: getUsage() },
      totalGroups: store.groups.length,
      totalTeachers: store.users.filter((u) => u.role === 'teacher').length,
      totalRooms: store.rooms.length,
      totalStudents: store.users.filter((u) => u.role === 'student').length,
      earnedRevenue,
      unpaidDebt,
      totalExpected: earnedRevenue + unpaidDebt,
      todaySessions,
      rooms: store.rooms,
    })
  },

  async fetchAdminTeachers() {
    await delay()
    const teachers = store.users
      .filter((u) => u.role === 'teacher')
      .map((t) => {
        const tGroups = store.groups.filter((g) => g.teacher_id === t.id).map((g) => ({
          id: g.id,
          name: g.name,
          subject: g.subject,
          center_id: g.center_id,
          group_members: [{ count: groupMemberCount(g.id) }],
        }))
        return {
          id: t.id,
          telegram_id: t.telegram_id,
          name: fullName(t),
          username: t.username,
          photo_url: t.photo_url,
          salary_type: t.salary_type || 'fixed',
          salary_rate: t.salary_rate || 0,
          groupsCount: tGroups.length,
          studentsCount: tGroups.reduce((sum, g) => sum + g.group_members[0].count, 0),
          groups: tGroups,
        }
      })
    return clone({ ok: true, teachers })
  },

  async updateAdminTeacher({ teacherId, salary_type, salary_rate }) {
    await delay()
    assertMockWrite()
    const teacher = findUser(teacherId)
    if (!teacher) throw new Error('Teacher not found')
    if (salary_type !== undefined) teacher.salary_type = salary_type
    if (salary_rate !== undefined) teacher.salary_rate = Number(salary_rate) || 0
    return clone({ ok: true, teacher })
  },

  async createAdminTeacherInvite() {
    await delay()
    assertMockWrite({ addCapacity: true })
    const token = `tinv_mock_${Date.now().toString(36)}`
    return {
      ok: true,
      token,
      inviteLink: `https://t.me/tutorspace_app_bot?start=join_teacher_${token}`,
      expiresAt: atDay(7, 23, 59),
    }
  },

  async fetchAdminRooms() {
    await delay()
    const rooms = store.rooms.map((r) => ({
      ...r,
      groups: store.groups.filter((g) => g.room_id === r.id).map((g) => ({
        id: g.id,
        name: g.name,
        subject: g.subject,
        center_id: g.center_id,
      })),
    }))
    return clone({ ok: true, rooms })
  },

  async createAdminRoom({ name, capacity = 15, color = 'blue' }) {
    await delay()
    assertMockWrite()
    const room = { id: nextId('room'), center_id: CENTER_ID, name, capacity, color, created_at: new Date().toISOString() }
    store.rooms.push(room)
    return clone({ ok: true, room })
  },

  async deleteAdminRoom(roomId) {
    await delay()
    assertMockWrite()
    store.rooms = store.rooms.filter((r) => r.id !== roomId)
    store.groups.forEach((g) => {
      if (g.room_id === roomId) g.room_id = null
    })
    return { ok: true }
  },

  async fetchAdminPayroll(month, year) {
    await delay()
    const now = new Date()
    const targetMonth = Number(month) || now.getMonth() + 1
    const targetYear = Number(year) || now.getFullYear()
    const payroll = store.users
      .filter((u) => u.role === 'teacher')
      .map((teacher) => {
        const calc = computeSalary(teacher, targetMonth, targetYear)
        const payout = store.salaryPayouts.find(
          (p) => p.teacher_id === teacher.id && p.period_month === targetMonth && p.period_year === targetYear,
        )
        return {
          teacherId: teacher.id,
          name: fullName(teacher),
          username: teacher.username,
          salary_type: calc.salaryType,
          salary_rate: calc.salaryRate,
          lessonsCount: calc.lessonsCount,
          totalRevenue: calc.totalRevenue,
          calculatedAmount: calc.calculatedAmount,
          status: payout?.status || 'pending',
          paidAt: payout?.paid_at || null,
          payoutId: payout?.id || null,
        }
      })
    return clone({ ok: true, month: targetMonth, year: targetYear, payroll })
  },

  async markAdminSalaryPaid({ teacherId, month, year }) {
    await delay()
    assertMockWrite()
    const teacher = findUser(teacherId)
    if (!teacher) throw new Error('Teacher not found')
    const calc = computeSalary(teacher, Number(month), Number(year))
    let payout = store.salaryPayouts.find(
      (p) => p.teacher_id === teacherId && p.period_month === Number(month) && p.period_year === Number(year),
    )
    if (!payout) {
      payout = {
        id: nextId('sal'),
        center_id: CENTER_ID,
        teacher_id: teacherId,
        period_month: Number(month),
        period_year: Number(year),
        lessons_count: calc.lessonsCount,
        total_revenue: calc.totalRevenue,
        amount: calc.calculatedAmount,
        status: 'paid',
        paid_at: new Date().toISOString(),
      }
      store.salaryPayouts.push(payout)
    } else {
      payout.status = 'paid'
      payout.paid_at = new Date().toISOString()
    }
    return clone({ ok: true, payout, calculatedAmount: calc.calculatedAmount, lessonsCount: calc.lessonsCount, totalRevenue: calc.totalRevenue })
  },

  async fetchTeacherSalary(month, year) {
    await delay()
    applyPreviewSubscription()
    const user = getCurrentUser()
    const now = new Date()
    const targetMonth = Number(month) || now.getMonth() + 1
    const targetYear = Number(year) || now.getFullYear()
    const calc = computeSalary(user, targetMonth, targetYear)
    const groupIds = new Set(store.groups.filter((g) => g.teacher_id === user.id).map((g) => g.id))
    const unpaidInvoiceCount = store.payments.filter(
      (p) => groupIds.has(p.group_id) && p.period_month === targetMonth && p.period_year === targetYear && (p.status === 'unpaid' || p.status === 'partial'),
    ).length
    const pendingRevenue = store.payments
      .filter((p) => groupIds.has(p.group_id) && p.period_month === targetMonth && p.period_year === targetYear && (p.status === 'unpaid' || p.status === 'partial'))
      .reduce((sum, p) => sum + Math.max((Number(p.amount) || 0) - paymentPaidAmount(p), 0), 0)
    const earnedNow = calc.calculatedAmount
    const pendingPotential = calc.salaryType === 'percent'
      ? Math.round((pendingRevenue * calc.salaryRate) / 100)
      : 0
    const payout = store.salaryPayouts.find(
      (p) => p.teacher_id === user.id && p.period_month === targetMonth && p.period_year === targetYear,
    )
    return clone({
      ok: true,
      month: targetMonth,
      year: targetYear,
      salary_type: calc.salaryType,
      salary_rate: calc.salaryRate,
      lessonsCount: calc.lessonsCount,
      totalRevenue: calc.totalRevenue,
      calculatedAmount: calc.calculatedAmount,
      earnedNow,
      pendingPotential,
      unpaidInvoiceCount,
      status: payout?.status || 'pending',
      paid_at: payout?.paid_at || null,
      groups: calc.groups,
    })
  },

  async fetchBillingStatus() {
    await delay()
    applyPreviewSubscription()
    const user = getCurrentUser()
    const canManage = user.role === 'admin' || store.center.owner_id === user.id
    return clone({
      ok: true,
      center: store.center,
      canManage,
      subscription: { ...store.subscription, usage: getUsage() },
      plans: store.plans,
      ...(canManage
        ? {
            transactions: store.transactions,
            cardNumber: '8600 0000 0000 0000',
            cardHolder: 'DEMO PREVIEW ONLY',
          }
        : {}),
      botUsername: 'tutorspace_app_bot',
    })
  },

  async createBillingOrder({ planId }) {
    await delay()
    const plan = store.plans.find((p) => p.slug === planId || p.id === planId) || store.plans[1]
    const tx = {
      id: nextId('tx'),
      reference_code: `TS-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      amount: plan.price_uzs,
      status: 'pending',
      receipt_type: null,
      receipt_note: null,
      rejection_reason: null,
      created_at: new Date().toISOString(),
      submitted_at: null,
      completed_at: null,
      plan_id: plan.id,
      plan: { slug: plan.slug, name_uz: plan.name_uz, name_ru: plan.name_ru },
    }
    store.transactions.unshift(tx)
    return clone({ ok: true, transaction: tx, order: tx })
  },

  async submitBillingPayment({ orderId, note }) {
    await delay()
    const tx = store.transactions.find((t) => t.id === orderId)
    if (tx) {
      tx.status = 'pending_review'
      tx.receipt_note = note || ''
      tx.submitted_at = new Date().toISOString()
    }
    return clone({ ok: true, transaction: tx || null })
  },

  async cancelBillingOrder(orderId) {
    await delay()
    const tx = store.transactions.find((t) => t.id === orderId)
    if (tx) tx.status = 'cancelled'
    return clone({ ok: true, transaction: tx || null })
  },

  async toggleAutoRenew(autoRenew) {
    await delay()
    store.subscription.autoRenew = Boolean(autoRenew)
    store.subscription.auto_renew = Boolean(autoRenew)
    return { ok: true, autoRenew: store.subscription.autoRenew }
  },
}
