import TelegramBot from 'node-telegram-bot-api'
import { config, assertServiceSupabaseConfig } from './config.js'
import { supabase } from './db.js'
import { startCronJobs } from './cron.js'
import { setBot } from './bot.js'

assertServiceSupabaseConfig('worker')

if (!config.BOT_TOKEN) {
  throw new Error('BOT_TOKEN is required. Add it to bot/.env or ../bot.env before starting the worker.')
}

// Worker only sends messages, NO polling to avoid conflicting with the bot process
const bot = new TelegramBot(config.BOT_TOKEN, { polling: false })
setBot(bot)

console.log(`TutorSpace Background Worker started (polling=false, tz=${config.TIME_ZONE})`)
console.log('Supabase connected for crons (service_role)')

const cronHandle = startCronJobs(bot, supabase)

let shuttingDown = false
async function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Worker shutting down (${signal})...`)

  const forceTimer = setTimeout(() => {
    console.error('Worker shutdown timed out; forcing exit')
    process.exit(1)
  }, 10_000)
  forceTimer.unref?.()

  try {
    if (cronHandle?.stop) {
      await cronHandle.stop()
    }
    process.exit(0)
  } catch (err) {
    console.error('Worker shutdown error:', err)
    process.exit(1)
  }
}

process.on('SIGINT', () => { void shutdown('SIGINT') })
process.on('SIGTERM', () => { void shutdown('SIGTERM') })
process.on('unhandledRejection', (error) => console.error('Worker unhandled promise rejection:', error))
process.on('uncaughtException', (error) => {
  console.error('Worker uncaught exception:', error)
  void shutdown('uncaughtException')
})
