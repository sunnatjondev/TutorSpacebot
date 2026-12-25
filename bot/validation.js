import { z } from 'zod'

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const NUMERIC_STRING_REGEX = /^-?\d+(\.\d+)?$/
const TIME_HH_MM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/

const strictUuid = z.string().regex(UUID_REGEX, 'must be a valid UUID')
const strictBoolean = z.boolean()

const finiteNumber = z
  .union([
    z.number(),
    z.string().trim().regex(NUMERIC_STRING_REGEX, 'must be a valid finite number').transform(Number),
  ])
  .pipe(z.number().finite('must be a finite number'))

const nonNegativeNumber = finiteNumber.pipe(z.number().min(0, 'must be >= 0'))
const positiveNumber = finiteNumber.pipe(z.number().gt(0, 'must be > 0'))

const optionalEmptyToUndefinedNonNegative = z.preprocess(
  (value) => (value === '' || value === null ? undefined : value),
  nonNegativeNumber.optional()
)

const monthSchema = finiteNumber.pipe(z.number().int('must be an integer').min(1, 'must be between 1 and 12').max(12, 'must be between 1 and 12'))
const yearSchema = finiteNumber.pipe(z.number().int('must be an integer').min(2000, 'must be between 2000 and 2100').max(2100, 'must be between 2000 and 2100'))
const billingDaySchema = finiteNumber.pipe(z.number().int('must be an integer').min(1, 'must be between 1 and 31').max(31, 'must be between 1 and 31'))
const dayOfWeekSchema = finiteNumber.pipe(z.number().int('must be an integer').min(0, 'must be between 0 and 6').max(6, 'must be between 0 and 6'))
const durationMinSchema = finiteNumber.pipe(z.number().int('must be an integer').min(1, 'must be >= 1').max(720, 'must be <= 720'))
const capacitySchema = finiteNumber.pipe(z.number().int('must be an integer').min(1, 'must be >= 1').max(1000, 'must be <= 1000'))

const salaryTypeSchema = z.enum(['fixed', 'percent'])

const scheduleTemplateItemSchema = z.object({
  dayOfWeek: dayOfWeekSchema,
  time: z.string().regex(TIME_HH_MM_REGEX, 'time must be in HH:MM format'),
})

function validateSalaryRateByType(data, ctx) {
  if (data.salary_type === 'percent' && data.salary_rate !== undefined && data.salary_rate > 100) {
    ctx.addIssue({
      code: 'custom',
      path: ['salary_rate'],
      message: 'must be <= 100 when salary_type is percent',
    })
  }
}

export const validationSchemas = {
  '/api/auth/session': z.object({}),
  '/api/auth/role': z.object({
    role: z.enum(['admin', 'teacher', 'student', 'parent']),
    centerName: z.string().max(120).nullable().optional(),
  }),
  '/api/auth/invite/join': z.object({
    inviteToken: z.string().min(1),
  }),
  '/api/auth/teacher-invite/join': z.object({
    token: z.string().min(1),
  }),
  '/api/auth/student-claim/join': z.object({
    claimToken: z.string().min(1),
  }),

  '/api/admin/dashboard': z.object({
    month: monthSchema.optional(),
    year: yearSchema.optional(),
  }),
  '/api/admin/teachers': z.object({}),
  '/api/admin/teachers/update': z
    .object({
      teacherId: strictUuid,
      salary_type: salaryTypeSchema.optional(),
      salary_rate: nonNegativeNumber.optional(),
    })
    .superRefine(validateSalaryRateByType),
  '/api/admin/teachers/invite': z
    .object({
      salary_type: salaryTypeSchema.optional(),
      salary_rate: nonNegativeNumber.optional(),
    })
    .superRefine(validateSalaryRateByType),
  '/api/admin/rooms': z.object({}),
  '/api/admin/rooms/create': z.object({
    name: z.string().trim().min(1),
    capacity: capacitySchema.optional(),
    color: z.string().nullable().optional(),
  }),
  '/api/admin/rooms/delete': z.object({
    roomId: strictUuid,
  }),
  '/api/admin/payroll': z.object({
    month: monthSchema.optional(),
    year: yearSchema.optional(),
  }),
  '/api/admin/payroll/mark-paid': z.object({
    teacherId: strictUuid,
    month: monthSchema,
    year: yearSchema,
    amount: nonNegativeNumber.optional(), // Accepted for backward compat, ignored server-side
    status: z.enum(['pending', 'paid']).optional(),
  }),

  '/api/teacher/dashboard': z.object({
    month: monthSchema.optional(),
    year: yearSchema.optional(),
  }),
  '/api/teacher/groups': z.object({}),
  '/api/teacher/payments': z.object({
    filter: z.enum(['all', 'paid', 'unpaid']).optional(),
  }),
  '/api/teacher/payments/generate': z.object({}),
  '/api/teacher/schedule': z.object({
    weekStart: finiteNumber.nullable().optional(),
    all: strictBoolean.optional(),
  }),
  '/api/teacher/remind-debtors': z.object({
    month: monthSchema.optional(),
    year: yearSchema.optional(),
  }),
  '/api/teacher/remind-student': z.object({
    paymentId: strictUuid,
  }),
  '/api/teacher/analytics': z.object({}),
  '/api/teacher/export': z.object({
    type: z.enum(['payments', 'students']).optional(),
  }),
  '/api/teacher/my-salary': z.object({
    month: monthSchema.optional(),
    year: yearSchema.optional(),
  }),

  '/api/groups/create': z.object({
    name: z.string().trim().min(1),
    subject: z.string().nullable().optional(),
    roomId: strictUuid.nullable().optional(),
    teacherId: strictUuid.nullable().optional(),
    color: z.string().nullable().optional(),
    billing_day: billingDaySchema.nullable().optional(),
    price_per_month: nonNegativeNumber.nullable().optional(),
  }),
  '/api/groups/delete': z.object({
    groupId: strictUuid,
  }),
  '/api/groups/update': z.object({
    groupId: strictUuid,
    name: z.string().trim().min(1).optional(),
    subject: z.string().nullable().optional(),
    color: z.string().nullable().optional(),
    telegram_group_link: z.string().nullable().optional(),
    billing_day: billingDaySchema.nullable().optional(),
    price_per_month: nonNegativeNumber.nullable().optional(),
    schedule_template: z.array(scheduleTemplateItemSchema).max(21).nullable().optional(),
    roomId: strictUuid.nullable().optional(),
    teacherId: strictUuid.nullable().optional(),
  }),
  '/api/groups/detail': z.object({
    groupId: strictUuid,
  }),
  '/api/groups/homework': z.object({
    groupId: strictUuid,
  }),
  '/api/groups/homework/create': z.object({
    groupId: strictUuid,
    title: z.string().trim().min(1),
    dueDate: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
  }),
  '/api/groups/homework/delete': z.object({
    homeworkId: strictUuid,
  }),
  '/api/groups/attendance': z.object({
    sessionId: strictUuid,
    studentId: strictUuid,
    present: strictBoolean,
  }),
  '/api/groups/day-attendance': z.object({
    groupId: strictUuid,
    date: z.string().nullable().optional(),
    startDate: z.string().nullable().optional(),
    endDate: z.string().nullable().optional(),
  }),
  '/api/groups/monthly-stats': z.object({
    groupId: strictUuid,
  }),

  '/api/students/create': z.object({
    name: z.string().trim().min(1),
    contact: z.string().nullable().optional(),
    groupIds: z.array(strictUuid).min(1),
    monthlyRate: optionalEmptyToUndefinedNonNegative,
  }),
  '/api/students/remove': z.object({
    groupId: strictUuid,
    studentId: strictUuid,
  }),
  '/api/students/rate': z.object({
    groupId: strictUuid,
    studentId: strictUuid,
    amount: positiveNumber,
  }),

  '/api/sessions/create': z.object({
    groupId: strictUuid,
    scheduledAt: z.string().min(1),
    durationMin: durationMinSchema.optional(),
  }),
  '/api/sessions/update': z.object({
    sessionId: strictUuid,
    status: z.enum(['upcoming', 'ongoing', 'done', 'cancelled']).optional(),
    notes: z.string().nullable().optional(),
  }),
  '/api/sessions/delete': z.object({
    sessionId: strictUuid,
  }),

  '/api/payments/mark-paid': z.object({
    paymentId: strictUuid,
    method: z.enum(['cash', 'card', 'transfer']).optional(),
    note: z.string().max(500).nullable().optional(),
  }),
  '/api/payments/create': z.object({
    studentId: strictUuid,
    groupId: strictUuid,
    teacherId: strictUuid.optional(), // Ignored server-side; derived from group.teacher_id
    amount: positiveNumber,
    month: monthSchema,
    year: yearSchema.optional(),
  }),

  '/api/student/dashboard': z.object({
    studentId: strictUuid.nullable().optional(),
  }),
  '/api/student/groups': z.object({
    studentId: strictUuid.nullable().optional(),
  }),
  '/api/student/payments': z.object({
    studentId: strictUuid.nullable().optional(),
  }),
  '/api/student/schedule': z.object({
    weekStart: finiteNumber.nullable().optional(),
    studentId: strictUuid.nullable().optional(),
    all: strictBoolean.optional(),
  }),
  '/api/student/homework': z.object({
    studentId: strictUuid.nullable().optional(),
  }),
  '/api/student/homework/done': z.object({
    submissionId: strictUuid,
    done: strictBoolean,
  }),

  '/api/parent/children': z.object({}),
  '/api/parent/invites/create': z.object({
    studentId: strictUuid.nullable().optional(),
    centerId: strictUuid.nullable().optional(),
    groupId: strictUuid.nullable().optional(),
  }),

  '/api/billing/create-order': z.object({
    planId: z.string().trim().min(1),
  }),
  '/api/billing/submit-payment': z.object({
    orderId: strictUuid,
    note: z.string().max(500).nullable().optional(),
  }),
  '/api/billing/cancel-order': z.object({
    orderId: strictUuid,
  }),
  '/api/billing/status': z.object({}),
  '/api/billing/auto-renew': z.object({
    autoRenew: strictBoolean,
  }),

  '/api/user/settings': z.object({
    lesson_reminders_enabled: strictBoolean.optional(),
    payment_alerts_enabled: strictBoolean.optional(),
  }),
  '/api/user/delete': z.object({
    transferOwnerId: strictUuid.nullable().optional(),
    confirmDeleteCenter: strictBoolean.optional(),
  }),
}

export function validate(body, schema) {
  const result = schema.safeParse(body ?? {})
  if (!result.success) {
    const firstIssue = result.error.issues[0]
    const path = firstIssue?.path?.length ? firstIssue.path.join('.') : 'body'
    const message = `${path}: ${firstIssue?.message || 'Invalid request payload'}`
    console.error('Validation error:', message)
    const err = new Error(message)
    err.status = 400
    err.code = 'VALIDATION_ERROR'
    err.issues = result.error.issues
    throw err
  }
  return result.data
}
