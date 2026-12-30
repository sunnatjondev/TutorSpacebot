import { fetchTrustedUser, saveTrustedRole, updateUserSettings } from '../../lib/backend'
import { LS_IS_SUPERADMIN_KEY } from '../../lib/constants'

export async function upsertTelegramUser() {
  const { user, isSuperAdmin } = await fetchTrustedUser()
  try {
    if (isSuperAdmin === true) {
      localStorage.setItem(LS_IS_SUPERADMIN_KEY, 'true')
    } else if (isSuperAdmin === false) {
      localStorage.removeItem(LS_IS_SUPERADMIN_KEY)
    }
  } catch {
    // Ignore storage access errors.
  }
  return user
}

export async function saveUserRole(telegramUserOrId, role, centerName) {
  const { user } = await saveTrustedRole(role, centerName)
  return user
}

export async function updateNotificationPreferences(telegramId, payload) {
  await updateUserSettings(payload)
}
