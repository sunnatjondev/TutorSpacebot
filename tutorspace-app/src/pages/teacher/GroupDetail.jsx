import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { Copy, Link2, MoreVertical, Pencil, Plus, Users } from 'lucide-react'
import { downloadCSV } from '../../utils/csv.js'
import { formatZonedDate } from '../../utils/timezone'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { useTelegram, useTelegramBackButton } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { createParentInvite, fetchGroupMonthlyStats } from '../../lib/backend'
import {
  useGroupDetail,
  useGroupHomework,
  useRemoveStudentFromGroup,
  useStudentClaimConflictCheck,
  useUnlinkStudent,
  useUpdateGroup,
} from '../../hooks/api/useGroups'
import { useDeleteGroup } from '../../hooks/api/useTeacher'
import { GroupActionsModal } from './group-detail/GroupActionsModal.jsx'
import { EditGroupModal } from './group-detail/EditGroupModal.jsx'
import { AttendanceSection } from './group-detail/AttendanceSection.jsx'
import { StudentsPaymentsSection } from './group-detail/StudentsPaymentsSection.jsx'
import { HomeworkSection } from './group-detail/HomeworkSection.jsx'

export default function GroupDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const isAdmin = location.pathname.startsWith('/admin')
  const { user, haptic, showConfirm, showAlert } = useTelegram()
  const { t, lang } = useI18n()

  const {
    data,
    isLoading: loading,
    isError: detailError,
    error: detailErr,
    refetch: refetchDetail,
    isFetching: fetchingDetail,
  } = useGroupDetail(id)
  const {
    data: homeworkRows,
    isError: hwError,
    error: hwErr,
    refetch: refetchHw,
    isFetching: fetchingHw,
  } = useGroupHomework(id)

  const updateGroupMutation = useUpdateGroup()
  const removeStudentMutation = useRemoveStudentFromGroup()
  const unlinkStudentMutation = useUnlinkStudent()
  const conflictCheckMutation = useStudentClaimConflictCheck()
  const deleteGroupMutation = useDeleteGroup()

  const botUsername = import.meta.env.VITE_BOT_USERNAME || 'tutorspace_app_bot'
  const group = data?.group
  const students = useMemo(() => data?.students || [], [data?.students])
  const homework = homeworkRows || []
  const paymentStatusKey = students.map((s) => `${s.id}:${s.status}:${s.paid_amount || 0}:${s.payment_id || ''}`).join(',')

  const [monthlyStats, setMonthlyStats] = useState({
    unpaidCount: 0,
    absentCount: 0,
    averageAttendance: 0,
    totalClasses: 0,
  })
  const [attendanceTick, setAttendanceTick] = useState(0)
  const [showActions, setShowActions] = useState(false)
  const [showEdit, setShowEdit] = useState(false)
  const [manageStudents, setManageStudents] = useState(false)
  const [saving, setSaving] = useState(false)

  useTelegramBackButton(() => navigate(-1))

  useEffect(() => {
    let cancelled = false
    async function loadMonthlyStats() {
      if (!id) return
      const unpaidCount = students.filter((s) => s.status !== 'paid').length
      try {
        const statsData = await fetchGroupMonthlyStats(id)
        if (!cancelled) {
          setMonthlyStats({
            unpaidCount,
            absentCount: statsData?.monthAbsentCount || 0,
            averageAttendance: statsData?.averageAttendance || 0,
            totalClasses: statsData?.totalClasses || 0,
          })
        }
      } catch (err) {
        console.error('[Stats] load error:', err)
      }
    }
    loadMonthlyStats()
    return () => { cancelled = true }
  }, [id, paymentStatusKey, attendanceTick, students])

  const handleCopyParentInvite = useCallback(async (studentId) => {
    try {
      const { token } = await createParentInvite(studentId)
      const inviteUrl = `https://t.me/${botUsername}?start=parent_${token}`
      await navigator.clipboard.writeText(inviteUrl)
      haptic?.success?.()
      await showAlert(t('groupDetail.parentInviteCopied'))
    } catch (error) {
      haptic?.error?.()
      await showAlert(
        error?.message || t('groupDetail.parentInviteError')
      )
    }
  }, [botUsername, haptic, showAlert, t])

  const handleSaveGroup = useCallback(async (updates) => {
    setSaving(true)
    try {
      await updateGroupMutation.mutateAsync({ groupId: id, updates })
      haptic?.success?.()
      setShowEdit(false)
    } catch {
      haptic?.error?.()
    } finally {
      setSaving(false)
    }
  }, [haptic, id, updateGroupMutation])

  const handleRemoveStudent = useCallback(async (studentId) => {
    haptic?.heavy?.()
    const confirmed = await showConfirm(t('groupDetail.removeStudentConfirm'))
    if (!confirmed) return
    try {
      await removeStudentMutation.mutateAsync({ groupId: id, studentId })
      haptic?.success?.()
    } catch {
      haptic?.error?.()
    }
  }, [haptic, id, removeStudentMutation, showConfirm, t])

  const handleUnlinkStudent = useCallback(async (student) => {
    haptic?.heavy?.()
    const confirmed = await showConfirm(t('groupDetail.unlinkConfirm'))
    if (!confirmed) return
    try {
      const conflict = await conflictCheckMutation.mutateAsync({ studentId: student.id })
      if (conflict?.reasons?.includes('deactivated')) {
        await showAlert(t('groupDetail.reasonDeactivated'))
        return
      }
      const result = await unlinkStudentMutation.mutateAsync({ studentId: student.id })
      haptic?.success?.()
      const ttl = result?.claimExpiresAt
        ? formatZonedDate(result.claimExpiresAt, lang, { day: 'numeric', month: 'short', year: 'numeric' })
        : ''
      const link = result?.claimLink || ''
      await showAlert(`${t('groupDetail.unlinkSuccess', { ttl })}${link ? `\n\n${t('groupDetail.claimLink')}: ${link}` : ''}`)
      if (link) {
        try { await navigator.clipboard.writeText(link) } catch { /* ignore */ }
      }
      refetchDetail()
    } catch (error) {
      haptic?.error?.()
      if (error?.code === 'STUDENT_LINKED_OTHER_CENTER' || error?.status === 409) {
        await showAlert(t('groupDetail.unlinkOtherCenter'))
        return
      }
      await showAlert(error?.message || t('errors.generic'))
    }
  }, [conflictCheckMutation, haptic, lang, refetchDetail, showAlert, showConfirm, t, unlinkStudentMutation])

  const handleDeleteGroup = useCallback(async () => {
    haptic?.heavy?.()
    const confirmed = await showConfirm(t('groupDetail.deleteGroupConfirm'))
    if (!confirmed) return
    try {
      await deleteGroupMutation.mutateAsync(id)
      haptic?.success?.()
      navigate(isAdmin ? '/admin/groups' : '/teacher/groups', { replace: true })
    } catch {
      haptic?.error?.()
    }
  }, [deleteGroupMutation, haptic, id, isAdmin, navigate, showConfirm, t])

  const handleExportCSV = useCallback(async () => {
    if (!students.length) {
      haptic?.warning?.()
      await showAlert(t('groupDetail.exportEmpty'))
      return
    }

    const rows = students.map((s) => ({
      [t('groupDetail.csvName')]: s.name,
      [t('groupDetail.csvUsername')]: s.username ? `@${s.username}` : '—',
      [t('groupDetail.csvPhone')]: s.phone_number || '—',
      [t('groupDetail.csvStatus')]: s.status === 'paid'
        ? t('groupDetail.csvPaid')
        : t('groupDetail.csvUnpaid'),
      [t('groupDetail.csvAmount')]: s.amount || 0,
    }))

    downloadCSV(`Group_${group?.name || 'Students'}`, rows)
    haptic?.success()
    await showAlert(t('groupDetail.exportDone'))
  }, [group?.name, haptic, showAlert, students, t])

  const handleAttendanceChanged = useCallback(() => {
    setAttendanceTick((tick) => tick + 1)
  }, [])

  if (detailError && !group) {
    return (
      <div className="flex flex-col min-h-screen bg-surface-lowest px-4 pt-12 pb-24">
        <QueryErrorState error={detailErr} onRetry={refetchDetail} retrying={fetchingDetail} />
      </div>
    )
  }

  return (
    <div className="flex flex-col min-h-screen bg-surface-lowest pb-24">
      <div className="flex-1 px-4 pt-10 pb-6 space-y-4">
        {loading && !group && (
          <div className="m3-card text-center py-8 text-on-surface-variant">{t('common.loading')}</div>
        )}

        <div className="m3-card-primary p-4.5 relative overflow-hidden">
          <div className="flex items-center justify-between gap-3 mb-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-primary text-on-primary flex items-center justify-center font-black text-lg shadow-m3-elevation-1 shrink-0">
                {group?.name?.[0]?.toUpperCase() || 'G'}
              </div>
              <h1 className="text-xl font-extrabold text-on-primary-container truncate tracking-tight">
                {group?.name || 'Guruh'}
              </h1>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() => {
                  haptic?.light()
                  setShowEdit(true)
                }}
                className="text-xs font-bold text-on-primary-container bg-surface-container/70 hover:bg-surface-container px-3 py-1.5 rounded-full transition-colors flex items-center gap-1 border border-outline-variant/40"
              >
                <Pencil size={12} />
                {t('common.edit')}
              </button>
              <button
                onClick={() => {
                  haptic?.light()
                  setShowActions(true)
                }}
                className="w-8 h-8 rounded-full bg-surface-container/70 hover:bg-surface-container text-on-primary-container flex items-center justify-center transition-colors border border-outline-variant/40"
                title={t('groupDetail.options')}
              >
                <MoreVertical size={16} />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-on-primary-container/15">
            {group?.subject && (
              <span className="px-3 py-1 rounded-full bg-surface-container/70 text-primary font-bold text-xs border border-outline-variant/40">
                {group.subject}
              </span>
            )}
            <span className="px-3 py-1 rounded-full bg-surface-container/50 text-on-primary-container text-xs font-bold border border-outline-variant/30 inline-flex items-center gap-1.5">
              <Users size={13} className="text-primary" />
              <span>{t('groupDetail.studentsCount', { count: group?.group_members?.[0]?.count ?? students.length })}</span>
            </span>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="m3-card flex flex-col items-center justify-center p-3 text-center">
            <span className="text-xs font-bold text-on-surface-variant">{t('groupDetail.debtors')}</span>
            <span className="text-lg font-extrabold text-error mt-1.5">{t('groupDetail.studentsCount', { count: monthlyStats.unpaidCount })}</span>
            <span className="text-[10px] text-on-surface-variant/70 mt-0.5">{t('common.unpaid').toLowerCase()}</span>
          </div>
          <div className="m3-card flex flex-col items-center justify-center p-3 text-center">
            <span className="text-xs font-bold text-on-surface-variant">{t('groupDetail.absent')}</span>
            <span className="text-lg font-extrabold text-warning mt-1.5">{t('groupDetail.studentsCount', { count: monthlyStats.absentCount })}</span>
            <span className="text-[10px] text-on-surface-variant/70 mt-0.5">{t('groupDetail.absentSubtext')}</span>
          </div>
          <div className="m3-card flex flex-col items-center justify-center p-3 text-center">
            <span className="text-xs font-bold text-on-surface-variant">{t('groupDetail.attendanceStats')}</span>
            <span className="text-lg font-extrabold text-success mt-1.5">{monthlyStats.averageAttendance}%</span>
            <span className="text-[10px] text-on-surface-variant/70 mt-0.5">{t('groupDetail.lessonsCount', { count: monthlyStats.totalClasses })}</span>
          </div>
        </div>

        <div className="m3-card p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 overflow-hidden min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
              <Link2 size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-on-surface truncate">{t('groupDetail.inviteLink')}</p>
              <p className="text-[11px] text-on-surface-variant font-mono truncate select-all mt-0.5">
                {group?.invite_token
                  ? `t.me/${botUsername}?start=invite_${group.invite_token}`
                  : t('groupDetail.inviteLoading')}
              </p>
            </div>
          </div>
          <button
            disabled={!group?.invite_token}
            onClick={async () => {
              if (!group?.invite_token) return
              await navigator.clipboard.writeText(`https://t.me/${botUsername}?start=invite_${group.invite_token}`)
              haptic?.success()
              await showAlert(t('groupDetail.inviteLinkCopied'))
            }}
            className="px-3.5 py-2 bg-primary hover:opacity-95 text-on-primary text-xs font-bold rounded-xl shrink-0 transition-[transform,opacity] active:scale-95 flex items-center gap-1.5 shadow-m3-elevation-1 disabled:opacity-50"
          >
            <Copy size={13} />
            <span>{t('groupDetail.share')}</span>
          </button>
        </div>

        <AttendanceSection
          groupId={id}
          students={students}
          manageStudents={manageStudents}
          userId={user?.id}
          onCopyParentInvite={handleCopyParentInvite}
          onRemoveStudent={handleRemoveStudent}
          onUnlinkStudent={handleUnlinkStudent}
          onAttendanceChanged={handleAttendanceChanged}
          haptic={haptic}
          showAlert={showAlert}
          t={t}
          lang={lang}
        />

        <StudentsPaymentsSection
          groupId={id}
          groupName={group?.name}
          students={students}
          onCopyParentInvite={handleCopyParentInvite}
          haptic={haptic}
          showAlert={showAlert}
          t={t}
          lang={lang}
        />

        <HomeworkSection
          groupId={id}
          homework={homework}
          isError={hwError}
          error={hwErr}
          onRetry={refetchHw}
          retrying={fetchingHw}
          haptic={haptic}
          showConfirm={showConfirm}
          t={t}
          lang={lang}
        />

        <button
          onClick={() => {
            haptic?.medium()
            navigate('/teacher/add-student', { state: { groupId: id } })
          }}
          className="m3-btn-tonal w-full"
        >
          <Plus size={18} /> {t('groupDetail.addStudent')}
        </button>
      </div>

      <GroupActionsModal
        isOpen={showActions}
        onClose={() => setShowActions(false)}
        manageStudents={manageStudents}
        t={t}
        onEdit={() => {
          setShowActions(false)
          setShowEdit(true)
        }}
        onManageStudents={() => {
          setShowActions(false)
          setManageStudents((prev) => !prev)
        }}
        onDeleteGroup={() => {
          setShowActions(false)
          handleDeleteGroup()
        }}
        onExportCSV={handleExportCSV}
      />

      <EditGroupModal
        isOpen={showEdit}
        onClose={() => setShowEdit(false)}
        group={group}
        onSave={handleSaveGroup}
        saving={saving}
        t={t}
      />
    </div>
  )
}
