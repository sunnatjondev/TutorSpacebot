import { createHmac, timingSafeEqual } from 'node:crypto'
import { config } from './config.js'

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
  const expiresAt = nowSeconds + config.SUPABASE_APP_JWT_TTL_SECONDS
  const header = { alg: 'HS256', typ: 'JWT' }
  const payload = {
    aud: 'authenticated',
    exp: expiresAt,
    iat: nowSeconds,
    iss: 'tutorspace-bot',
    sub: String(userRow.id),
    role: 'authenticated',
    telegram_id: userRow.telegram_id,
    app_role: userRow.role || 'student',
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

export function verifyTelegramInitData(initData) {
  if (typeof initData !== 'string' || !initData) {
    throw createAuthError('Telegram initData is required', 'AUTH_MISSING')
  }

  const params = new URLSearchParams(initData)
  const hash = params.get('hash')
  if (!hash) throw createAuthError('Telegram initData hash is missing', 'AUTH_INVALID')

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

  const authDate = Number(params.get('auth_date') || 0)
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (!authDate || (config.INIT_DATA_MAX_AGE_SECONDS > 0 && nowSeconds - authDate > config.INIT_DATA_MAX_AGE_SECONDS)) {
    throw createAuthError('Telegram initData is expired', 'AUTH_EXPIRED')
  }

  let telegramUser = null
  try {
    telegramUser = JSON.parse(params.get('user') || 'null')
  } catch {
    throw createAuthError('Telegram user payload is invalid', 'AUTH_INVALID')
  }
  if (!telegramUser?.id) throw createAuthError('Telegram user is missing', 'AUTH_INVALID')

  const startParam = params.get('start_param')
  if (startParam) {
    telegramUser.start_param = startParam
  }

  return telegramUser
}
