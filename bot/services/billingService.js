import { randomBytes } from 'node:crypto'
import {
  supabase,
  requireServiceSupabase,
  requireUserRow,
  requireGroupOwner,
  requireGroupMember,
  requireCenterBillingAccess,
} from '../db.js'
import { getBot } from '../bot.js'
import { config } from '../config.js'
import { escapeHtml } from '../helpers.js'
import {
  ensureTrialSubscriptionForCenter,
  getActivePlans,
  getCenterSubscriptionState,
  sanitizeSubscriptionState,
} from './subscriptionService.js'

function generateReferenceCode() {
  return `TS-${randomBytes(3).toString('hex').toUpperCase()}`
}

export async function handlePaymentMarkPaid(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)

  const { data: payment, error: lookupError } = await supabaseClient
    .from('payments')
    .select('id, teacher_id, group_id, status, paid_at, group:groups(center_id)')
    .eq('id', body.paymentId)
    .maybeSingle()

  if (lookupError) throw lookupError
  if (!payment) {
    const err = new Error('Payment not found')
    err.status = 404
    throw err
  }

  const isSameCenterAdmin = user.role === 'admin' && user.center_id && payment.group?.center_id === user.center_id
  if (!isSameCenterAdmin && payment.teacher_id !== user.id) {
    const err = new Error('Unauthorized')
    err.status = 403
    throw err
  }

  if (payment.status === 'paid') {
    return { ok: true, alreadyPaid: true, paid_at: payment.paid_at || null }
  }

  const { data: updated, error } = await supabaseClient
    .from('payments')
    .update({
      status: 'paid',
      method: body.method || 'cash',
      note: body.note || '',
      paid_at: new Date().toISOString(),
    })
    .eq('id', body.paymentId)
    .neq('status', 'paid')
    .select('id, status, paid_at')
    .maybeSingle()

  if (error) throw error
  if (!updated) {
    return { ok: true, alreadyPaid: true }
  }
  return { ok: true, alreadyPaid: false, paid_at: updated.paid_at }
}

export async function handlePaymentCreate(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const group = await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)
  await requireGroupMember(body.studentId, body.groupId)

  const { data, error } = await supabase
    .from('payments')
    .insert({
      student_id: body.studentId,
      group_id: body.groupId,
      teacher_id: group.teacher_id,
      amount: body.amount,
      period_month: body.month,
      period_year: body.year || new Date().getFullYear(),
      status: 'unpaid',
    })
    .select('id, student_id, teacher_id, group_id, amount, status, period_month, period_year, created_at')
    .single()

  if (error) throw error
  return { ok: true, payment: data }
}

// ─── Multi-Tenant SaaS Manual Billing API ──────────────────

export async function handleBillingStatus(telegramUser) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user)

  await ensureTrialSubscriptionForCenter(center.id, center.owner_id || user.id)

  const [state, plans, txRes] = await Promise.all([
    getCenterSubscriptionState(center.id, { includeUsage: true }),
    getActivePlans(),
    supabase
      .from('billing_transactions')
      .select(`
        id, reference_code, amount, status, receipt_type, receipt_note, rejection_reason,
        created_at, submitted_at, completed_at, plan_id,
        plan:subscription_plans(slug, name_uz, name_ru)
      `)
      .eq('center_id', center.id)
      .order('created_at', { ascending: false })
      .limit(15),
  ])

  if (txRes.error) throw txRes.error

  return {
    ok: true,
    center,
    canManage,
    subscription: sanitizeSubscriptionState(state),
    plans: plans.filter((p) => p.price_uzs > 0 && p.slug !== 'trial'),
    transactions: txRes.data || [],
    cardNumber: config.PAYMENT_CARD_NUMBER,
    cardHolder: config.PAYMENT_CARD_HOLDER || '',
    botUsername: (config.BOT_USERNAME || 'tutorspace_app_bot').replace(/^@/, ''),
  }
}

export async function handleBillingCreateOrder(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user)

  if (!canManage) {
    const err = new Error('Forbidden: Only the center owner or administrator can manage subscriptions')
    err.status = 403
    throw err
  }

  const planSlug = String(body.planId || '').trim()
  const { data: plan, error: planError } = await supabase
    .from('subscription_plans')
    .select('id, slug, name_uz, name_ru, price_uzs, max_teachers, max_groups, max_students, is_active')
    .eq('slug', planSlug)
    .eq('is_active', true)
    .maybeSingle()

  if (planError) throw planError
  if (!plan || plan.price_uzs <= 0) {
    const err = new Error('Invalid subscription plan')
    err.status = 400
    throw err
  }

  const sub = await ensureTrialSubscriptionForCenter(center.id, center.owner_id || user.id)
  const referenceCode = generateReferenceCode()

  const { data: tx, error: txError } = await supabase
    .from('billing_transactions')
    .insert({
      center_id: center.id,
      teacher_id: user.id,
      requested_by: user.id,
      subscription_id: sub.id,
      plan_id: plan.id,
      merchant_prepare_id: plan.id,
      reference_code: referenceCode,
      amount: plan.price_uzs,
      status: 'pending',
    })
    .select('id, reference_code, amount, status, created_at')
    .single()

  if (txError) throw txError

  const isRu = user.language === 'ru'
  const cardLine = config.PAYMENT_CARD_HOLDER
    ? `${escapeHtml(config.PAYMENT_CARD_NUMBER)} (${escapeHtml(config.PAYMENT_CARD_HOLDER)})`
    : escapeHtml(config.PAYMENT_CARD_NUMBER)
  const amountStr = Number(plan.price_uzs).toLocaleString('ru-RU')
  const planName = escapeHtml(isRu ? plan.name_ru : plan.name_uz)
  const centerName = escapeHtml(center.name)

  const text = isRu
    ? `💳 <b>Оплата подписки TutorSpace</b>\n\n` +
      `Центр: <b>${centerName}</b>\n` +
      `Тариф: <b>${planName}</b> (30 дней)\n` +
      `Сумма: <b>${amountStr} UZS</b>\n` +
      `Код платежа: <code>${referenceCode}</code>\n` +
      `Карта: <code>${cardLine}</code>\n\n` +
      `Переведите точную сумму на карту, затем нажмите кнопку ниже и отправьте скриншот/чек.`
    : `💳 <b>TutorSpace obuna to'lovi</b>\n\n` +
      `Markaz: <b>${centerName}</b>\n` +
      `Tarif: <b>${planName}</b> (30 kun)\n` +
      `Summa: <b>${amountStr} UZS</b>\n` +
      `To'lov kodi: <code>${referenceCode}</code>\n` +
      `Karta: <code>${cardLine}</code>\n\n` +
      `Kartaga aniq summani o'tkazing, so'ng quyidagi tugmani bosib chek/skrinshotni yuboring.`

  const bot = getBot()
  if (bot && telegramUser.id) {
    try {
      await bot.sendMessage(telegramUser.id, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            {
              text: isRu ? '✅ Я перевёл — отправить чек' : "✅ O'tkazdim — chek yuborish",
              callback_data: `p2p_paid_${tx.id}`,
            },
          ]],
        },
      })
    } catch (err) {
      console.error('Failed to send payment instructions in Telegram:', err.message)
    }
  }

  return {
    ok: true,
    orderId: tx.id,
    referenceCode,
    amount: plan.price_uzs,
    plan,
    cardNumber: config.PAYMENT_CARD_NUMBER,
    cardHolder: config.PAYMENT_CARD_HOLDER || '',
    botUsername: (config.BOT_USERNAME || 'tutorspace_app_bot').replace(/^@/, ''),
  }
}

export async function handleBillingSubmitPayment(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user)

  if (!canManage) {
    const err = new Error('Forbidden: Only the center owner or administrator can submit payments')
    err.status = 403
    throw err
  }

  const orderId = body.orderId
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : null

  const { data: tx, error } = await supabase
    .from('billing_transactions')
    .select('id, center_id, status, amount, reference_code, plan:subscription_plans(name_uz, name_ru)')
    .eq('id', orderId)
    .eq('center_id', center.id)
    .maybeSingle()

  if (error) throw error
  if (!tx) {
    const err = new Error('Payment order not found')
    err.status = 404
    throw err
  }

  if (['paid', 'cancelled'].includes(tx.status)) {
    const err = new Error(`Payment order is already ${tx.status}`)
    err.status = 400
    throw err
  }

  const updatePayload = {
    status: 'preparing',
    ...(note !== null ? { receipt_note: note } : {}),
  }

  await supabase.from('billing_transactions').update(updatePayload).eq('id', tx.id)
  await supabase.from('users').update({ awaiting_receipt_tx_id: tx.id }).eq('id', user.id)

  const isRu = user.language === 'ru'
  const bot = getBot()
  if (bot && telegramUser.id) {
    const ref = tx.reference_code || tx.id.slice(0, 8)
    const text = isRu
      ? `📸 <b>Отправьте чек или скриншот перевода</b> для заявки <code>${escapeHtml(ref)}</code>.\n\nВы можете отправить фото, PDF-файл или текстовый комментарий. Если чека нет, нажмите кнопку ниже.`
      : `📸 <b>${escapeHtml(ref)}</b> buyurtmasi uchun <b>to'lov cheki yoki skrinshotini yuboring</b>.\n\nRasm, PDF fayl yoki qisqa izoh yuborishingiz mumkin. Chek bo'lmasa, quyidagi tugmani bosing.`

    try {
      await bot.sendMessage(telegramUser.id, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[
            {
              text: isRu ? '📤 Отправить без фото' : '📤 Rasmsiz yuborish',
              callback_data: `p2p_send_noproof_${tx.id}`,
            },
          ]],
        },
      })
    } catch (err) {
      console.error('Failed to send receipt request prompt:', err.message)
    }
  }

  return { ok: true, orderId: tx.id, status: 'preparing' }
}

export async function handleBillingCancelOrder(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user)

  if (!canManage) {
    const err = new Error('Forbidden')
    err.status = 403
    throw err
  }

  const { data: tx, error } = await supabase
    .from('billing_transactions')
    .update({ status: 'cancelled', completed_at: new Date().toISOString() })
    .eq('id', body.orderId)
    .eq('center_id', center.id)
    .in('status', ['pending', 'preparing'])
    .select('id')
    .maybeSingle()

  if (error) throw error
  if (!tx) {
    const err = new Error('Order cannot be cancelled')
    err.status = 400
    throw err
  }

  await supabase
    .from('users')
    .update({ awaiting_receipt_tx_id: null })
    .eq('id', user.id)
    .eq('awaiting_receipt_tx_id', tx.id)

  return { ok: true }
}

export async function handleToggleAutoRenew(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user)

  if (!canManage) {
    const err = new Error('Unauthorized')
    err.status = 403
    throw err
  }

  const { data: sub } = await supabase
    .from('subscriptions')
    .select('id')
    .eq('center_id', center.id)
    .maybeSingle()

  if (!sub) throw new Error('Subscription not found')

  const { error } = await supabase
    .from('subscriptions')
    .update({ auto_renew: Boolean(body.autoRenew) })
    .eq('id', sub.id)

  if (error) throw error
  return { ok: true }
}
