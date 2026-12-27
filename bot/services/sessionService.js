import { supabase, requireServiceSupabase, requireUserRow, requireGroupOwner, requireSessionOwner } from '../db.js'
import { config } from '../config.js'
import { assertSubscriptionActive } from './subscriptionService.js'

const PAGE_SIZE = 500

export async function handleSessionCreate(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  const group = await requireGroupOwner(user.id, body.groupId, user.role, user.center_id)
  if (group.center_id) {
    await assertSubscriptionActive(group.center_id)
  }

  const durationMin = Number(body.durationMin || config.DEFAULT_SESSION_DURATION_MIN)
  if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 720) {
    const err = new Error('durationMin must be an integer between 1 and 720')
    err.status = 400
    throw err
  }

  const { data, error } = await supabase
    .from('sessions')
    .insert({
      group_id: body.groupId,
      scheduled_at: body.scheduledAt,
      duration_min: durationMin,
      status: 'upcoming',
    })
    .select('id, group_id, scheduled_at, duration_min, status')
    .single()

  if (error) throw error
  return { ok: true, session: data }
}

export async function handleSessionUpdate(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireSessionOwner(user.id, body.sessionId, user.role, user.center_id)

  const updatePayload = {}
  if (body.status !== undefined) updatePayload.status = body.status
  if (body.notes !== undefined) updatePayload.notes = body.notes

  if (Object.keys(updatePayload).length === 0) {
    const { data, error } = await supabase
      .from('sessions')
      .select('id, status, notes')
      .eq('id', body.sessionId)
      .single()
    if (error) throw error
    return { ok: true, session: data }
  }

  const { data, error } = await supabase
    .from('sessions')
    .update(updatePayload)
    .eq('id', body.sessionId)
    .select('id, status, notes')
    .single()

  if (error) throw error
  return { ok: true, session: data }
}

export async function handleSessionDelete(telegramUser, body) {
  requireServiceSupabase()
  const user = await requireUserRow(telegramUser)
  await requireSessionOwner(user.id, body.sessionId, user.role, user.center_id)

  const { error } = await supabase.from('sessions').delete().eq('id', body.sessionId)
  if (error) throw error
  return { ok: true }
}

export async function autoCompleteExpiredSessions(supabaseClient = supabase) {
  try {
    if (!supabaseClient) return
    const now = new Date()
    const pastLimit = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()

    const doneIds = []
    const ongoingIds = []
    let from = 0

    while (true) {
      let query = supabaseClient
        .from('sessions')
        .select('id, scheduled_at, duration_min, status')
        .in('status', ['upcoming', 'ongoing'])
        .lte('scheduled_at', now.toISOString())
        .gte('scheduled_at', pastLimit)

      if (typeof query.range === 'function') {
        query = query.range(from, from + PAGE_SIZE - 1)
      }

      const { data: activeSessions, error } = await query
      if (error || !activeSessions || activeSessions.length === 0) break

      for (const session of activeSessions) {
        const scheduledAt = new Date(session.scheduled_at)
        const duration = session.duration_min || config.DEFAULT_SESSION_DURATION_MIN || 90
        const endsAt = new Date(scheduledAt.getTime() + duration * 60000)

        if (now >= endsAt) {
          doneIds.push(session.id)
        } else if (now >= scheduledAt && session.status === 'upcoming') {
          ongoingIds.push(session.id)
        }
      }

      if (activeSessions.length < PAGE_SIZE || typeof query.range !== 'function') break
      from += PAGE_SIZE
    }

    if (doneIds.length > 0) {
      const { error } = await supabaseClient
        .from('sessions')
        .update({ status: 'pending_review' })
        .in('id', doneIds)
        .in('status', ['upcoming', 'ongoing'])
      if (error) console.error('autoCompleteExpiredSessions pending_review update error:', error.message)
    }

    if (ongoingIds.length > 0) {
      const { error } = await supabaseClient
        .from('sessions')
        .update({ status: 'ongoing' })
        .in('id', ongoingIds)
        .eq('status', 'upcoming')
      if (error) console.error('autoCompleteExpiredSessions ongoing update error:', error.message)
    }
  } catch (err) {
    console.error('autoCompleteExpiredSessions error:', err.message)
  }
}
