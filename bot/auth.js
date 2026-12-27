import { createHmac, timingSafeEqual } from 'node:crypto'
import { config } from './config.js'

const HEX_64_REGEX = /^[0-9a-fA-F]{64}$/
const FUTURE_CLOCK_SKEW_SECONDS = 60

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

export function signSupabaseAppJwt(userRow) {
  if (!config.SUPABASE_JWT_SECRET) return null

  const nowSeconds = Math.floor(Date.now() / 1000)
  const ttl = Number.isFinite(config.SUPABASE_APP_JWT_TTL_SECONDS) && config.SUPABASE_APP_JWT_TTL_SECONDS > 0
    ? config.SUPABASE_APP_JWT_TTL_SECONDS
    : 3600
  const expiresAt = nowSeconds + ttl
  const header = { alg: 'HS256', typ: 'JWT' }
  const payload = {
    aud: 'authenticated',
    exp: expiresAt,
    iat: nowSeconds,
    iss: 'tutorspace-bot',
    sub: String(userRow.id),
    role: 'authenticated',
    telegram_id: userRow.telegram_id,
    app_role: userRow.role || null,
    center_id: userRow.center_id || null,
  }

  const unsignedToken = `${base64Url(JSON.stringify(header))}.${base64Url(JSON.stringify(payload))}`
  const signature = createHmac('sha256', config.SUPABASE_JWT_SECRET).update(unsignedToken).digest()
  return {
    accessToken: `${unsignedToken}.${base64Url(signature)}`,
    expiresAt,
  }
}

function createAuthError(message, code) {
  const err = new Error(message)
  err.status = 401
  err.code = code
  return err
}

function getValidatedMaxAgeSeconds() {
  const raw = Number(config.INIT_DATA_MAX_AGE_SECONDS)
  if (!Number.isFinite(raw) || raw <= 0) {
    throw createAuthError('Telegram initData expiration policy is misconfigured', 'AUTH_CONFIG_INVALID')
  }
  return raw
}

export function verifyTelegramInitData(initData) {
  if (typeof initData !== 'string' || !initData) {
    throw createAuthError('Telegram initData is required', 'AUTH_MISSING')
  }

  if (!config.BOT_TOKEN) {
    const err = new Error('BOT_TOKEN is not configured')
    err.status = 500
    err.code = 'AUTH_CONFIG_INVALID'
    throw err
  }

  const maxAgeSeconds = getValidatedMaxAgeSeconds()

  const params = new URLSearchParams(initData)
  const hash = params.get('hash')
  if (!hash || !HEX_64_REGEX.test(hash)) {
    throw createAuthError('Telegram initData hash is invalid', 'AUTH_INVALID')
  }

  params.delete('hash')

  const dataCheckString = Array.from(params.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')

  const secretKey = createHmac('sha256', 'WebAppData').update(config.BOT_TOKEN).digest()
  const calculatedHash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex')
  const expected = Buffer.from(hash, 'hex')
  const actual = Buffer.from(calculatedHash, 'hex')

  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw createAuthError('Telegram initData hash is invalid', 'AUTH_INVALID')
  }

  const authDateRaw = params.get('auth_date')
  const authDate = Number(authDateRaw)
  const nowSeconds = Math.floor(Date.now() / 1000)

  if (!authDateRaw || !Number.isInteger(authDate) || authDate <= 0) {
    throw createAuthError('Telegram initData auth_date is invalid', 'AUTH_INVALID')
  }

  if (authDate > nowSeconds + FUTURE_CLOCK_SKEW_SECONDS) {
    throw createAuthError('Telegram initData auth_date is in the future', 'AUTH_INVALID')
  }

  if (nowSeconds - authDate > maxAgeSeconds) {
    throw createAuthError('Telegram initData is expired', 'AUTH_EXPIRED')
  }

  let telegramUser = null
  try {
    telegramUser = JSON.parse(params.get('user') || 'null')
  } catch {
    throw createAuthError('Telegram user payload is invalid', 'AUTH_INVALID')
  }
  if (!telegramUser?.id || !Number.isFinite(Number(telegramUser.id))) {
    throw createAuthError('Telegram user is missing', 'AUTH_INVALID')
  }

  const startParam = params.get('start_param')
  if (startParam) {
    telegramUser.start_param = startParam
  }

  return telegramUser
}
