import TelegramBot from 'node-telegram-bot-api'

let _bot = null

export function setBot(bot) {
  _bot = bot || null
}

export function getBot() {
  return _bot
}

export function createOptionalNotifier(token) {
  if (!token) return null
  return new TelegramBot(token, { polling: false })
}

export async function sendBotMessage(chatId, text, options = {}) {
  if (!_bot || !chatId) {
    return { sent: false, skipped: true }
  }
  await _bot.sendMessage(chatId, text, options)
  return { sent: true, skipped: false }
}
