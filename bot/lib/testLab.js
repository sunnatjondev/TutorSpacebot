import { isSuperAdmin } from '../db.js'

export const TEST_PROFILES = {
  teacher: {
    id: 990000001,
    first_name: 'Test',
    last_name: 'Teacher',
    username: 'test_teacher_lab',
    language_code: 'uz',
  },
  student: {
    id: 990000002,
    first_name: 'Test',
    last_name: 'Student',
    username: 'test_student_lab',
    language_code: 'uz',
  },
  parent: {
    id: 990000003,
    first_name: 'Test',
    last_name: 'Parent',
    username: 'test_parent_lab',
    language_code: 'uz',
  },
  referral: {
    id: 990000004,
    first_name: 'Test',
    last_name: 'Referral',
    username: 'test_referral_lab',
    language_code: 'uz',
  },
}

export const TEST_PROFILE_KEYS = Object.keys(TEST_PROFILES)
export const TEST_TELEGRAM_IDS = TEST_PROFILE_KEYS.map((key) => TEST_PROFILES[key].id)

export function getTestProfileUser(profileKey, realTelegramUser = null) {
  const base = TEST_PROFILES[profileKey]
  if (!base) return null
  return {
    ...base,
    language_code: realTelegramUser?.language_code || base.language_code || 'uz',
  }
}

/**
 * Resolves the effective actor for a request.
 * ONLY the real HMAC-verified SUPERADMIN_TELEGRAM_ID may act as a synthetic test profile.
 * For every other user, the x-test-act-as header is completely ignored.
 */
export function resolveTestActor(realTelegramUser, actAsHeader) {
  if (!realTelegramUser || !isSuperAdmin(realTelegramUser)) {
    return realTelegramUser
  }
  const key = typeof actAsHeader === 'string' ? actAsHeader.trim().toLowerCase() : ''
  if (!key || key === 'admin' || key === 'real') {
    return realTelegramUser
  }
  return getTestProfileUser(key, realTelegramUser) || realTelegramUser
}

/**
 * Extracts a Telegram start / startapp parameter from either a raw token string
 * (e.g. "invite_abc", "ref_12345") or a full https://t.me/... link.
 */
export function extractStartParam(input) {
  if (typeof input !== 'string') return ''
  const trimmed = input.trim()
  if (!trimmed) return ''

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      const param = parsed.searchParams.get('start') || parsed.searchParams.get('startapp')
      return param ? param.trim() : ''
    } catch {
      return ''
    }
  }

  return trimmed
}
