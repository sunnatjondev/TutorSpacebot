import TelegramBot from 'node-telegram-bot-api'
import { setBot } from './bot.js'
import { supabase, requireServiceSupabase, upsertTrustedTelegramUser, isSuperAdmin } from './db.js'
import { hasSupabase, config, assertServiceSupabaseConfig } from './config.js'
import { startCronJobs } from './cron.js'
import { autoCompleteExpiredSessions } from './services/sessionService.js'
import { assertCanAddStudent, ensureTrialSubscriptionForCenter } from './services/subscriptionService.js'
import { startApiServer } from './server.js'
import { escapeHtml, escapeMarkdown, buildTelegramUserPayload } from './helpers.js'
import { t } from './i18n.js'

const BOT_TOKEN = config.BOT_TOKEN
const BOT_USERNAME = config.BOT_USERNAME
const WEBAPP_URL = config.WEBAPP_URL
const ADMIN_TELEGRAM_ID = config.ADMIN_TELEGRAM_ID

if (!BOT_TOKEN) {
  throw new Error('BOT_TOKEN is required. Add it to bot/.env or ../bot.env before starting the bot.')
}

assertServiceSupabaseConfig('bot')

const bot = new TelegramBot(BOT_TOKEN, { polling: true })

console.log(`TutorSpace Bot ${BOT_USERNAME} is running (tz=${config.TIME_ZONE})`)
console.log('Mini App URL:', WEBAPP_URL)
console.log('Supabase:', hasSupabase ? config.SUPABASE_URL : 'disabled')

const cronHandle = config.RUN_CRONS ? startCronJobs(bot, supabase) : null
if (!config.RUN_CRONS) {
  console.log('Cron jobs disabled in index.js (RUN_CRONS=false)')
}
setBot(bot)

bot.setMyCommands([
  { command: 'start', description: '🚀 Open TutorSpace App / Ilovani ochish' },
  { command: 'schedule', description: '📅 Schedule & Lessons / Darslar jadvali' },
  { command: 'stats', description: '📊 Statistics / Statistika' },
  { command: 'myref', description: '🔗 Referral program / Referal havola' },
  { command: 'setlang', description: '🌐 Change language / Tilni o\'zgartirish' },
  { command: 'help', description: '❓ Help / Yordam' },
]).catch((e) => console.error('setMyCommands error:', e.message))

const apiServer = config.RUN_API ? startApiServer() : null
if (!config.RUN_API) {
  console.log('API server disabled in index.js (RUN_API=false)')
}

async function getUserRow(telegramId) {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id, role, center_id, first_name, last_name, language, awaiting_receipt_tx_id')
      .eq('telegram_id', telegramId)
      .is('deactivated_at', null)
      .limit(1)
      .maybeSingle()
    if (error) throw error
    return data
  } catch (err) {
    console.error('getUserRow error:', err)
    return null
  }
}

async function editAdminReviewMessage(message, suffix) {
  if (!message) return
  try {
    if (message.photo || message.document) {
      const nextCaption = `${message.caption || ''}\n\n${suffix}`.slice(0, 1024)
      await bot.editMessageCaption(nextCaption, {
        chat_id: message.chat.id,
        message_id: message.message_id,
      })
    } else {
      await bot.editMessageText(`${message.text || ''}\n\n${suffix}`, {
        chat_id: message.chat.id,
        message_id: message.message_id,
      })
    }
  } catch (err) {
    console.error('editAdminReviewMessage error:', err.message)
  }
}

async function notifySuperAdminOfPayment(txId) {
  if (!ADMIN_TELEGRAM_ID) return
  requireServiceSupabase()

  const { data: tx, error } = await supabase
    .from('billing_transactions')
    .select(`
      id, center_id, amount, status, reference_code, receipt_file_id, receipt_type, receipt_note,
      center:centers(name),
      plan:subscription_plans(name_uz, name_ru, slug),
      payer:users!billing_transactions_requested_by_fkey(first_name, last_name, username, telegram_id, language),
      teacher:users!billing_transactions_teacher_id_fkey(first_name, last_name, username, telegram_id, language)
    `)
    .eq('id', txId)
    .single()

  if (error || !tx) {
    console.error('notifySuperAdminOfPayment error:', error?.message || 'tx not found')
    return
  }

  const payer = tx.payer || tx.teacher || {}
  const payerName = escapeHtml(`${payer.first_name || ''} ${payer.last_name || ''}`.trim() || 'User')
  const usernameLine = payer.username ? ` (@${escapeHtml(payer.username)})` : ''
  const centerName = escapeHtml(tx.center?.name || 'Center')
  const planName = escapeHtml(tx.plan?.name_uz || tx.plan?.slug || 'Plan')
  const amountStr = Number(tx.amount || 0).toLocaleString('ru-RU')
  const ref = escapeHtml(tx.reference_code || tx.id.slice(0, 8))
  const noteLine = tx.receipt_note ? `\nIzoh: <i>${escapeHtml(tx.receipt_note)}</i>` : ''

  const caption =
    `📝 <b>Yangi obuna to'lovi!</b>\n\n` +
    `Markaz: <b>${centerName}</b>\n` +
    `Egasi: <a href="tg://user?id=${payer.telegram_id || 0}">${payerName}</a>${usernameLine}\n` +
    `Tarif: <b>${planName}</b>\n` +
    `Summa: <b>${amountStr} UZS</b>\n` +
    `Kod: <code>${ref}</code>` +
    noteLine +
    `\n\nIltimos, to'lovni tekshiring va tasdiqlang:`

  const replyMarkup = {
    inline_keyboard: [[
      { text: '✅ Tasdiqlash', callback_data: `p2p_approve_${tx.id}` },
      { text: '❌ Rad etish', callback_data: `p2p_reject_${tx.id}` },
    ]],
  }

  if (tx.receipt_file_id && tx.receipt_type === 'photo') {
    await bot.sendPhoto(ADMIN_TELEGRAM_ID, tx.receipt_file_id, {
      caption: caption.slice(0, 1024),
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    })
  } else if (tx.receipt_file_id && tx.receipt_type === 'document') {
    await bot.sendDocument(ADMIN_TELEGRAM_ID, tx.receipt_file_id, {
      caption: caption.slice(0, 1024),
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    })
  } else {
    await bot.sendMessage(ADMIN_TELEGRAM_ID, caption, {
      parse_mode: 'HTML',
      reply_markup: replyMarkup,
    })
  }
}

function sendStatsUnavailable(chatId, lang = 'uz') {
  return bot.sendMessage(chatId, t(lang, 'stats_unavailable'))
}

async function sendAppButton(chatId, firstName, lang = 'uz') {
  const name = escapeHtml(firstName || 'User')
  return bot.sendMessage(chatId, t(lang, 'welcome_app', name), {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
    },
  })
}

bot.onText(/\/start/, async (msg) => {
  const chat = msg.chat
  const user = msg.from
  const text = msg.text || ''
  
  let userRow = await getUserRow(user.id)
  const lang = userRow?.language || 'uz'

  const parts = text.split(' ')
  const startParam = parts.length > 1 ? parts[1] : null

  if (startParam && startParam.startsWith('invite_') && supabase) {
    const inviteToken = startParam.replace('invite_', '')

    try {
      const { data: group } = await supabase
        .from('groups')
        .select('id, name, teacher_id, center_id')
        .eq('invite_token', inviteToken)
        .maybeSingle()

      if (!group) {
        await bot.sendMessage(chat.id, t(lang, 'not_found_invite'))
        return
      }

      if (group.center_id) {
        try {
          await assertCanAddStudent(group.center_id, userRow?.id || null)
        } catch (limitErr) {
          const limitMsg = limitErr.message === 'subscription_expired'
            ? (lang === 'ru' ? '⚠️ Подписка этого учебного центра истекла. Свяжитесь с преподавателем.' : "⚠️ Ushbu o'quv markazining obunasi tugagan. O'qituvchi bilan bog'laning.")
            : (lang === 'ru' ? '⚠️ Достигнут лимит учеников в тарифе этого центра. Свяжитесь с преподавателем.' : "⚠️ Markaz tarifidagi o'quvchilar limitiga yetilgan. O'qituvchi bilan bog'laning.")
          await bot.sendMessage(chat.id, limitMsg)
          return
        }
      }

      if (!userRow) {
        const { data: newUser } = await supabase
          .from('users')
          .upsert({ ...buildTelegramUserPayload(user), role: 'student' }, { onConflict: 'telegram_id' })
          .select()
          .single()
        userRow = newUser
      }

      const { data: existingMember } = await supabase
        .from('group_members')
        .select('id')
        .eq('group_id', group.id)
        .eq('student_id', userRow.id)
        .maybeSingle()

      if (!existingMember) {
        await supabase.from('group_members').insert({ group_id: group.id, student_id: userRow.id })
      }

      const now = new Date()
      const month = now.getMonth() + 1
      const year = now.getFullYear()

      const { data: existingPayment } = await supabase
        .from('payments')
        .select('id')
        .eq('student_id', userRow.id)
        .eq('group_id', group.id)
        .eq('period_month', month)
        .eq('period_year', year)
        .maybeSingle()

      if (!existingPayment) {
        await supabase.from('payments').insert({
          student_id: userRow.id,
          group_id: group.id,
          teacher_id: group.teacher_id,
          amount: 0,
          period_month: month,
          period_year: year,
          status: 'unpaid'
        })
      }

      await bot.sendMessage(chat.id, t(lang, 'welcome_student', userRow.first_name, escapeHtml(group.name)), {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
        },
      })
      return
    } catch (err) {
      await bot.sendMessage(chat.id, t(lang, 'error_occurred'))
      return
    }
  }

  if (startParam && startParam.startsWith('claim_') && supabase) {
    const claimToken = startParam.replace('claim_', '')
    try {
      if (!/^[A-Za-z0-9_-]{16,128}$/.test(claimToken)) {
        throw new Error('Invalid claim link')
      }

      const now = new Date().toISOString()
      const { data: claim, error: claimLookupError } = await supabase
        .from('student_claim_tokens')
        .select('token, student_id, student:users!student_id(id, telegram_id, first_name)')
        .eq('token', claimToken)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .maybeSingle()

      if (claimLookupError) throw claimLookupError
      if (!claim?.student || claim.student.telegram_id != null) {
        await bot.sendMessage(chat.id, t(lang, 'not_found_invite'))
        return
      }

      if (userRow?.id && userRow.id !== claim.student_id) {
        await bot.sendMessage(chat.id, t(lang, 'error_occurred'))
        return
      }

      const { data: claimed, error: claimError } = await supabase
        .from('student_claim_tokens')
        .update({ claimed_at: now, claimed_by_telegram_id: user.id })
        .eq('token', claimToken)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .select('student_id')
        .maybeSingle()

      if (claimError || !claimed) {
        await bot.sendMessage(chat.id, t(lang, 'not_found_invite'))
        return
      }

      await supabase
        .from('users')
        .update({
          ...buildTelegramUserPayload(user),
          role: 'student',
          updated_at: now,
        })
        .eq('id', claimed.student_id)
        .is('telegram_id', null)

      await bot.sendMessage(
        chat.id,
        t(lang, 'welcome_student', claim.student.first_name, escapeHtml('TutorSpace')),
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
          },
        }
      )
      return
    } catch (err) {
      console.error('Student claim error:', err.message)
      await bot.sendMessage(chat.id, t(lang, 'error_occurred'))
      return
    }
  }

  if (startParam && startParam.startsWith('parent_') && supabase) {
    const token = startParam.replace('parent_', '')

    try {
      if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
        throw new Error('Invalid parent invitation')
      }

      const now = new Date().toISOString()
      const { data: invite, error: inviteError } = await supabase
        .from('parent_invites')
        .select('token, student_id, center_id, student:users!student_id(id, first_name, last_name, telegram_id)')
        .eq('token', token)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .maybeSingle()

      if (inviteError) throw inviteError
      if (!invite?.student) throw new Error('Parent invitation is invalid or expired')
      if (Number(invite.student.telegram_id) === Number(user.id)) {
        const error = new Error('A student cannot claim their own parent invitation')
        error.userMessageKey = 'parent_invite_same_account'
        throw error
      }

      if (!userRow) {
        const { data: newUser, error: createError } = await supabase
          .from('users')
          .upsert({ ...buildTelegramUserPayload(user), role: 'parent' }, { onConflict: 'telegram_id' })
          .select()
          .single()
        if (createError) throw createError
        userRow = newUser
      } else if (!userRow.role) {
        const { data: updatedUser, error: updateError } = await supabase
          .from('users')
          .update({ role: 'parent' })
          .eq('id', userRow.id)
          .select()
          .single()
        if (updateError) throw updateError
        userRow = updatedUser
      } else if (userRow.role !== 'parent') {
        const error = new Error('This Telegram account already has another role')
        error.userMessageKey = 'parent_invite_role_conflict'
        throw error
      }

      const { data: claimedInvite, error: claimError } = await supabase
        .from('parent_invites')
        .update({ claimed_at: now, claimed_by: userRow.id })
        .eq('token', token)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .select('student_id, center_id')
        .maybeSingle()
      if (claimError) throw claimError
      if (!claimedInvite) throw new Error('Parent invitation is invalid or already used')

      const relationPayload = {
        parent_id: userRow.id,
        student_id: claimedInvite.student_id,
        center_id: claimedInvite.center_id || invite.center_id || null,
      }

      const { error: relationError } = await supabase.from('parent_relations').insert(relationPayload)
      if (relationError && relationError.code !== '23505') throw relationError

      const studentName = `${invite.student.first_name} ${invite.student.last_name || ''}`.trim()
      await bot.sendMessage(chat.id, t(lang, 'parent_welcome', studentName), {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
        },
      })
      return
    } catch (err) {
      console.error('Parent invitation error:', err.message)
      await bot.sendMessage(chat.id, t(lang, err.userMessageKey || 'error_occurred'))
      return
    }
  }

  if (startParam && startParam.startsWith('join_teacher_') && supabase) {
    const token = startParam.replace('join_teacher_', '')
    try {
      const now = new Date().toISOString()
      const { data: invite, error: inviteError } = await supabase
        .from('teacher_invites')
        .update({ claimed_at: now })
        .eq('token', token)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .select('*')
        .maybeSingle()

      if (inviteError || !invite || !invite.center_id) {
        await bot.sendMessage(chat.id, lang === 'ru' ? '⚠️ Приглашение не найдено или срок его действия истек.' : '⚠️ O\'qituvchi taklifnomasi topilmadi yoki muddati tugagan.')
        return
      }

      const roleOverride = userRow?.role === 'admin' && userRow?.center_id === invite.center_id
        ? {}
        : { role: 'teacher' }
      userRow = await upsertTrustedTelegramUser(user, {
        ...roleOverride,
        center_id: invite.center_id,
        salary_type: invite.salary_type || 'fixed',
        salary_rate: invite.salary_rate || 0,
      })

      await supabase
        .from('teacher_invites')
        .update({ claimed_by: userRow.id })
        .eq('id', invite.id)

      const welcomeMsg = lang === 'ru'
        ? `👨‍🏫 <b>Добро пожаловать в команду, ${escapeHtml(user.first_name)}!</b>\n\nВы успешно подключены как преподаватель учебного центра.`
        : `👨‍🏫 <b>Jamoaga xush kelibsiz, ${escapeHtml(user.first_name)}!</b>\n\nSiz o'quv markaziga o'qituvchi sifatida muvaffaqiyatli biriktirildingiz.`

      await bot.sendMessage(chat.id, welcomeMsg, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
        },
      })
      return
    } catch (err) {
      console.error('Teacher invite error:', err)
      await bot.sendMessage(chat.id, t(lang, 'error_occurred'))
      return
    }
  }

  try {
    if (supabase) {
      const initialPayload = buildTelegramUserPayload(user)
      await supabase.from('users').upsert(
        initialPayload,
        { onConflict: 'telegram_id', ignoreDuplicates: false }
      )
    }
  } catch (error) {
    console.error('Failed to upsert user on /start:', error)
  }

  await sendAppButton(chat.id, user.first_name, lang)
})

bot.onText(/\/help/, async (msg) => {
  const userRow = await getUserRow(msg.from.id)
  const lang = userRow?.language || 'uz'
  await bot.sendMessage(msg.chat.id, t(lang, 'help'), { parse_mode: 'Markdown' })
})

bot.onText(/\/stats/, async (msg) => {
  const user = await getUserRow(msg.from.id)
  const lang = user?.language || 'uz'

  if (!supabase) return sendStatsUnavailable(msg.chat.id, lang)
  if (!user) return bot.sendMessage(msg.chat.id, t(lang, 'start_first'))

  if (user.role === 'teacher') {
    const { data: groups } = await supabase.from('groups').select('id, name, group_members(count)').eq('teacher_id', user.id)
    if (!groups?.length) return bot.sendMessage(msg.chat.id, t(lang, 'no_groups'))

    let text = t(lang, 'stats_title', escapeMarkdown(user.first_name))
    let totalStudents = 0
    groups.forEach((group) => {
      const count = group.group_members?.[0]?.count || 0
      totalStudents += Number(count)
      text += t(lang, 'stats_group', escapeMarkdown(group.name), count)
    })
    text += t(lang, 'stats_total', totalStudents, groups.length)
    return bot.sendMessage(msg.chat.id, text, { parse_mode: 'Markdown' })
  }

  const { data: attendance } = await supabase.from('attendance').select('present').eq('student_id', user.id)
  const total = attendance?.length || 0
  const present = attendance?.filter((item) => item.present).length || 0
  const pct = total > 0 ? Math.round((present / total) * 100) : 0

  return bot.sendMessage(msg.chat.id, t(lang, 'stats_student', escapeMarkdown(user.first_name), pct, total), { parse_mode: 'Markdown' })
})

bot.onText(/\/(schedule|jadval|raspisanie|darslar)/, async (msg) => {
  const user = await getUserRow(msg.from.id)
  const lang = user?.language || 'uz'
  const isRu = lang === 'ru'

  if (!supabase) return sendStatsUnavailable(msg.chat.id, lang)
  if (!user) return bot.sendMessage(msg.chat.id, t(lang, 'start_first'))

  await autoCompleteExpiredSessions(supabase)

  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date()
  todayEnd.setHours(23, 59, 59, 999)

  const weekEnd = new Date(todayStart)
  weekEnd.setDate(weekEnd.getDate() + 7)
  weekEnd.setHours(23, 59, 59, 999)

  try {
    if (user.role === 'teacher') {
      const { data: groups, error: groupsError } = await supabase
        .from('groups')
        .select('id, name, subject')
        .eq('teacher_id', user.id)

      if (groupsError) throw groupsError
      if (!groups?.length) {
        return bot.sendMessage(msg.chat.id, isRu ? 'У вас пока нет групп.' : 'Sizda hali guruhlar yo\'q.', {
          reply_markup: {
            inline_keyboard: [[{ text: isRu ? '➕ Создать группу' : '➕ Guruh yaratish', web_app: { url: WEBAPP_URL } }]],
          },
        })
      }

      const groupIds = groups.map((g) => g.id)

      const { data: sessions, error: sessionsError } = await supabase
        .from('sessions')
        .select('id, scheduled_at, duration_min, status, group:groups(name, subject)')
        .in('group_id', groupIds)
        .gte('scheduled_at', todayStart.toISOString())
        .lte('scheduled_at', weekEnd.toISOString())
        .neq('status', 'cancelled')
        .order('scheduled_at')

      if (sessionsError) throw sessionsError

      const todaySessions = (sessions || []).filter((s) => {
        const d = new Date(s.scheduled_at)
        return d >= todayStart && d <= todayEnd
      })

      const upcomingSessions = (sessions || []).filter((s) => {
        const d = new Date(s.scheduled_at)
        return d > todayEnd
      })

      let text = isRu ? '📅 <b>Расписание занятий</b>\n\n' : '📅 <b>Darslar jadvali</b>\n\n'

      if (todaySessions.length > 0) {
        text += isRu ? '<b>Сегодня:</b>\n' : '<b>Bugun:</b>\n'
        todaySessions.forEach((s) => {
          const time = new Date(s.scheduled_at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })
          const groupName = escapeHtml(s.group?.name || 'Guruh')
          const subject = s.group?.subject ? ` (${escapeHtml(s.group.subject)})` : ''
          const statusIcon = s.status === 'done' ? '✅' : s.status === 'ongoing' ? '🟡' : '⏳'
          text += `• <b>${time}</b> — ${groupName}${subject} ${statusIcon}\n`
        })
        text += '\n'
      } else {
        text += isRu ? '<i>Сегодня занятий нет.</i>\n\n' : '<i>Bugun darslar rejalashtirilmagan.</i>\n\n'
      }

      if (upcomingSessions.length > 0) {
        text += isRu ? '<b>Ближайшие уроки на этой неделе:</b>\n' : '<b>Hafta davomidagi yaqin darslar:</b>\n'
        upcomingSessions.slice(0, 5).forEach((s) => {
          const d = new Date(s.scheduled_at)
          const dateStr = d.toLocaleDateString(isRu ? 'ru-RU' : 'uz-UZ', { weekday: 'short', day: 'numeric', month: 'short' })
          const time = d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })
          const groupName = escapeHtml(s.group?.name || 'Guruh')
          text += `• <b>${dateStr}, ${time}</b> — ${groupName}\n`
        })
      }

      return bot.sendMessage(msg.chat.id, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: isRu ? '📱 Открыть расписание в приложении' : '📱 Ilovada jadvalni ochish', web_app: { url: WEBAPP_URL } }]],
        },
      })
    } else {
      // Student / Parent
      const { data: memberships, error: memberError } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('student_id', user.id)

      if (memberError) throw memberError
      const groupIds = (memberships || []).map((m) => m.group_id)

      if (!groupIds.length) {
        return bot.sendMessage(msg.chat.id, isRu ? 'Вы пока не добавлены ни в одну группу.' : 'Siz hali hech qaysi guruhga qo\'shilmagansiz.', {
          reply_markup: {
            inline_keyboard: [[{ text: isRu ? '📱 Открыть TutorSpace' : '📱 TutorSpace ilovasi', web_app: { url: WEBAPP_URL } }]],
          },
        })
      }

      const { data: sessions, error: sessionsError } = await supabase
        .from('sessions')
        .select('id, scheduled_at, duration_min, status, group:groups(name, subject, teacher:users!groups_teacher_id_fkey(first_name, last_name))')
        .in('group_id', groupIds)
        .gte('scheduled_at', todayStart.toISOString())
        .lte('scheduled_at', weekEnd.toISOString())
        .neq('status', 'cancelled')
        .order('scheduled_at')

      if (sessionsError) throw sessionsError

      const todaySessions = (sessions || []).filter((s) => {
        const d = new Date(s.scheduled_at)
        return d >= todayStart && d <= todayEnd
      })

      const upcomingSessions = (sessions || []).filter((s) => {
        const d = new Date(s.scheduled_at)
        return d > todayEnd
      })

      let text = isRu ? '📅 <b>Ваше расписание уроков</b>\n\n' : '📅 <b>Sizning darslar jadvalingiz</b>\n\n'

      if (todaySessions.length > 0) {
        text += isRu ? '<b>Сегодня:</b>\n' : '<b>Bugun:</b>\n'
        todaySessions.forEach((s) => {
          const time = new Date(s.scheduled_at).toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })
          const groupName = escapeHtml(s.group?.name || s.group?.subject || 'Dars')
          const teacherName = s.group?.teacher ? ` (${escapeHtml(s.group.teacher.first_name || '')})` : ''
          text += `• <b>${time}</b> — ${groupName}${teacherName}\n`
        })
        text += '\n'
      } else {
        text += isRu ? '<i>Сегодня уроков нет.</i>\n\n' : '<i>Bugun darslar yo\'q.</i>\n\n'
      }

      if (upcomingSessions.length > 0) {
        text += isRu ? '<b>Ближайшие уроки:</b>\n' : '<b>Yaqin darslar:</b>\n'
        upcomingSessions.slice(0, 5).forEach((s) => {
          const d = new Date(s.scheduled_at)
          const dateStr = d.toLocaleDateString(isRu ? 'ru-RU' : 'uz-UZ', { weekday: 'short', day: 'numeric', month: 'short' })
          const time = d.toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit' })
          const groupName = escapeHtml(s.group?.name || s.group?.subject || 'Dars')
          text += `• <b>${dateStr}, ${time}</b> — ${groupName}\n`
        })
      }

      return bot.sendMessage(msg.chat.id, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: isRu ? '📱 Открыть расписание' : '📱 Jadvalni ochish', web_app: { url: WEBAPP_URL } }]],
        },
      })
    }
  } catch (err) {
    console.error('Schedule command error:', err.message)
    return bot.sendMessage(msg.chat.id, t(lang, 'error_occurred'))
  }
})

bot.onText(/\/myref/, async (msg) => {
  const user = await getUserRow(msg.from.id)
  const lang = user?.language || 'uz'
  
  if (user?.role !== 'teacher') {
    return bot.sendMessage(msg.chat.id, lang === 'ru' ? 'Эта команда доступна только учителям.' : 'Bu buyruq faqat o\'qituvchilar uchun mavjud.')
  }

  const link = `https://t.me/${BOT_USERNAME.replace('@', '')}/app?startapp=ref_${msg.from.id}`
  const text = lang === 'ru'
    ? `🔗 *Ваша реферальная ссылка:*\n\n\`${link}\`\n\nПриглашайте коллег и получайте +7 дней к подписке!`
    : `🔗 *Sizning referal havolangiz:*\n\n\`${link}\`\n\nHamkasblarni taklif qiling va obunangizga +7 kun qo'shib oling!`;
    
  return bot.sendMessage(msg.chat.id, text, { parse_mode: 'Markdown' })
})

bot.onText(/\/setlang/, async (msg) => {
  const userRow = await getUserRow(msg.from.id)
  const lang = userRow?.language || 'uz'
  await bot.sendMessage(msg.chat.id, t(lang, 'select_lang'), {
    reply_markup: {
      inline_keyboard: [[
        { text: '🇺🇿 O\'zbek', callback_data: 'lang_uz' },
        { text: '🇷🇺 Русский', callback_data: 'lang_ru' },
      ]],
    },
  })
})

bot.onText(/\/pending/, async (msg) => {
  if (!isSuperAdmin(msg.from.id)) return
  if (!supabase) return bot.sendMessage(msg.chat.id, 'Supabase disabled.')

  try {
    requireServiceSupabase()
    const { data: rows, error } = await supabase
      .from('billing_transactions')
      .select('id, status')
      .in('status', ['pending_review', 'preparing'])
      .order('submitted_at', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true })
      .limit(10)

    if (error) throw error
    if (!rows?.length) {
      return bot.sendMessage(msg.chat.id, "✅ Tekshiruv kutilayotgan to'lovlar yo'q.")
    }

    await bot.sendMessage(msg.chat.id, `📬 Tekshiruv kutilayotgan to'lovlar: <b>${rows.length}</b>`, { parse_mode: 'HTML' })
    for (const row of rows) {
      await notifySuperAdminOfPayment(row.id)
    }
  } catch (err) {
    console.error('/pending error:', err.message)
    await bot.sendMessage(msg.chat.id, `Xatolik: ${err.message}`)
  }
})

bot.onText(/\/centers/, async (msg) => {
  if (!isSuperAdmin(msg.from.id)) return
  if (!supabase) return bot.sendMessage(msg.chat.id, 'Supabase disabled.')

  try {
    requireServiceSupabase()
    const [centersRes, subsRes, pendingRes, paidRes] = await Promise.all([
      supabase.from('centers').select('id', { count: 'exact', head: true }),
      supabase.from('subscriptions').select('status, expires_at'),
      supabase.from('billing_transactions').select('id', { count: 'exact', head: true }).eq('status', 'pending_review'),
      supabase.from('billing_transactions').select('amount').eq('status', 'paid'),
    ])

    const now = new Date()
    let active = 0
    let trial = 0
    let expired = 0
    for (const sub of subsRes.data || []) {
      if (new Date(sub.expires_at) <= now || sub.status === 'expired') expired++
      else if (sub.status === 'trial') trial++
      else if (sub.status === 'active') active++
    }
    const revenue = (paidRes.data || []).reduce((sum, r) => sum + (Number(r.amount) || 0), 0)

    const text =
      `🏢 <b>TutorSpace SaaS Statistika</b>\n\n` +
      `Jami markazlar: <b>${centersRes.count || 0}</b>\n` +
      `Faol pullik: <b>${active}</b>\n` +
      `Sinov (Trial): <b>${trial}</b>\n` +
      `Muddati tugagan: <b>${expired}</b>\n` +
      `Kutilayotgan cheklar: <b>${pendingRes.count || 0}</b>\n` +
      `Jami tasdiqlangan tushum: <b>${revenue.toLocaleString('ru-RU')} UZS</b>`

    await bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' })
  } catch (err) {
    console.error('/centers error:', err.message)
    await bot.sendMessage(msg.chat.id, `Xatolik: ${err.message}`)
  }
})

bot.on('callback_query', async (query) => {
  const { data, from, message } = query
  const userRow = await getUserRow(from.id)
  const lang = userRow?.language || 'uz'

  if (data?.startsWith('p2p_paid_')) {
    const txId = data.replace('p2p_paid_', '')
    try {
      requireServiceSupabase()
      const { data: tx } = await supabase
        .from('billing_transactions')
        .select('id, center_id, requested_by, teacher_id, status, reference_code')
        .eq('id', txId)
        .maybeSingle()

      if (!tx) return bot.answerCallbackQuery(query.id, { text: 'Topilmadi / Не найдено', show_alert: true })
      const isOwner = userRow && (tx.requested_by === userRow.id || tx.teacher_id === userRow.id || (userRow.role === 'admin' && userRow.center_id === tx.center_id))
      if (!isOwner) return bot.answerCallbackQuery(query.id, { text: 'Ruxsat yo\'q', show_alert: true })
      if (!['pending', 'preparing'].includes(tx.status)) {
        return bot.answerCallbackQuery(query.id, { text: 'Bu to\'lov allaqachon yuborilgan', show_alert: true })
      }

      await supabase.from('billing_transactions').update({ status: 'preparing' }).eq('id', txId)
      await supabase.from('users').update({ awaiting_receipt_tx_id: txId }).eq('id', userRow.id)

      await bot.answerCallbackQuery(query.id, { text: lang === 'ru' ? 'Отправьте чек в чат' : 'Chekni chatga yuboring' })
      const ref = escapeHtml(tx.reference_code || tx.id.slice(0, 8))
      const prompt = lang === 'ru'
        ? `📸 <b>Отправьте скриншот или фото чека</b> для заявки <code>${ref}</code>.\n\nМожно также отправить PDF или короткий комментарий. Либо нажмите кнопку ниже, чтобы отправить без фото:`
        : `📸 <b>${ref}</b> uchun <b>to'lov cheki yoki skrinshotini yuboring</b>.\n\nRasm, PDF yoki qisqa izoh yuborishingiz mumkin. Yoki rasmsiz yuborish tugmasini bosing:`

      await bot.sendMessage(from.id, prompt, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            {
              text: lang === 'ru' ? '📤 Отправить без фото' : '📤 Rasmsiz yuborish',
              callback_data: `p2p_send_noproof_${tx.id}`,
            },
          ]],
        },
      })
    } catch (e) { console.error('Payment callback error:', e) }
    return
  }

  if (data?.startsWith('p2p_send_noproof_')) {
    const txId = data.replace('p2p_send_noproof_', '')
    try {
      requireServiceSupabase()
      const { data: tx } = await supabase
        .from('billing_transactions')
        .update({ status: 'pending_review', submitted_at: new Date().toISOString() })
        .eq('id', txId)
        .in('status', ['pending', 'preparing'])
        .select('id, requested_by, teacher_id, center_id')
        .maybeSingle()

      if (!tx) {
        return bot.answerCallbackQuery(query.id, { text: lang === 'ru' ? 'Заявка уже отправлена' : "So'rov allaqachon yuborilgan", show_alert: true })
      }
      if (userRow) {
        await supabase.from('users').update({ awaiting_receipt_tx_id: null }).eq('id', userRow.id)
      }

      await bot.answerCallbackQuery(query.id, { text: t(lang, 'admin_review'), show_alert: true })
      await notifySuperAdminOfPayment(tx.id)
      await bot.sendMessage(
        from.id,
        lang === 'ru'
          ? '⏳ Ваша заявка отправлена администратору. После проверки подписка активируется автоматически.'
          : "⏳ So'rovingiz administratorga yuborildi. Tekshirilgandan so'ng obuna avtomatik faollashadi."
      )
    } catch (e) { console.error('p2p_send_noproof error:', e) }
    return
  }

  if (data?.startsWith('p2p_approve_')) {
    const txId = data.replace('p2p_approve_', '')
    try {
      if (!isSuperAdmin(from.id)) return bot.answerCallbackQuery(query.id, { text: 'Siz admin emassiz!', show_alert: true })
      requireServiceSupabase()

      const { data: rpcResult, error: rpcErr } = await supabase.rpc('approve_p2p_payment', {
        p_tx_id: txId,
        p_reviewed_by: from.id,
        p_billing_cycle_days: config.BILLING_CYCLE_DAYS,
      })

      if (rpcErr) throw rpcErr
      if (!rpcResult?.ok) {
        const msg = rpcResult?.reason === 'not_found'
          ? 'Topilmadi / Не найдено'
          : "Allaqachon ko'rib chiqilgan!"
        return bot.answerCallbackQuery(query.id, { text: msg, show_alert: true })
      }

      await bot.answerCallbackQuery(query.id, { text: "To'lov tasdiqlandi!" })
      await editAdminReviewMessage(message, '✅ TASDIQLANDI')

      if (rpcResult.recipient_telegram_id) {
        const recipientLang = rpcResult.recipient_language || 'uz'
        const expStr = new Date(rpcResult.new_expires_at).toLocaleDateString(recipientLang === 'ru' ? 'ru-RU' : 'uz-UZ')
        const planTitle = escapeHtml(
          recipientLang === 'ru' ? (rpcResult.plan_name_ru || 'Pro') : (rpcResult.plan_name_uz || 'Pro')
        )
        const msgText = recipientLang === 'ru'
          ? `✅ <b>Оплата подтверждена!</b>\n\nТариф: <b>${planTitle}</b>\nДействует до: <b>${expStr}</b>`
          : `✅ <b>To'lovingiz tasdiqlandi!</b>\n\nTarif: <b>${planTitle}</b>\nAmal qilish muddati: <b>${expStr}</b>`
        await bot.sendMessage(rpcResult.recipient_telegram_id, msgText, { parse_mode: 'HTML' })
      }
    } catch (e) { console.error('Payment approve error:', e) }
    return
  }

  if (data?.startsWith('p2p_reject_')) {
    const txId = data.replace('p2p_reject_', '')
    try {
      if (!isSuperAdmin(from.id)) return bot.answerCallbackQuery(query.id, { text: 'Siz admin emassiz!', show_alert: true })
      requireServiceSupabase()

      const nowIso = new Date().toISOString()
      const { data: tx } = await supabase
        .from('billing_transactions')
        .update({ status: 'cancelled', reviewed_by: from.id, completed_at: nowIso })
        .eq('id', txId)
        .in('status', ['pending', 'preparing', 'pending_review'])
        .select(`
          id,
          payer:users!billing_transactions_requested_by_fkey(telegram_id, language),
          teacher:users!billing_transactions_teacher_id_fkey(telegram_id, language)
        `)
        .maybeSingle()

      if (!tx) return bot.answerCallbackQuery(query.id, { text: 'Allaqachon ko\'rib chiqilgan!', show_alert: true })

      await bot.answerCallbackQuery(query.id, { text: 'To\'lov rad etildi' })
      await editAdminReviewMessage(message, '❌ RAD ETILDI')

      const recipient = tx.payer || tx.teacher
      if (recipient?.telegram_id) {
        await bot.sendMessage(recipient.telegram_id, t(recipient.language || 'uz', 'admin_rejected'), { parse_mode: 'Markdown' })
      }
    } catch (e) { console.error('Payment reject error:', e) }
    return
  }

  if (data?.startsWith('lang_')) {
    const newLang = data.replace('lang_', '')
    try {
      if (supabase) await supabase.from('users').update({ language: newLang }).eq('telegram_id', from.id)
      const label = t(newLang, 'lang_saved')
      await bot.answerCallbackQuery(query.id, { text: label })
      if (message) await bot.editMessageText(label, { chat_id: message.chat.id, message_id: message.message_id })
    } catch (error) {
      await bot.answerCallbackQuery(query.id, { text: t(lang, 'lang_error'), show_alert: true })
    }
  }
})

// Receive transfer receipt screenshot / PDF / note for manual verification
bot.on('message', async (msg) => {
  if (!supabase || !msg.from) return
  if (msg.text?.startsWith('/')) return
  if (!msg.photo?.length && !msg.document && !msg.text) return

  try {
    const userRow = await getUserRow(msg.from.id)
    const txId = userRow?.awaiting_receipt_tx_id
    if (!txId) return

    requireServiceSupabase()
    const receiptFileId = msg.photo?.length
      ? msg.photo[msg.photo.length - 1].file_id
      : (msg.document?.file_id || null)
    const receiptType = msg.photo?.length ? 'photo' : (msg.document ? 'document' : null)
    const receiptNote = (msg.caption || msg.text || '').trim().slice(0, 500) || null

    const { data: updatedTx, error } = await supabase
      .from('billing_transactions')
      .update({
        status: 'pending_review',
        submitted_at: new Date().toISOString(),
        receipt_file_id: receiptFileId,
        receipt_type: receiptType,
        ...(receiptNote ? { receipt_note: receiptNote } : {}),
      })
      .eq('id', txId)
      .in('status', ['pending', 'preparing'])
      .select('id')
      .maybeSingle()

    await supabase.from('users').update({ awaiting_receipt_tx_id: null }).eq('id', userRow.id)

    if (error || !updatedTx) return

    await notifySuperAdminOfPayment(updatedTx.id)
    const lang = userRow.language || 'uz'
    await bot.sendMessage(
      msg.chat.id,
      lang === 'ru'
        ? '✅ Чек получен и отправлен на проверку! Как только администратор подтвердит перевод, ваша подписка активируется.'
        : "✅ Chek qabul qilindi va tekshiruvga yuborildi! Administrator tasdiqlashi bilan obunangiz faollashadi."
    )
  } catch (err) {
    console.error('Receipt upload handler error:', err.message)
  }
})

bot.on('web_app_data', async (msg) => {
  try {
    const data = JSON.parse(msg.web_app_data.data)
    const userRow = await getUserRow(msg.from.id)
    const lang = userRow?.language || 'uz'

    if (data.action === 'set_role') {
      const requestedRole = ['teacher', 'student', 'parent'].includes(data.role) ? data.role : 'student'
      const nextRole = userRow?.role === 'admin' ? 'admin' : requestedRole
      if (supabase && nextRole !== 'admin') {
        await supabase.from('users').update({ role: nextRole, updated_at: new Date().toISOString() }).eq('telegram_id', msg.from.id)
      }
      const roleLabel = nextRole === 'teacher' ? t(lang, 'teacher') : nextRole === 'parent' ? t(lang, 'parent') : t(lang, 'student')
      await bot.sendMessage(msg.chat.id, t(lang, 'role_saved', roleLabel), { parse_mode: 'Markdown' })
    }

    if (data.action === 'payment_reminder') {
      await bot.sendMessage(msg.chat.id, t(lang, 'payment_reminder', data.studentName), { parse_mode: 'Markdown' })
    }
  } catch (error) {
    console.error('web_app_data error:', error)
  }
})

bot.on('pre_checkout_query', async (query) => {
  if (!supabase) return bot.answerPreCheckoutQuery(query.id, false, { error_message: 'Service unavailable' })
  try {
    const txId = query.invoice_payload
    const { data: tx } = await supabase.from('billing_transactions').select('id, status').eq('id', txId).single()
    if (!tx || tx.status !== 'pending') return bot.answerPreCheckoutQuery(query.id, false, { error_message: "To'lov allaqachon qabul qilingan yoki bekor qilingan." })
    await bot.answerPreCheckoutQuery(query.id, true)
  } catch (error) {
    await bot.answerPreCheckoutQuery(query.id, false, { error_message: "Tizimda xatolik yuz berdi. Iltimos keyinroq urinib ko'ring." })
  }
})

bot.on('successful_payment', async (msg) => {
  try {
    const payment = msg.successful_payment
    const txId = payment.invoice_payload
    const { data: tx } = await supabase.from('billing_transactions').select('id, subscription_id, status').eq('id', txId).single()
    if (!tx || tx.status === 'paid') return

    await supabase.from('billing_transactions').update({ status: 'paid', completed_at: new Date().toISOString(), click_trans_id: payment.provider_payment_charge_id }).eq('id', txId)
    const { data: sub } = await supabase.from('subscriptions').select('id, expires_at').eq('id', tx.subscription_id).single()
    
    if (sub) {
      let newExpires = new Date()
      const currentExpires = new Date(sub.expires_at)
      if (currentExpires > newExpires) newExpires = currentExpires
      newExpires.setDate(newExpires.getDate() + 30)
      await supabase.from('subscriptions').update({ status: 'active', expires_at: newExpires.toISOString() }).eq('id', sub.id)
    }

    const userRow = await getUserRow(msg.from.id)
    const lang = userRow?.language || 'uz'
    await bot.sendMessage(msg.chat.id, t(lang, 'subscription_active'), { parse_mode: 'Markdown' })
  } catch (error) {
    console.error('successful_payment error:', error)
  }
})

bot.on('polling_error', (error) => {
  if (error.code !== 'ETELEGRAM' || !error.message?.includes('409')) {
    console.error('Polling error:', error.code, error.message?.slice(0, 160))
  }
})

let shuttingDown = false
async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Bot shutting down (${signal})...`)

  const forceTimer = setTimeout(() => {
    console.error('Bot shutdown timed out; forcing exit')
    process.exit(exitCode || 1)
  }, 10_000)
  forceTimer.unref?.()

  try {
    await bot.stopPolling()
  } catch (stopErr) {
    console.error('Failed to stop polling:', stopErr?.message || stopErr)
  }

  if (apiServer) {
    try {
      await new Promise((resolve, reject) => {
        apiServer.close((err) => (err ? reject(err) : resolve()))
      })
    } catch (closeErr) {
      console.error('Failed to close API server:', closeErr?.message || closeErr)
    }
  }

  if (cronHandle?.stop) {
    try {
      await cronHandle.stop()
    } catch (cronErr) {
      console.error('Failed to stop cron jobs:', cronErr?.message || cronErr)
    }
  }

  process.exit(exitCode)
}

process.on('SIGINT', () => { void shutdown('SIGINT', 0) })
process.on('SIGTERM', () => { void shutdown('SIGTERM', 0) })
process.on('unhandledRejection', (error) => console.error('Unhandled promise rejection:', error))
process.on('uncaughtException', (error) => {
  console.error('Uncaught exception:', error)
  void shutdown('uncaughtException', 1)
})
