import { t } from '../i18n.js'
import { escapeHtml } from '../helpers.js'

export async function runAutoBilling(bot, supabase, claimNotification) {
  try {
    const today = new Date()
    const dayOfMonth = today.getDate()
    const currentMonth = today.getMonth() + 1
    const currentYear = today.getFullYear()

    // Find active groups where billing_day = today (null billing_day means 1st of month by default, but let's assume they set it)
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
      // On the 1st, bill groups with billing_day=1 OR billing_day=null
      groupsQuery = groupsQuery.or(`billing_day.eq.${dayOfMonth},billing_day.is.null`)
    } else {
      groupsQuery = groupsQuery.eq('billing_day', dayOfMonth)
    }

    const { data: groups, error } = await groupsQuery

    if (error) throw error

    for (const group of groups || []) {
      const amount = group.price_per_month || 0
      if (amount <= 0) continue

      for (const member of group.group_members || []) {
        const student = member.student
        if (!student) continue

        // Check if payment already exists for this month/year
        const { data: existingPayment } = await supabase
          .from('payments')
          .select('id')
          .eq('student_id', student.id)
          .eq('group_id', group.id)
          .eq('period_month', currentMonth)
          .eq('period_year', currentYear)
          .maybeSingle()

        if (!existingPayment) {
          // Prevent double insertion using claim (using eventType 'auto_bill_create')
          const { error: insertError } = await supabase.from('payments').insert({
            student_id: student.id,
            group_id: group.id,
            teacher_id: group.teacher_id,
            amount,
            period_month: currentMonth,
            period_year: currentYear,
            status: 'unpaid'
          })

          if (insertError) {
            // 23505 = unique violation (already exists), skip silently
            if (insertError.code !== '23505') console.error('Auto billing insert error:', insertError.message)
            continue
          }

          const claimed = await claimNotification('auto_bill_create', `${group.id}_${currentMonth}_${currentYear}`, student.id)
          if (!claimed) continue // notification already sent by another worker

          // Notify student
          if (student.telegram_id) {
            const lang = student.language || 'uz'
            const msg = t(lang, 'auto_billed', amount.toLocaleString('ru-RU'), escapeHtml(group.name))
            bot.sendMessage(student.telegram_id, msg, { parse_mode: 'HTML' }).catch(() => {})
          }

          // Notify parents (strictly scoped to group's center)
          if (group.center_id) {
            try {
              const { data: parents } = await supabase
                .from('parent_relations')
                .select('parent:users!parent_id(telegram_id, language)')
                .eq('student_id', student.id)
                .eq('center_id', group.center_id)

              if (parents && parents.length > 0) {
                const studentName = `${student.first_name || ''} ${student.last_name || ''}`.trim() || 'Talaba'
                const groupName = escapeHtml(group.name)
                const amountStr = amount.toLocaleString('ru-RU')

                for (const p of parents) {
                  const parentUser = p.parent
                  if (parentUser?.telegram_id) {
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

