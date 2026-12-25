import { fetchTrustedUser, saveTrustedRole, updateUserSettings } from '../../lib/backend'

export async function upsertTelegramUser() {
  const { user } = await fetchTrustedUser()
  return user
}

export async function saveUserRole(telegramUserOrId, role, centerName) {
  const { user } = await saveTrustedRole(role, centerName)
  return user
}

export async function updateNotificationPreferences(telegramId, payload) {
  await updateUserSettings(payload)
}
