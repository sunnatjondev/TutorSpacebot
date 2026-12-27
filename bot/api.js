import { config, assertServiceSupabaseConfig } from './config.js'
import { createOptionalNotifier, setBot } from './bot.js'
import { startApiServer } from './server.js'

assertServiceSupabaseConfig('api')

if (!config.BOT_TOKEN) {
  throw new Error('BOT_TOKEN is required to verify Telegram initData in api.js.')
}

// Standalone API mode never polls Telegram and never starts cron jobs.
// If BOT_TOKEN is present, attach a non-polling notifier so reminder endpoints keep working.
const notifier = createOptionalNotifier(config.BOT_TOKEN)
setBot(notifier)

const server = startApiServer()
console.log(`TutorSpace API process started (polling=false, crons=false, tz=${config.TIME_ZONE})`)

let shuttingDown = false
async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`API shutting down (${signal})...`)

  const forceTimer = setTimeout(() => {
    console.error('API shutdown timed out; forcing exit')
    process.exit(1)
  }, 10_000)
  forceTimer.unref?.()

  try {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()))
    })
    process.exit(0)
  } catch (err) {
    console.error('API shutdown error:', err)
    process.exit(1)
  }
}

process.on('SIGINT', () => { void shutdown('SIGINT') })
process.on('SIGTERM', () => { void shutdown('SIGTERM') })
process.on('unhandledRejection', (error) => console.error('API unhandled promise rejection:', error))
process.on('uncaughtException', (error) => {
  console.error('API uncaught exception:', error)
  void shutdown('uncaughtException')
})
