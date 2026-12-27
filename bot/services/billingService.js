import { randomBytes } from 'node:crypto'
import {
  supabase,
  requireServiceSupabase,
  requireUserRow,
  requireGroupOwner,
  requireGroupMember,
  requireCenterBillingAccess,
} from '../db.js'
import { sendBotMessage } from '../bot.js'
import { config } from '../config.js'
import { escapeHtml, getCurrentPeriod } from '../helpers.js'
import {
  ensureTrialSubscriptionForCenter,
  getActivePlans,
  getCenterSubscriptionState,
  sanitizeSubscriptionState,
} from './subscriptionService.js'

function generateReferenceCode() {
  return `TS-${randomBytes(4).toString('hex').toUpperCase()}`
}

export async function handlePaymentMarkPaid(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)

  if (user.role !== 'admin' && user.role !== 'teacher') {
    const err = new Error('Forbidden: Staff access required')
    err.status = 403
    throw err
  }

  const { data: payment, error: lookupError } = await supabaseClient
    .from('payments')
    .select('id, teacher_id, group_id, amount, paid_amount, status, paid_at, group:groups(center_id)')
    .eq('id', body.paymentId)
    .maybeSingle()

  if (lookupError) throw lookupError
  if (!payment) {
    const err = new Error('Payment not found')
    err.status = 404
    throw err
  }

  const sameCenter = Boolean(user.center_id && payment.group?.center_id === user.center_id)
  const isSameCenterAdmin = user.role === 'admin' && sameCenter
  const isSameCenterTeacher = user.role === 'teacher' && sameCenter && payment.teacher_id === user.id
  if (!isSameCenterAdmin && !isSameCenterTeacher) {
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
      paid_amount: Math.max(Number(payment.amount) || 0, 0),
      method: body.method || 'cash',
      note: body.note || '',
      paid_at: new Date().toISOString(),
    })
    .eq('id', body.paymentId)
    .neq('status', 'paid')
    .select('id, status, paid_amount, paid_at')
    .maybeSingle()

  if (error) throw error
  if (!updated) {
    return { ok: true, alreadyPaid: true }
  }
  return { ok: true, alreadyPaid: false, paid_amount: updated.paid_amount, paid_at: updated.paid_at }
}

function paymentAccessError(user, payment) {
  const sameCenter = Boolean(user.center_id && payment.group?.center_id === user.center_id)
  const isSameCenterAdmin = user.role === 'admin' && sameCenter
  const isSameCenterTeacher = user.role === 'teacher' && sameCenter && payment.teacher_id === user.id
  if (!isSameCenterAdmin && !isSameCenterTeacher) {
    const err = new Error('Unauthorized')
    err.status = 403
    throw err
  }
}

function derivePaymentStatus(amount, paidAmount) {
  const invoice = Math.max(Number(amount) || 0, 0)
  const paid = Math.max(Number(paidAmount) || 0, 0)
  if (paid <= 0) return 'unpaid'
  if (paid >= invoice && invoice > 0) return 'paid'
  return 'partial'
}

export async function handlePaymentRecord(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)

  if (user.role !== 'admin' && user.role !== 'teacher') {
    const err = new Error('Forbidden: Staff access required')
    err.status = 403
    throw err
  }

  const { data: payment, error: lookupError } = await supabaseClient
    .from('payments')
    .select('id, teacher_id, group_id, amount, paid_amount, status, method, note, paid_at, group:groups(center_id)')
    .eq('id', body.paymentId)
    .maybeSingle()

  if (lookupError) throw lookupError
  if (!payment) {
    const err = new Error('Payment not found')
    err.status = 404
    throw err
  }

  paymentAccessError(user, payment)

  if (payment.status === 'paid') {
    return {
      ok: true,
      alreadyPaid: true,
      paid_amount: payment.paid_amount,
      status: 'paid',
      paid_at: payment.paid_at || null,
    }
  }

  const invoiceAmount = Math.max(Number(payment.amount) || 0, 0)
  const currentPaid = Math.max(Number(payment.paid_amount) || 0, 0)
  const remaining = Math.max(invoiceAmount - currentPaid, 0)
  const increment = body.amount === undefined || body.amount === null
    ? remaining
    : Math.round(Number(body.amount))

  if (!Number.isFinite(increment) || increment <= 0) {
    const err = new Error('amount must be > 0')
    err.status = 400
    throw err
  }
  if (increment > remaining) {
    const err = new Error('amount exceeds remaining balance')
    err.status = 400
    err.code = 'PAYMENT_AMOUNT_EXCEEDS_BALANCE'
    throw err
  }

  const nextPaid = currentPaid + increment
  const nextStatus = derivePaymentStatus(invoiceAmount, nextPaid)
  const paidAt = nextStatus === 'paid' ? new Date().toISOString() : (payment.paid_at || null)

  const { data: updated, error } = await supabaseClient
    .from('payments')
    .update({
      status: nextStatus,
      paid_amount: nextPaid,
      method: body.method || payment.method || 'cash',
      note: body.note !== undefined && body.note !== null ? body.note : (payment.note || ''),
      paid_at: paidAt,
      voided_at: null,
      void_reason: null,
      voided_by: null,
    })
    .eq('id', body.paymentId)
    .eq('paid_amount', currentPaid)
    .neq('status', 'paid')
    .select('id, status, paid_amount, paid_at')
    .maybeSingle()

  if (error) throw error
  if (!updated) {
    const err = new Error('Payment was updated concurrently; retry')
    err.status = 409
    err.code = 'PAYMENT_CONFLICT'
    throw err
  }

  return {
    ok: true,
    alreadyPaid: false,
    status: updated.status,
    paid_amount: updated.paid_amount,
    paid_at: updated.paid_at,
  }
}

export async function handlePaymentVoid(telegramUser, body, deps = {}) {
  const supabaseClient = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)

  if (user.role !== 'admin' && user.role !== 'teacher') {
    const err = new Error('Forbidden: Staff access required')
    err.status = 403
    throw err
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length < 3) {
    const err = new Error('reason is required to void a payment')
    err.status = 400
    err.code = 'VOID_REASON_REQUIRED'
    throw err
  }

  const { data: payment, error: lookupError } = await supabaseClient
    .from('payments')
    .select('id, teacher_id, group_id, amount, paid_amount, status, paid_at, group:groups(center_id)')
    .eq('id', body.paymentId)
    .maybeSingle()

  if (lookupError) throw lookupError
  if (!payment) {
    const err = new Error('Payment not found')
    err.status = 404
    throw err
  }

  paymentAccessError(user, payment)

  const currentPaid = Math.max(Number(payment.paid_amount) || 0, 0)
  if (payment.status === 'unpaid' && currentPaid <= 0) {
    const err = new Error('Payment has no recorded amount to void')
    err.status = 409
    err.code = 'PAYMENT_NOT_VOIDABLE'
    throw err
  }

  const { data: updated, error } = await supabaseClient
    .from('payments')
    .update({
      status: 'unpaid',
      paid_amount: 0,
      paid_at: null,
      voided_at: new Date().toISOString(),
      void_reason: reason.slice(0, 500),
      voided_by: user.id,
    })
    .eq('id', body.paymentId)
    .eq('status', payment.status)
    .eq('paid_amount', currentPaid)
    .in('status', ['paid', 'partial'])
    .select('id, status, paid_amount, voided_at, void_reason')
    .maybeSingle()

  if (error) throw error
  if (!updated) {
    const err = new Error('Payment cannot be voided')
    err.status = 409
    throw err
  }

  return {
    ok: true,
    payment: updated,
    voided: true,
  }
}

export async function handlePaymentCreate(telegramUser, body, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)
  const group = await requireGroupOwner(user.id, body.groupId, user.role, user.center_id, deps)
  await requireGroupMember(body.studentId, body.groupId, deps)

  const amount = Number(body.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    const err = new Error('amount must be > 0')
    err.status = 400
    throw err
  }

  const currentPeriod = getCurrentPeriod()
  const month = Number(body.month)
  const year = body.year !== undefined ? Number(body.year) : currentPeriod.year

  if (!Number.isInteger(month) || month < 1 || month > 12) {
    const err = new Error('month must be an integer between 1 and 12')
    err.status = 400
    throw err
  }
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    const err = new Error('year must be an integer between 2020 and 2100')
    err.status = 400
    throw err
  }

  const { data, error } = await db
    .from('payments')
    .insert({
      student_id: body.studentId,
      group_id: body.groupId,
      teacher_id: group.teacher_id,
      amount,
      paid_amount: 0,
      period_month: month,
      period_year: year,
      status: 'unpaid',
    })
    .select('id, student_id, teacher_id, group_id, amount, paid_amount, status, period_month, period_year, created_at')
    .single()

  if (error) {
    if (error.code === '23505') {
      const conflictErr = new Error('Payment already exists for this student, group, and period')
      conflictErr.status = 409
      conflictErr.code = 'PAYMENT_EXISTS'
      throw conflictErr
    }
    throw error
  }
  return { ok: true, payment: data }
}

// ─── Multi-Tenant SaaS Manual Billing API ──────────────────

export async function handleBillingStatus(telegramUser, _body = {}, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const getSubState = deps.getCenterSubscriptionState || getCenterSubscriptionState
  const getPlans = deps.getActivePlans || getActivePlans
  const ensureTrial = deps.ensureTrialSubscriptionForCenter || ensureTrialSubscriptionForCenter

  requireService()
  const user = await getUser(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user, deps)

  await ensureTrial(center.id, center.owner_id || user.id, deps)

  const queries = [
    getSubState(center.id, { includeUsage: true }, deps),
    getPlans(deps),
  ]

  // Only owners/admins receive center billing transactions and manual transfer card details.
  if (canManage) {
    queries.push(
      db
        .from('billing_transactions')
        .select(`
          id, reference_code, amount, status, receipt_type, receipt_note, rejection_reason,
          created_at, submitted_at, completed_at, plan_id,
          plan:subscription_plans(slug, name_uz, name_ru)
        `)
        .eq('center_id', center.id)
        .order('created_at', { ascending: false })
        .limit(15)
    )
  }

  const [state, plans, txRes] = await Promise.all(queries)
  if (txRes?.error) throw txRes.error

  return {
    ok: true,
    center,
    canManage,
    subscription: sanitizeSubscriptionState(state),
    plans: (plans || []).filter((p) => p.price_uzs > 0 && p.slug !== 'trial'),
    transactions: canManage ? (txRes?.data || []) : [],
    cardNumber: canManage ? config.PAYMENT_CARD_NUMBER : null,
    cardHolder: canManage ? (config.PAYMENT_CARD_HOLDER || '') : null,
    botUsername: (config.BOT_USERNAME || 'tutorspace_app_bot').replace(/^@/, ''),
  }
}

export async function handleBillingCreateOrder(telegramUser, body, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const notify = deps.sendBotMessage || sendBotMessage
  requireService()
  const user = await getUser(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user, deps)

  if (!canManage) {
    const err = new Error('Forbidden: Only the center owner or administrator can manage subscriptions')
    err.status = 403
    throw err
  }

  const planSlug = String(body.planId || '').trim()
  const { data: plan, error: planError } = await db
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

  const sub = await ensureTrialSubscriptionForCenter(center.id, center.owner_id || user.id, deps)

  let tx = null
  let referenceCode = null
  for (let attempt = 0; attempt < 3; attempt++) {
    referenceCode = generateReferenceCode()
    const { data, error: txError } = await db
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

    if (!txError) {
      tx = data
      break
    }
    if (txError.code !== '23505') throw txError
  }

  if (!tx) {
    const err = new Error('Failed to generate unique reference code')
    err.status = 500
    throw err
  }

  const isRu = user.language === 'ru'
  const cardLine = config.PAYMENT_CARD_HOLDER
    ? `${escapeHtml(config.PAYMENT_CARD_NUMBER)} (${escapeHtml(config.PAYMENT_CARD_HOLDER)})`
    : escapeHtml(config.PAYMENT_CARD_NUMBER)
  const amountStr = Number(plan.price_uzs).toLocaleString('ru-RU')
  const planName = escapeHtml(isRu ? plan.name_ru : plan.name_uz)
  const centerName = escapeHtml(center.name)
  const cycleDays = config.BILLING_CYCLE_DAYS || 30

  const text = isRu
    ? `💳 <b>Оплата подписки TutorSpace</b>\n\n` +
      `Центр: <b>${centerName}</b>\n` +
      `Тариф: <b>${planName}</b> (${cycleDays} дней)\n` +
      `Сумма: <b>${amountStr} UZS</b>\n` +
      `Код платежа: <code>${referenceCode}</code>\n` +
      `Карта: <code>${cardLine}</code>\n\n` +
      `Переведите точную сумму на карту, затем нажмите кнопку ниже и отправьте скриншот/чек.`
    : `💳 <b>TutorSpace obuna to'lovi</b>\n\n` +
      `Markaz: <b>${centerName}</b>\n` +
      `Tarif: <b>${planName}</b> (${cycleDays} kun)\n` +
      `Summa: <b>${amountStr} UZS</b>\n` +
      `To'lov kodi: <code>${referenceCode}</code>\n` +
      `Karta: <code>${cardLine}</code>\n\n` +
      `Kartaga aniq summani o'tkazing, so'ng quyidagi tugmani bosib chek/skrinshotni yuboring.`

  if (telegramUser.id) {
    try {
      await notify(telegramUser.id, text, {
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

export async function handleBillingSubmitPayment(telegramUser, body, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  const notify = deps.sendBotMessage || sendBotMessage
  requireService()
  const user = await getUser(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user, deps)

  if (!canManage) {
    const err = new Error('Forbidden: Only the center owner or administrator can submit payments')
    err.status = 403
    throw err
  }

  const orderId = body.orderId
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 500) : null

  const updatePayload = {
    status: 'preparing',
    ...(note !== null ? { receipt_note: note } : {}),
  }

  // Atomic CAS status guard: only transition from pending/preparing so paid/pending_review/cancelled orders cannot revert.
  const { data: tx, error: updateError } = await db
    .from('billing_transactions')
    .update(updatePayload)
    .eq('id', orderId)
    .eq('center_id', center.id)
    .in('status', ['pending', 'preparing'])
    .select('id, center_id, status, amount, reference_code')
    .maybeSingle()

  if (updateError) throw updateError
  if (!tx) {
    const { data: existing, error: lookupError } = await db
      .from('billing_transactions')
      .select('id, status')
      .eq('id', orderId)
      .eq('center_id', center.id)
      .maybeSingle()
    if (lookupError) throw lookupError
    if (!existing) {
      const err = new Error('Payment order not found')
      err.status = 404
      throw err
    }
    const err = new Error(`Payment order is already ${existing.status}`)
    err.status = 409
    err.code = 'INVALID_ORDER_STATUS'
    throw err
  }

  const { error: awaitingErr } = await db
    .from('users')
    .update({ awaiting_receipt_tx_id: tx.id })
    .eq('id', user.id)
  if (awaitingErr) throw awaitingErr

  const isRu = user.language === 'ru'
  if (telegramUser.id) {
    const ref = tx.reference_code || tx.id.slice(0, 8)
    const text = isRu
      ? `📸 <b>Отправьте чек или скриншот перевода</b> для заявки <code>${escapeHtml(ref)}</code>.\n\nВы можете отправить фото, PDF-файл или текстовый комментарий. Если чека нет, нажмите кнопку ниже.`
      : `📸 <b>${escapeHtml(ref)}</b> buyurtmasi uchun <b>to'lov cheki yoki skrinshotini yuboring</b>.\n\nRasm, PDF fayl yoki qisqa izoh yuborishingiz mumkin. Chek bo'lmasa, quyidagi tugmani bosing.`

    try {
      await notify(telegramUser.id, text, {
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

export async function handleBillingCancelOrder(telegramUser, body, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user, deps)

  if (!canManage) {
    const err = new Error('Forbidden')
    err.status = 403
    throw err
  }

  const { data: tx, error } = await db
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

  await db
    .from('users')
    .update({ awaiting_receipt_tx_id: null })
    .eq('id', user.id)
    .eq('awaiting_receipt_tx_id', tx.id)

  return { ok: true }
}

export async function handleToggleAutoRenew(telegramUser, body, deps = {}) {
  const db = deps.supabase || supabase
  const requireService = deps.requireServiceSupabase || requireServiceSupabase
  const getUser = deps.requireUserRow || requireUserRow
  requireService()
  const user = await getUser(telegramUser)
  const { center, canManage } = await requireCenterBillingAccess(user, deps)

  if (!canManage) {
    const err = new Error('Unauthorized')
    err.status = 403
    throw err
  }

  const { data: sub, error: subErr } = await db
    .from('subscriptions')
    .select('id')
    .eq('center_id', center.id)
    .maybeSingle()

  if (subErr) throw subErr
  if (!sub) {
    const err = new Error('Subscription not found')
    err.status = 404
    throw err
  }

  const { error } = await db
    .from('subscriptions')
    .update({ auto_renew: Boolean(body.autoRenew) })
    .eq('id', sub.id)

  if (error) throw error
  return { ok: true }
}
