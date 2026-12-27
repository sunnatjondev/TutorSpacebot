import { t } from '../i18n.js'
import { getZonedParts, getDaysInMonth, clampBillingDay } from '../lib/time.js'
import { deriveSubscriptionAccess, isSubscriptionWritable } from '../lib/subscriptionAccess.js'
import { shouldSkipNonCriticalNotification } from '../lib/quietHours.js'

export async function runAutoBilling(bot, supabase, claimNotification, now = new Date()) {
  try {
    const parts = getZonedParts(now)
    const dayOfMonth = parts.day
    const currentMonth = parts.month
    const currentYear = parts.year
    const lastDayOfMonth = getDaysInMonth(currentYear, currentMonth)

    let groupsQuery = supabase
      .from('groups')
      .select(`
        id, name, teacher_id, center_id, billing_day, price_per_month,
        group_members (
          student:users!group_members_student_id_fkey(id, telegram_id, language, first_name, last_name)
        )
      `)
      .not('price_per_month', 'is', null)

    if (dayOfMonth === 1) {
      groupsQuery = groupsQuery.or(`billing_day.eq.${dayOfMonth},billing_day.is.null`)
    } else if (dayOfMonth === lastDayOfMonth) {
      groupsQuery = groupsQuery.gte('billing_day', dayOfMonth)
    } else {
      groupsQuery = groupsQuery.eq('billing_day', dayOfMonth)
    }

    const { data: groups, error } = await groupsQuery
    if (error) throw error

    // Load center subscription statuses once so expired centers are skipped
    const centerIds = Array.from(new Set((groups || []).map((g) => g.center_id).filter(Boolean)))
    const activeCenterIds = new Set()
    if (centerIds.length) {
      const { data: subs, error: subsErr } = await supabase
        .from('subscriptions')
        .select('center_id, status, expires_at')
        .in('center_id', centerIds)
      if (subsErr) throw subsErr
      for (const sub of subs || []) {
        if (sub.status !== 'cancelled' && sub.expires_at) {
          const access = deriveSubscriptionAccess(sub.expires_at, now).access
          if (isSubscriptionWritable(access)) {
            activeCenterIds.add(sub.center_id)
          }
        }
      }
    }

    for (const group of groups || []) {
      const effectiveDay = clampBillingDay(group.billing_day ?? 1, currentYear, currentMonth)
      if (effectiveDay !== dayOfMonth) continue
      if (group.center_id && !activeCenterIds.has(group.center_id)) continue

      const amount = Number(group.price_per_month) || 0
      if (amount <= 0) continue

      for (const member of group.group_members || []) {
        const student = member.student
        if (!student) continue

        const { data: existingPayment, error: existingErr } = await supabase
          .from('payments')
          .select('id')
          .eq('student_id', student.id)
          .eq('group_id', group.id)
          .eq('period_month', currentMonth)
          .eq('period_year', currentYear)
          .maybeSingle()

        if (existingErr) {
          console.error('Auto billing lookup error:', existingErr.message)
          continue
        }

        if (!existingPayment) {
          const { error: insertError } = await supabase.from('payments').insert({
            student_id: student.id,
            group_id: group.id,
            teacher_id: group.teacher_id,
            amount,
            paid_amount: 0,
            period_month: currentMonth,
            period_year: currentYear,
            status: 'unpaid',
          })

          if (insertError) {
            if (insertError.code !== '23505') console.error('Auto billing insert error:', insertError.message)
            continue
          }

          // Notify student — pass numeric telegram_id (BIGINT), never UUID student.id
          if (student.telegram_id && bot && !shouldSkipNonCriticalNotification(now)) {
            const claimed = await claimNotification(
              'auto_bill_create',
              `${group.id}_${currentMonth}_${currentYear}`,
              student.telegram_id
            )
            if (claimed) {
              const lang = student.language || 'uz'
              const msg = t(lang, 'auto_billed', amount.toLocaleString('ru-RU'), group.name || 'Guruh')
              await bot.sendMessage(student.telegram_id, msg, { parse_mode: 'HTML' }).catch((err) => {
                console.error(`Failed to send auto billing notice to ${student.telegram_id}:`, err.message)
              })
            }
          }

          // Notify parents (strictly scoped to group's center)
          if (group.center_id && bot) {
            try {
              const { data: parents, error: parentsErr } = await supabase
                .from('parent_relations')
                .select('parent:users!parent_id(telegram_id, language)')
                .eq('student_id', student.id)
                .eq('center_id', group.center_id)

              if (parentsErr) throw parentsErr

              if (parents && parents.length > 0) {
                const studentName = `${student.first_name || ''} ${student.last_name || ''}`.trim() || 'Talaba'
                const groupName = group.name || 'Guruh'
                const amountStr = amount.toLocaleString('ru-RU')

                for (const p of parents) {
                  const parentUser = p.parent
                  if (parentUser?.telegram_id && !shouldSkipNonCriticalNotification(now)) {
                    try {
                      const claimedParent = await claimNotification(
                        'parent_payment_alert',
                        `${group.id}_${currentMonth}_${currentYear}_${student.id}`,
                        parentUser.telegram_id
                      )
                      if (claimedParent) {
                        const lang = parentUser.language || 'uz'
                        const parentMsg = t(lang, 'parent_payment_alert', studentName, amountStr, groupName)
                        await bot.sendMessage(parentUser.telegram_id, parentMsg, { parse_mode: 'HTML' })
                      }
                    } catch (err) {
                      console.error(`Failed to send payment alert to parent ${parentUser?.telegram_id}:`, err.message)
                    }
                  }
                }
              }
            } catch (notifyErr) {
              console.error('Failed to notify parents about auto billing:', notifyErr.message)
            }
          }
        }
      }
    }
  } catch (error) {
    console.error('Auto billing error:', error.message)
  }
}


