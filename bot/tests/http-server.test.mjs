import { describe, it, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createApiServer, getAllowedOrigins } from '../server.js'
import { verifyTelegramInitData } from '../auth.js'
import { config } from '../config.js'
import { resetRateLimits, checkIpRateLimit, checkRateLimit } from '../rateLimiter.js'

const TEST_BOT_TOKEN = 'test-http-bot-token-123456'

function signInitData(authDateSeconds, user = { id: 424242, first_name: 'HttpTest' }, token = TEST_BOT_TOKEN) {
  const params = new URLSearchParams({
    auth_date: String(authDateSeconds),
    user: JSON.stringify(user),
  })
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(token).digest()
  const hash = createHmac('sha256', secret).update(dataCheckString).digest('hex')
  params.set('hash', hash)
  return params.toString()
}

async function withServer(options, fn) {
  const server = createApiServer(options)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const baseUrl = `http://127.0.0.1:${address.port}`
  try {
    await fn(baseUrl)
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())))
  }
}

describe('HTTP API Server Security & Edge Cases', () => {
  afterEach(() => {
    resetRateLimits()
  })

  it('enforces exact CORS origins, omits unknown origins, adds Vary: Origin, and restricts localhost in production', () => {
    const prevEnv = process.env.NODE_ENV
    const prevWebapp = config.WEBAPP_URL
    const prevOrigin = config.WEBAPP_ORIGIN
    try {
      config.WEBAPP_URL = 'https://app.tutorspace.uz'
      config.WEBAPP_ORIGIN = 'https://preview.tutorspace.uz'

      process.env.NODE_ENV = 'development'
      const devOrigins = getAllowedOrigins()
      assert.equal(devOrigins.includes('https://app.tutorspace.uz'), true)
      assert.equal(devOrigins.includes('https://preview.tutorspace.uz'), true)
      assert.equal(devOrigins.includes('http://localhost:5173'), true)

      process.env.NODE_ENV = 'production'
      const prodOrigins = getAllowedOrigins()
      assert.equal(prodOrigins.includes('https://app.tutorspace.uz'), true)
      assert.equal(prodOrigins.includes('http://localhost:5173'), false)
      assert.equal(prodOrigins.includes('http://127.0.0.1:5173'), false)
    } finally {
      process.env.NODE_ENV = prevEnv
      config.WEBAPP_URL = prevWebapp
      config.WEBAPP_ORIGIN = prevOrigin
    }
  })

  it('returns empty 204 for OPTIONS, reflects allowed origin, omits unknown origin, and serves GET /health', async () => {
    const prevWebapp = config.WEBAPP_URL
    config.WEBAPP_URL = 'https://app.tutorspace.uz'
    try {
      await withServer({ routes: {} }, async (baseUrl) => {
        const optAllowed = await fetch(`${baseUrl}/api/teacher/dashboard`, {
          method: 'OPTIONS',
          headers: { Origin: 'https://app.tutorspace.uz' },
        })
        assert.equal(optAllowed.status, 204)
        assert.equal(optAllowed.headers.get('access-control-allow-origin'), 'https://app.tutorspace.uz')
        assert.equal(optAllowed.headers.get('vary'), 'Origin')
        assert.equal(await optAllowed.text(), '')

        const optDenied = await fetch(`${baseUrl}/api/teacher/dashboard`, {
          method: 'OPTIONS',
          headers: { Origin: 'https://evil.example.com' },
        })
        assert.equal(optDenied.status, 204)
        assert.equal(optDenied.headers.get('access-control-allow-origin'), null)
        assert.equal(optDenied.headers.get('vary'), 'Origin')

        const health = await fetch(`${baseUrl}/health`)
        assert.equal(health.status, 200)
        const healthBody = await health.json()
        assert.equal(healthBody.ok, true)
        assert.ok(healthBody.timestamp)
      })
    } finally {
      config.WEBAPP_URL = prevWebapp
    }
  })

  it('rejects null/array/invalid JSON (400), oversized body >1 MB (413), and unknown routes/methods (404/405)', async () => {
    await withServer({
      routes: {
        '/api/echo': async (_user, body) => ({ ok: true, body }),
      },
      verifyInitData: () => ({ id: 1, first_name: 'Ok' }),
    }, async (baseUrl) => {
      const getRes = await fetch(`${baseUrl}/api/echo`, { method: 'GET' })
      assert.equal(getRes.status, 405)

      const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(notFoundRes.status, 404)

      for (const badBody of ['null', '[]', '"hello"', '{bad json']) {
        const res = await fetch(`${baseUrl}/api/echo`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: badBody,
        })
        assert.equal(res.status, 400, `Expected 400 for body ${badBody}`)
      }

      const bigBody = JSON.stringify({ pad: 'a'.repeat(1_050_000) })
      const tooBigRes = await fetch(`${baseUrl}/api/echo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bigBody,
      })
      assert.equal(tooBigRes.status, 413)
    })
  })

  it('accepts tma header or body initData and rejects missing, expired, invalid, and future auth_date with 401', async () => {
    const prevToken = config.BOT_TOKEN
    config.BOT_TOKEN = TEST_BOT_TOKEN
    try {
      await withServer({
        routes: {
          '/api/whoami': async (tgUser) => ({ ok: true, id: tgUser.id }),
        },
      }, async (baseUrl) => {
        const nowSec = Math.floor(Date.now() / 1000)
        const validInitData = signInitData(nowSec, { id: 888999, first_name: 'Valid' })

        const viaHeader = await fetch(`${baseUrl}/api/whoami`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `tma ${validInitData}`,
          },
          body: '{}',
        })
        assert.equal(viaHeader.status, 200)
        assert.equal((await viaHeader.json()).id, 888999)

        const viaBody = await fetch(`${baseUrl}/api/whoami`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData: validInitData }),
        })
        assert.equal(viaBody.status, 200)
        assert.equal((await viaBody.json()).id, 888999)

        const missing = await fetch(`${baseUrl}/api/whoami`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        })
        assert.equal(missing.status, 401)
        assert.equal((await missing.json()).code, 'AUTH_MISSING')

        const futureData = signInitData(nowSec + 600, { id: 1, first_name: 'Future' })
        const futureRes = await fetch(`${baseUrl}/api/whoami`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `tma ${futureData}`,
          },
          body: '{}',
        })
        assert.equal(futureRes.status, 401)
        assert.equal((await futureRes.json()).code, 'AUTH_INVALID')

        const expiredData = signInitData(nowSec - config.INIT_DATA_MAX_AGE_SECONDS - 120)
        const expiredRes = await fetch(`${baseUrl}/api/whoami`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `tma ${expiredData}`,
          },
          body: '{}',
        })
        assert.equal(expiredRes.status, 401)
        assert.equal((await expiredRes.json()).code, 'AUTH_EXPIRED')
      })

      const prevMaxAge = config.INIT_DATA_MAX_AGE_SECONDS
      try {
        config.INIT_DATA_MAX_AGE_SECONDS = 0
        assert.throws(
          () => verifyTelegramInitData(signInitData(Math.floor(Date.now() / 1000))),
          (e) => e.status === 500 || e.status === 401
        )
        config.INIT_DATA_MAX_AGE_SECONDS = Number.NaN
        assert.throws(
          () => verifyTelegramInitData(signInitData(Math.floor(Date.now() / 1000))),
          (e) => e.status === 500 || e.status === 401
        )
      } finally {
        config.INIT_DATA_MAX_AGE_SECONDS = prevMaxAge
      }
    } finally {
      config.BOT_TOKEN = prevToken
    }
  })

  it('masks internal 500 errors and preserves 403/code error responses', async () => {
    await withServer({
      routes: {
        '/api/secret-crash': async () => {
          throw new Error('FATAL: password authentication failed for postgres://secret')
        },
        '/api/forbidden': async () => {
          const err = new Error('Forbidden by policy')
          err.status = 403
          err.code = 'POLICY_BLOCK'
          throw err
        },
      },
      verifyInitData: () => ({ id: 1, first_name: 'Ok' }),
    }, async (baseUrl) => {
      const crashRes = await fetch(`${baseUrl}/api/secret-crash`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(crashRes.status, 500)
      const crashJson = await crashRes.json()
      assert.equal(crashJson.error, 'Internal server error')
      assert.equal(JSON.stringify(crashJson).includes('postgres://secret'), false)

      const forbRes = await fetch(`${baseUrl}/api/forbidden`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(forbRes.status, 403)
      const forbJson = await forbRes.json()
      assert.equal(forbJson.code, 'POLICY_BLOCK')
    })
  })

  it('enforces IP and per-route rate limits with HTTP 429', async () => {
    await withServer({
      routes: {
        '/api/teacher/remind-debtors': async () => ({ ok: true }),
      },
      verifyInitData: () => ({ id: 555, first_name: 'Rate' }),
    }, async (baseUrl) => {
      for (let i = 0; i < 5; i++) {
        const res = await fetch(`${baseUrl}/api/teacher/remind-debtors`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        })
        assert.equal(res.status, 200)
      }
      const blocked = await fetch(`${baseUrl}/api/teacher/remind-debtors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(blocked.status, 429)
    })

    resetRateLimits()
    assert.equal(checkRateLimit(99, '/api/teacher/remind-debtors'), true)
    assert.equal(checkIpRateLimit('203.0.113.9'), true)
    for (let i = 0; i < 119; i++) {
      assert.equal(checkIpRateLimit('203.0.113.9'), true)
    }
    assert.equal(checkIpRateLimit('203.0.113.9'), false)
  })
})
