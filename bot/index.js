import TelegramBot from 'node-telegram-bot-api'
import { setBot } from './bot.js'
import { supabase, requireServiceSupabase, getUserRowByTelegramId, upsertTrustedTelegramUser, isSuperAdmin } from './db.js'
import { hasSupabase, config, assertServiceSupabaseConfig } from './config.js'
import { startCronJobs } from './cron.js'
import { autoCompleteExpiredSessions } from './services/sessionService.js'
import { assertCanAddStudent, assertCanAddTeacher } from './services/subscriptionService.js'
import { startApiServer } from './server.js'
import { escapeHtml, buildTelegramUserPayload, getCurrentPeriod } from './helpers.js'
import { t } from './i18n.js'
import { getZonedDayBounds, addCalendarDays, zonedDateTimeToUtc, formatZonedTime, formatZonedDate } from './lib/time.js'
import { canActOnBillingTransaction, evaluateTeacherInviteAcceptance } from './lib/securityPolicies.js'
import { buildParentScheduleMessage, buildParentStatsMessage } from './services/botCommandService.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/
const ALLOWED_LANGS = new Set(['uz', 'ru'])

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

async function getUserRow(telegramId, options = {}) {
  if (!supabase) return null
  try {
    return await getUserRowByTelegramId(telegramId, options)
  } catch (err) {
    console.error('getUserRow error:', err)
    return null
  }
}

function sendDeactivatedNotice(chatId, lang = 'uz') {
  const msg = lang === 'ru'
    ? '⚠️ Ваш аккаунт деактивирован. Обратитесь к администратору центра.'
    : "⚠️ Akkauntingiz faolsizlantirilgan. Markaz administratoriga murojaat qiling."
  return bot.sendMessage(chatId, msg)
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
    .maybeSingle()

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
  return bot.sendMessage(chatId, t(lang, 'welcome_app', firstName || 'User'), {
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
    },
  })
}

bot.onText(/^\/start(?:@\w+)?(?:\s+(.*))?$/, async (msg, match) => {
  const chat = msg.chat
  const user = msg.from
  const startParam = match?.[1]?.trim().split(/\s+/)[0] || null

  let userRow = await getUserRow(user.id, { includeDeactivated: true })
  const lang = userRow?.language || 'uz'

  if (userRow?.deactivated_at) {
    await sendDeactivatedNotice(chat.id, lang)
    return
  }

  if (startParam && startParam.startsWith('invite_') && supabase) {
    const inviteToken = startParam.slice('invite_'.length)

    try {
      if (!INVITE_TOKEN_RE.test(inviteToken)) {
        await bot.sendMessage(chat.id, t(lang, 'not_found_invite'))
        return
      }

      if (userRow?.role && userRow.role !== 'student') {
        await bot.sendMessage(
          chat.id,
          lang === 'ru'
            ? '⚠️ Этот аккаунт уже зарегистрирован с другой ролью и не может присоединиться как ученик.'
            : "⚠️ Bu akkaunt boshqa rol bilan ro'yxatdan o'tgan va o'quvchi sifatida qo'shila olmaydi."
        )
        return
      }

      const { data: group, error: groupErr } = await supabase
        .from('groups')
        .select('id, name, teacher_id, center_id, price_per_month')
        .eq('invite_token', inviteToken)
        .maybeSingle()

      if (groupErr) throw groupErr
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
        userRow = await upsertTrustedTelegramUser(user, { role: 'student' })
      } else if (!userRow.role) {
        userRow = await upsertTrustedTelegramUser(user, { role: 'student' })
      }

      const { data: existingMember, error: memberCheckErr } = await supabase
        .from('group_members')
        .select('id')
        .eq('group_id', group.id)
        .eq('student_id', userRow.id)
        .maybeSingle()
      if (memberCheckErr) throw memberCheckErr

      if (!existingMember) {
        const { error: memberInsertErr } = await supabase
          .from('group_members')
          .insert({ group_id: group.id, student_id: userRow.id })
        if (memberInsertErr && memberInsertErr.code !== '23505') throw memberInsertErr
      }

      const pricePerMonth = Number(group.price_per_month) || 0
      if (pricePerMonth > 0) {
        const { month, year } = getCurrentPeriod()
        const { data: existingPayment, error: payCheckErr } = await supabase
          .from('payments')
          .select('id')
          .eq('student_id', userRow.id)
          .eq('group_id', group.id)
          .eq('period_month', month)
          .eq('period_year', year)
          .maybeSingle()
        if (payCheckErr) throw payCheckErr

        if (!existingPayment) {
          const { error: payInsertErr } = await supabase.from('payments').insert({
            student_id: userRow.id,
            group_id: group.id,
            teacher_id: group.teacher_id,
            amount: pricePerMonth,
            paid_amount: 0,
            period_month: month,
            period_year: year,
            status: 'unpaid',
          })
          if (payInsertErr && payInsertErr.code !== '23505') throw payInsertErr
        }
      }

      await bot.sendMessage(chat.id, t(lang, 'welcome_student', userRow.first_name, group.name), {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
        },
      })
      return
    } catch (err) {
      console.error('Group invite error:', err.message)
      await bot.sendMessage(chat.id, t(lang, 'error_occurred'))
      return
    }
  }

  if (startParam && startParam.startsWith('claim_') && supabase) {
    const claimToken = startParam.slice('claim_'.length)
    let claimedToken = false
    const now = new Date().toISOString()
    try {
      if (!/^[A-Za-z0-9_-]{16,128}$/.test(claimToken)) {
        await bot.sendMessage(chat.id, t(lang, 'not_found_invite'))
        return
      }

      const { data: claim, error: claimLookupError } = await supabase
        .from('student_claim_tokens')
        .select('token, student_id, student:users!student_id(id, telegram_id, first_name, deactivated_at)')
        .eq('token', claimToken)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .maybeSingle()

      if (claimLookupError) throw claimLookupError
      if (!claim?.student || claim.student.telegram_id != null || claim.student.deactivated_at) {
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
      claimedToken = true

      const { data: updatedUser, error: userUpdateError } = await supabase
        .from('users')
        .update({
          ...buildTelegramUserPayload(user),
          role: 'student',
          updated_at: now,
        })
        .eq('id', claimed.student_id)
        .is('telegram_id', null)
        .select('id')
        .maybeSingle()

      if (userUpdateError || !updatedUser) {
        await supabase
          .from('student_claim_tokens')
          .update({ claimed_at: null, claimed_by_telegram_id: null })
          .eq('token', claimToken)
        throw userUpdateError || new Error('Failed to bind student account')
      }

      await bot.sendMessage(
        chat.id,
        t(lang, 'welcome_student', claim.student.first_name, 'TutorSpace'),
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: t(lang, 'open_app'), web_app: { url: WEBAPP_URL } }]],
          },
        }
      )
      return
    } catch (err) {
      if (claimedToken) {
        await supabase
          .from('student_claim_tokens')
          .update({ claimed_at: null, claimed_by_telegram_id: null })
          .eq('token', claimToken)
          .catch?.(() => {})
      }
      console.error('Student claim error:', err.message)
      await bot.sendMessage(chat.id, t(lang, 'error_occurred'))
      return
    }
  }

  if (startParam && startParam.startsWith('parent_') && supabase) {
    const token = startParam.slice('parent_'.length)
    let claimedParentInvite = false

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
      if (!invite?.student || !invite.center_id) throw new Error('Parent invitation is invalid or expired')
      if (Number(invite.student.telegram_id) === Number(user.id)) {
        const error = new Error('A student cannot claim their own parent invitation')
        error.userMessageKey = 'parent_invite_same_account'
        throw error
      }

      if (userRow?.role && userRow.role !== 'parent') {
        const error = new Error('This Telegram account already has another role')
        error.userMessageKey = 'parent_invite_role_conflict'
        throw error
      }

      if (!userRow || !userRow.role) {
        userRow = await upsertTrustedTelegramUser(user, { role: 'parent' })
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
      if (!claimedInvite || !claimedInvite.center_id) throw new Error('Parent invitation is invalid or already used')
      claimedParentInvite = true

      const { error: relationError } = await supabase.from('parent_relations').insert({
        parent_id: userRow.id,
        student_id: claimedInvite.student_id,
        center_id: claimedInvite.center_id,
      })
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
      if (claimedParentInvite) {
        await supabase
          .from('parent_invites')
          .update({ claimed_at: null, claimed_by: null })
          .eq('token', token)
          .catch?.(() => {})
      }
      console.error('Parent invitation error:', err.message)
      await bot.sendMessage(chat.id, t(lang, err.userMessageKey || 'error_occurred'))
      return
    }
  }

  if (startParam && startParam.startsWith('join_teacher_') && supabase) {
    const token = startParam.slice('join_teacher_'.length)
    let claimedTeacherInviteId = null
    try {
      if (!INVITE_TOKEN_RE.test(token)) {
        await bot.sendMessage(chat.id, lang === 'ru' ? '⚠️ Приглашение не найдено или срок его действия истек.' : "⚠️ O'qituvchi taklifnomasi topilmadi yoki muddati tugagan.")
        return
      }

      const now = new Date().toISOString()
      const { data: invite, error: lookupError } = await supabase
        .from('teacher_invites')
        .select('*')
        .eq('token', token)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .maybeSingle()

      if (lookupError) throw lookupError
      if (!invite || !invite.center_id) {
        await bot.sendMessage(chat.id, lang === 'ru' ? '⚠️ Приглашение не найдено или срок его действия истек.' : "⚠️ O'qituvchi taklifnomasi topilmadi yoki muddati tugagan.")
        return
      }

      const acceptance = evaluateTeacherInviteAcceptance(userRow, invite)
      if (!acceptance.allowed) {
        const conflictMsg = acceptance.code === 'account_deactivated'
          ? (lang === 'ru' ? '⚠️ Ваш аккаунт деактивирован.' : '⚠️ Akkauntingiz faolsizlantirilgan.')
          : (lang === 'ru'
            ? '⚠️ Этот Telegram-аккаунт уже привязан к другому центру или роли.'
            : "⚠️ Bu Telegram akkaunt boshqa markaz yoki rolga biriktirilgan.")
        await bot.sendMessage(chat.id, conflictMsg)
        return
      }

      try {
        await assertCanAddTeacher(invite.center_id, userRow?.id || null)
      } catch (limitErr) {
        const limitMsg = limitErr.message === 'subscription_expired'
          ? (lang === 'ru' ? '⚠️ Подписка этого учебного центра истекла.' : "⚠️ Ushbu o'quv markazining obunasi tugagan.")
          : (lang === 'ru' ? '⚠️ Достигнут лимит преподавателей в тарифе этого центра.' : "⚠️ Markaz tarifidagi o'qituvchilar limitiga yetilgan.")
        await bot.sendMessage(chat.id, limitMsg)
        return
      }

      const { data: claimedInvite, error: claimError } = await supabase
        .from('teacher_invites')
        .update({ claimed_at: now })
        .eq('id', invite.id)
        .is('claimed_at', null)
        .gt('expires_at', now)
        .select('*')
        .maybeSingle()

      if (claimError || !claimedInvite) {
        await bot.sendMessage(chat.id, lang === 'ru' ? '⚠️ Приглашение не найдено или уже использовано.' : "⚠️ Taklifnoma topilmadi yoki allaqachon ishlatilgan.")
        return
      }
      claimedTeacherInviteId = claimedInvite.id

      const roleOverride = acceptance.roleOverride
      const isAlreadySameCenterAdmin = Object.keys(roleOverride).length === 0
      const updatedUser = await upsertTrustedTelegramUser(user, {
        ...roleOverride,
        ...(isAlreadySameCenterAdmin
          ? {}
          : {
              center_id: claimedInvite.center_id,
              salary_type: claimedInvite.salary_type || 'fixed',
              salary_rate: claimedInvite.salary_rate || 0,
            }),
      })

      const { error: bindErr } = await supabase
        .from('teacher_invites')
        .update({ claimed_by: updatedUser.id })
        .eq('id', claimedInvite.id)
      if (bindErr) console.error('Failed to set teacher_invites.claimed_by:', bindErr.message)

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
      if (claimedTeacherInviteId) {
        await supabase
          .from('teacher_invites')
          .update({ claimed_at: null, claimed_by: null })
          .eq('id', claimedTeacherInviteId)
          .catch?.(() => {})
      }
      console.error('Teacher invite error:', err.message)
      await bot.sendMessage(chat.id, t(lang, 'error_occurred'))
      return
    }
  }

  try {
    if (supabase) {
      await upsertTrustedTelegramUser(user)
    }
  } catch (error) {
    if (error.code === 'ACCOUNT_DEACTIVATED') {
      await sendDeactivatedNotice(chat.id, lang)
      return
    }
    console.error('Failed to upsert user on /start:', error.message)
  }

  await sendAppButton(chat.id, user.first_name, lang)
})

bot.onText(/^\/help(?:@\w+)?(?:\s|$)/, async (msg) => {
  const userRow = await getUserRow(msg.from.id)
  const lang = userRow?.language || 'uz'
  await bot.sendMessage(msg.chat.id, t(lang, 'help'), { parse_mode: 'HTML' })
})

bot.onText(/^\/stats(?:@\w+)?(?:\s|$)/, async (msg) => {
  const user = await getUserRow(msg.from.id)
  const lang = user?.language || 'uz'

  if (!supabase) return sendStatsUnavailable(msg.chat.id, lang)
  if (!user) return bot.sendMessage(msg.chat.id, t(lang, 'start_first'))

  if (user.role === 'teacher' || user.role === 'admin') {
    let groupsQuery = supabase.from('groups').select('id, name, group_members(count)')
    if (user.role === 'admin' && user.center_id) {
      groupsQuery = groupsQuery.eq('center_id', user.center_id)
    } else {
      groupsQuery = groupsQuery.eq('teacher_id', user.id)
    }
    const { data: groups } = await groupsQuery
    if (!groups?.length) return bot.sendMessage(msg.chat.id, t(lang, 'no_groups'))

    let text = t(lang, 'stats_title', user.first_name)
    let totalStudents = 0
    groups.forEach((group) => {
      const count = group.group_members?.[0]?.count || 0
      totalStudents += Number(count)
      text += t(lang, 'stats_group', group.name, count)
    })
    text += t(lang, 'stats_total', totalStudents, groups.length)
    return bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' })
  }

  if (user.role === 'parent') {
    const text = await buildParentStatsMessage(supabase, user, lang)
    return bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' })
  }

  const { data: attendance } = await supabase.from('attendance').select('present').eq('student_id', user.id)
  const total = attendance?.length || 0
  const present = attendance?.filter((item) => item.present).length || 0
  const pct = total > 0 ? Math.round((present / total) * 100) : 0

  return bot.sendMessage(msg.chat.id, t(lang, 'stats_student', user.first_name, pct, total), { parse_mode: 'HTML' })
})

bot.onText(/^\/(schedule|jadval|raspisanie|darslar)(?:@\w+)?(?:\s|$)/, async (msg) => {
  const user = await getUserRow(msg.from.id)
  const lang = user?.language || 'uz'
  const isRu = lang === 'ru'

  if (!supabase) return sendStatsUnavailable(msg.chat.id, lang)
  if (!user) return bot.sendMessage(msg.chat.id, t(lang, 'start_first'))

  await autoCompleteExpiredSessions(supabase)

  const todayBounds = getZonedDayBounds(new Date())
  const todayStart = todayBounds.start
  const todayEnd = todayBounds.end
  const weekEndParts = addCalendarDays(todayBounds.year, todayBounds.month, todayBounds.day, 7)
  const weekEnd = zonedDateTimeToUtc(weekEndParts.year, weekEndParts.month, weekEndParts.day, 23, 59, 59, 999)

  try {
    if (user.role === 'teacher' || user.role === 'admin') {
      let groupsQuery = supabase.from('groups').select('id, name, subject')
      if (user.role === 'admin' && user.center_id) {
        groupsQuery = groupsQuery.eq('center_id', user.center_id)
      } else {
        groupsQuery = groupsQuery.eq('teacher_id', user.id)
      }
      const { data: groups, error: groupsError } = await groupsQuery

      if (groupsError) throw groupsError
      if (!groups?.length) {
        return bot.sendMessage(msg.chat.id, isRu ? 'У вас пока нет групп.' : "Sizda hali guruhlar yo'q.", {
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
          const time = formatZonedTime(s.scheduled_at, 'uz-UZ')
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
          const dateStr = formatZonedDate(s.scheduled_at, isRu ? 'ru-RU' : 'uz-UZ')
          const time = formatZonedTime(s.scheduled_at, 'uz-UZ')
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
    } else if (user.role === 'parent') {
      const text = await buildParentScheduleMessage(supabase, user, lang, {
        todayStart,
        todayEnd,
        weekEnd,
      })
      return bot.sendMessage(msg.chat.id, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: isRu ? '📱 Открыть расписание' : '📱 Jadvalni ochish', web_app: { url: WEBAPP_URL } }]],
        },
      })
    } else {
      const { data: memberships, error: memberError } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('student_id', user.id)

      if (memberError) throw memberError
      const groupIds = (memberships || []).map((m) => m.group_id)

      if (!groupIds.length) {
        return bot.sendMessage(msg.chat.id, isRu ? 'Вы пока не добавлены ни в одну группу.' : "Siz hali hech qaysi guruhga qo'shilmagansiz.", {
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
          const time = formatZonedTime(s.scheduled_at, 'uz-UZ')
          const groupName = escapeHtml(s.group?.name || s.group?.subject || 'Dars')
          const teacherName = s.group?.teacher ? ` (${escapeHtml(s.group.teacher.first_name || '')})` : ''
          text += `• <b>${time}</b> — ${groupName}${teacherName}\n`
        })
        text += '\n'
      } else {
        text += isRu ? '<i>Сегодня уроков нет.</i>\n\n' : "<i>Bugun darslar yo'q.</i>\n\n"
      }

      if (upcomingSessions.length > 0) {
        text += isRu ? '<b>Ближайшие уроки:</b>\n' : '<b>Yaqin darslar:</b>\n'
        upcomingSessions.slice(0, 5).forEach((s) => {
          const dateStr = formatZonedDate(s.scheduled_at, isRu ? 'ru-RU' : 'uz-UZ')
          const time = formatZonedTime(s.scheduled_at, 'uz-UZ')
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

bot.onText(/^\/myref(?:@\w+)?(?:\s|$)/, async (msg) => {
  const user = await getUserRow(msg.from.id)
  const lang = user?.language || 'uz'

  if (user?.role !== 'teacher' && user?.role !== 'admin') {
    return bot.sendMessage(msg.chat.id, lang === 'ru' ? 'Эта команда доступна только учителям.' : "Bu buyruq faqat o'qituvchilar uchun mavjud.")
  }

  const link = `https://t.me/${BOT_USERNAME.replace('@', '')}/app?startapp=ref_${msg.from.id}`
  const text = lang === 'ru'
    ? `🔗 <b>Ваша реферальная ссылка:</b>\n\n<code>${escapeHtml(link)}</code>\n\nПриглашайте коллег и получайте +7 дней к подписке!`
    : `🔗 <b>Sizning referal havolangiz:</b>\n\n<code>${escapeHtml(link)}</code>\n\nHamkasblarni taklif qiling va obunangizga +7 kun qo'shib oling!`

  return bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' })
})

bot.onText(/^\/setlang(?:@\w+)?(?:\s|$)/, async (msg) => {
  const userRow = await getUserRow(msg.from.id)
  const lang = userRow?.language || 'uz'
  await bot.sendMessage(msg.chat.id, t(lang, 'select_lang'), {
    reply_markup: {
      inline_keyboard: [[
        { text: "🇺🇿 O'zbek", callback_data: 'lang_uz' },
        { text: '🇷🇺 Русский', callback_data: 'lang_ru' },
      ]],
    },
  })
})

bot.onText(/^\/pending(?:@\w+)?(?:\s|$)/, async (msg) => {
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
    await bot.sendMessage(msg.chat.id, '❌ Xatolik yuz berdi.')
  }
})

bot.onText(/^\/centers(?:@\w+)?(?:\s|$)/, async (msg) => {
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
    await bot.sendMessage(msg.chat.id, '❌ Xatolik yuz berdi.')
  }
})

bot.on('callback_query', async (query) => {
  const { data, from, message } = query
  const userRow = await getUserRow(from.id, { includeDeactivated: true })
  const lang = userRow?.language || 'uz'

  if (userRow?.deactivated_at) {
    return bot.answerCallbackQuery(query.id, { text: 'Account deactivated', show_alert: true }).catch(() => {})
  }

  if (data?.startsWith('p2p_paid_')) {
    const txId = data.slice('p2p_paid_'.length)
    try {
      if (!UUID_RE.test(txId)) {
        return bot.answerCallbackQuery(query.id, { text: 'Invalid ID', show_alert: true })
      }
      requireServiceSupabase()
      const { data: tx, error: txErr } = await supabase
        .from('billing_transactions')
        .select('id, center_id, requested_by, teacher_id, status, reference_code')
        .eq('id', txId)
        .maybeSingle()

      if (txErr) throw txErr
      if (!tx) return bot.answerCallbackQuery(query.id, { text: 'Topilmadi / Не найдено', show_alert: true })

      if (!canActOnBillingTransaction(userRow, tx)) {
        return bot.answerCallbackQuery(query.id, { text: "Ruxsat yo'q", show_alert: true })
      }
      if (!['pending', 'preparing'].includes(tx.status)) {
        return bot.answerCallbackQuery(query.id, { text: "Bu to'lov allaqachon yuborilgan", show_alert: true })
      }

      const { data: updated, error: updErr } = await supabase
        .from('billing_transactions')
        .update({ status: 'preparing' })
        .eq('id', txId)
        .in('status', ['pending', 'preparing'])
        .select('id')
        .maybeSingle()
      if (updErr) throw updErr
      if (!updated) {
        return bot.answerCallbackQuery(query.id, { text: "Bu to'lov allaqachon yuborilgan", show_alert: true })
      }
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
    } catch (e) {
      console.error('Payment callback error:', e.message)
      await bot.answerCallbackQuery(query.id, { text: t(lang, 'error_occurred'), show_alert: true }).catch(() => {})
    }
    return
  }

  if (data?.startsWith('p2p_send_noproof_')) {
    const txId = data.slice('p2p_send_noproof_'.length)
    try {
      if (!UUID_RE.test(txId)) {
        return bot.answerCallbackQuery(query.id, { text: 'Invalid ID', show_alert: true })
      }
      requireServiceSupabase()
      // Verify ownership BEFORE updating status (fixes IDOR)
      const { data: existingTx, error: lookupErr } = await supabase
        .from('billing_transactions')
        .select('id, requested_by, teacher_id, center_id, status')
        .eq('id', txId)
        .maybeSingle()

      if (lookupErr) throw lookupErr
      if (!existingTx) {
        return bot.answerCallbackQuery(query.id, { text: 'Topilmadi / Не найдено', show_alert: true })
      }
      if (!canActOnBillingTransaction(userRow, existingTx)) {
        return bot.answerCallbackQuery(query.id, { text: "Ruxsat yo'q", show_alert: true })
      }

      const { data: tx, error: updErr } = await supabase
        .from('billing_transactions')
        .update({ status: 'pending_review', submitted_at: new Date().toISOString() })
        .eq('id', txId)
        .in('status', ['pending', 'preparing'])
        .select('id, requested_by, teacher_id, center_id')
        .maybeSingle()

      if (updErr) throw updErr
      if (!tx) {
        return bot.answerCallbackQuery(query.id, { text: lang === 'ru' ? 'Заявка уже отправлена' : "So'rov allaqachon yuborilgan", show_alert: true })
      }
      await supabase.from('users').update({ awaiting_receipt_tx_id: null }).eq('id', userRow.id)

      await bot.answerCallbackQuery(query.id, { text: t(lang, 'admin_review'), show_alert: true })
      await notifySuperAdminOfPayment(tx.id)
      await bot.sendMessage(
        from.id,
        lang === 'ru'
          ? '⏳ Ваша заявка отправлена администратору. После проверки подписка активируется автоматически.'
          : "⏳ So'rovingiz administratorga yuborildi. Tekshirilgandan so'ng obuna avtomatik faollashadi."
      )
    } catch (e) {
      console.error('p2p_send_noproof error:', e.message)
      await bot.answerCallbackQuery(query.id, { text: t(lang, 'error_occurred'), show_alert: true }).catch(() => {})
    }
    return
  }

  if (data?.startsWith('p2p_approve_')) {
    const txId = data.slice('p2p_approve_'.length)
    try {
      if (!isSuperAdmin(from.id)) return bot.answerCallbackQuery(query.id, { text: 'Siz admin emassiz!', show_alert: true })
      if (!UUID_RE.test(txId)) return bot.answerCallbackQuery(query.id, { text: 'Invalid ID', show_alert: true })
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
        const expStr = formatZonedDate(rpcResult.new_expires_at, recipientLang === 'ru' ? 'ru-RU' : 'uz-UZ')
        const planTitle = escapeHtml(
          recipientLang === 'ru' ? (rpcResult.plan_name_ru || 'Pro') : (rpcResult.plan_name_uz || 'Pro')
        )
        const msgText = recipientLang === 'ru'
          ? `✅ <b>Оплата подтверждена!</b>\n\nТариф: <b>${planTitle}</b>\nДействует до: <b>${expStr}</b>`
          : `✅ <b>To'lovingiz tasdiqlandi!</b>\n\nTarif: <b>${planTitle}</b>\nAmal qilish muddati: <b>${expStr}</b>`
        await bot.sendMessage(rpcResult.recipient_telegram_id, msgText, { parse_mode: 'HTML' })
      }
    } catch (e) {
      console.error('Payment approve error:', e.message)
      await bot.answerCallbackQuery(query.id, { text: t(lang, 'error_occurred'), show_alert: true }).catch(() => {})
    }
    return
  }

  if (data?.startsWith('p2p_reject_')) {
    const txId = data.slice('p2p_reject_'.length)
    try {
      if (!isSuperAdmin(from.id)) return bot.answerCallbackQuery(query.id, { text: 'Siz admin emassiz!', show_alert: true })
      if (!UUID_RE.test(txId)) return bot.answerCallbackQuery(query.id, { text: 'Invalid ID', show_alert: true })
      requireServiceSupabase()

      const nowIso = new Date().toISOString()
      const { data: tx, error: updErr } = await supabase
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

      if (updErr) throw updErr
      if (!tx) return bot.answerCallbackQuery(query.id, { text: "Allaqachon ko'rib chiqilgan!", show_alert: true })

      await bot.answerCallbackQuery(query.id, { text: "To'lov rad etildi" })
      await editAdminReviewMessage(message, '❌ RAD ETILDI')

      const recipient = tx.payer || tx.teacher
      if (recipient?.telegram_id) {
        await bot.sendMessage(recipient.telegram_id, t(recipient.language || 'uz', 'admin_rejected'), { parse_mode: 'HTML' })
      }
    } catch (e) {
      console.error('Payment reject error:', e.message)
      await bot.answerCallbackQuery(query.id, { text: t(lang, 'error_occurred'), show_alert: true }).catch(() => {})
    }
    return
  }

  if (data?.startsWith('lang_')) {
    const newLang = data.slice('lang_'.length)
    if (!ALLOWED_LANGS.has(newLang)) {
      return bot.answerCallbackQuery(query.id, { text: t(lang, 'lang_error'), show_alert: true })
    }
    try {
      if (supabase) {
        const { error: langErr } = await supabase
          .from('users')
          .update({ language: newLang })
          .eq('telegram_id', from.id)
          .is('deactivated_at', null)
        if (langErr) throw langErr
      }
      const label = t(newLang, 'lang_saved')
      await bot.answerCallbackQuery(query.id, { text: label })
      if (message) await bot.editMessageText(label, { chat_id: message.chat.id, message_id: message.message_id })
    } catch (error) {
      console.error('Language update error:', error.message)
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
    if (!txId || !UUID_RE.test(txId)) return

    requireServiceSupabase()
    const { data: txCheck, error: checkErr } = await supabase
      .from('billing_transactions')
      .select('id, requested_by, teacher_id, center_id, status')
      .eq('id', txId)
      .maybeSingle()

    if (checkErr || !txCheck || !canActOnBillingTransaction(userRow, txCheck)) {
      await supabase.from('users').update({ awaiting_receipt_tx_id: null }).eq('id', userRow.id)
      return
    }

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
    const userRow = await getUserRow(msg.from.id, { includeDeactivated: true })
    const lang = userRow?.language || 'uz'
    if (userRow?.deactivated_at) return

    if (data?.action === 'set_role') {
      // Disallow overwriting an already-assigned role via web_app_data (prevents role hijack)
      if (userRow?.role) {
        const msgText = lang === 'ru'
          ? '⚠️ Роль уже назначена и не может быть изменена через это действие.'
          : "⚠️ Rol allaqachon belgilangan va bu amal orqali o'zgartirilmaydi."
        await bot.sendMessage(msg.chat.id, msgText)
        return
      }
      const requestedRole = ['teacher', 'student', 'parent'].includes(data.role) ? data.role : 'student'
      if (supabase) {
        await upsertTrustedTelegramUser(msg.from, { role: requestedRole })
      }
      const roleLabel = requestedRole === 'teacher' ? t(lang, 'teacher') : requestedRole === 'parent' ? t(lang, 'parent') : t(lang, 'student')
      await bot.sendMessage(msg.chat.id, t(lang, 'role_saved', roleLabel), { parse_mode: 'HTML' })
    }

    if (data?.action === 'payment_reminder') {
      const safeName = String(data.studentName || '').slice(0, 120)
      await bot.sendMessage(msg.chat.id, t(lang, 'payment_reminder', safeName), { parse_mode: 'HTML' })
    }
  } catch (error) {
    console.error('web_app_data error:', error.message)
  }
})

bot.on('pre_checkout_query', async (query) => {
  if (!supabase) return bot.answerPreCheckoutQuery(query.id, false, { error_message: 'Service unavailable' })
  try {
    const txId = query.invoice_payload
    if (!UUID_RE.test(txId || '')) {
      return bot.answerPreCheckoutQuery(query.id, false, { error_message: "Noto'g'ri to'lov identifikatori." })
    }
    const { data: tx, error } = await supabase
      .from('billing_transactions')
      .select('id, status, amount')
      .eq('id', txId)
      .maybeSingle()
    if (error || !tx || !['pending', 'preparing'].includes(tx.status)) {
      return bot.answerPreCheckoutQuery(query.id, false, { error_message: "To'lov allaqachon qabul qilingan yoki bekor qilingan." })
    }
    if (query.currency !== 'UZS' || Number(query.total_amount) !== Number(tx.amount) * 100) {
      return bot.answerPreCheckoutQuery(query.id, false, { error_message: "To'lov summasi mos kelmadi." })
    }
    await bot.answerPreCheckoutQuery(query.id, true)
  } catch (error) {
    console.error('pre_checkout_query error:', error.message)
    await bot.answerPreCheckoutQuery(query.id, false, { error_message: "Tizimda xatolik yuz berdi. Iltimos keyinroq urinib ko'ring." })
  }
})

bot.on('successful_payment', async (msg) => {
  try {
    const payment = msg.successful_payment
    const txId = payment?.invoice_payload
    if (!UUID_RE.test(txId || '')) return

    const { data: tx, error: txErr } = await supabase
      .from('billing_transactions')
      .select('id, subscription_id, center_id, plan_id, amount, status')
      .eq('id', txId)
      .maybeSingle()

    if (txErr || !tx || tx.status === 'paid') return
    if (payment.currency !== 'UZS' || Number(payment.total_amount) !== Number(tx.amount) * 100) {
      console.error('successful_payment amount/currency mismatch:', {
        txId,
        expected: Number(tx.amount) * 100,
        got: payment.total_amount,
        currency: payment.currency,
      })
      return
    }

    const nowIso = new Date().toISOString()
    // Atomic CAS guard so concurrent webhook deliveries cannot extend the subscription twice
    const { data: paidTx, error: updErr } = await supabase
      .from('billing_transactions')
      .update({
        status: 'paid',
        completed_at: nowIso,
        click_trans_id: payment.provider_payment_charge_id || null,
      })
      .eq('id', txId)
      .in('status', ['pending', 'preparing'])
      .select('id, subscription_id, center_id, plan_id')
      .maybeSingle()

    if (updErr) throw updErr
    if (!paidTx) return

    const { data: sub, error: subErr } = await supabase
      .from('subscriptions')
      .select('id, center_id, expires_at')
      .eq('id', paidTx.subscription_id)
      .maybeSingle()

    if (subErr) throw subErr
    if (sub && (!paidTx.center_id || sub.center_id === paidTx.center_id)) {
      const cycleDays = config.BILLING_CYCLE_DAYS || 30
      let newExpires = new Date()
      const currentExpires = new Date(sub.expires_at)
      if (currentExpires > newExpires) newExpires = currentExpires
      newExpires.setDate(newExpires.getDate() + cycleDays)

      const { error: subUpdErr } = await supabase
        .from('subscriptions')
        .update({
          status: 'active',
          ...(paidTx.plan_id ? { plan_id: paidTx.plan_id } : {}),
          expires_at: newExpires.toISOString(),
          updated_at: nowIso,
        })
        .eq('id', sub.id)
      if (subUpdErr) throw subUpdErr
    }

    const userRow = await getUserRow(msg.from.id)
    const lang = userRow?.language || 'uz'
    await bot.sendMessage(msg.chat.id, t(lang, 'subscription_active'), { parse_mode: 'HTML' })
  } catch (error) {
    console.error('successful_payment error:', error.message)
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
