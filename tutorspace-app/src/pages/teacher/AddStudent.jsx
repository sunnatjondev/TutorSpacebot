import { useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { GraduationCap, Smartphone, UserRound, UserRoundPlus } from 'lucide-react'
import { useTelegram, useTelegramBackButton } from '../../hooks/useTelegram'
import { useI18n } from '../../i18n/index.jsx'
import { useTeacherGroups } from '../../hooks/api/useTeacher'
import { useCreateStudent, useStudentClaimConflictCheck } from '../../hooks/api/useGroups'
import { subscriptionErrorMessage } from '../../utils/subscriptionErrors'
import { formatZonedDate } from '../../utils/timezone'
import { QueryErrorState } from '../../components/ui/m3/QueryErrorState'
import { formatNumberWithSpaces, parseFormattedNumber } from '../../utils/currency'

export default function AddStudent() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, haptic } = useTelegram()
  const { t, lang } = useI18n()
  const { data: groups, isError: groupsError, error: groupsErr, refetch: refetchGroups, isFetching: fetchingGroups } = useTeacherGroups(user?.id)
  const createStudentMutation = useCreateStudent()
  const conflictCheckMutation = useStudentClaimConflictCheck()

  const initialGroupId = location.state?.groupId || null
  const availableGroups = useMemo(() => groups || [], [groups])

  useTelegramBackButton(() => navigate(-1))

  const [selectedGroupIds, setSelectedGroupIds] = useState(initialGroupId ? [initialGroupId] : [])
  const [billingDay, setBillingDay] = useState(1)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const [claimLink, setClaimLink] = useState(null)
  const [claimExpiresAt, setClaimExpiresAt] = useState(null)
  const [conflictInfo, setConflictInfo] = useState(null)
  const [form, setForm] = useState({ name: '', contact: '', subject: '', rate: '', notes: '' })

  const canSubmit = useMemo(() => form.name.trim() && selectedGroupIds.length > 0, [form.name, selectedGroupIds])

  const toggleGroup = (groupId) => {
    haptic?.selection()
    setSelectedGroupIds((prev) => {
      const isSelecting = !prev.includes(groupId)
      const nextIds = isSelecting ? [...prev, groupId] : prev.filter((value) => value !== groupId)

      if (isSelecting) {
        const groupObj = availableGroups.find((g) => g.id === groupId)
        if (groupObj) {
          setForm((f) => ({
            ...f,
            subject: f.subject || groupObj.subject || '',
            rate: f.rate || (groupObj.price_per_month ? String(groupObj.price_per_month) : ''),
          }))
        }
      }

      return nextIds
    })
  }

  const handleSubmit = async () => {
    if (!canSubmit || saving) return

    setSaving(true)
    setError(null)
    haptic?.medium()

    try {
      const data = await createStudentMutation.mutateAsync({
        teacherTelegramId: user?.id,
        name: form.name,
        contact: form.contact,
        groupIds: selectedGroupIds,
        monthlyRate: form.rate,
        billingDay,
        subject: form.subject,
        notes: form.notes,
      })

      haptic?.success?.()
      if (data?.student?.id) {
        try {
          const conflict = await conflictCheckMutation.mutateAsync({ studentId: data.student.id })
          setConflictInfo(conflict)
        } catch {
          setConflictInfo(null)
        }
      }
      if (data?.claimLink) {
        setClaimLink(data.claimLink)
        setClaimExpiresAt(data.claimExpiresAt || null)
      }

      const targetGroupId = initialGroupId || data?.primaryGroupId
      if (data?.claimLink) {
        return
      }
      if (targetGroupId) {
        navigate(`/teacher/groups/${targetGroupId}`, { replace: true })
        return
      }

      navigate('/teacher/groups', { replace: true })
    } catch (err) {
      let displayError = err.message || t('errors.generic')
      if (err.message === 'plan_limit_reached') {
        displayError = t('admin.planLimit')
      } else if (err?.status === 402 || err?.code) {
        displayError = subscriptionErrorMessage(err, t)
      }
      setError(displayError)
      haptic?.error?.()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col min-h-screen bg-surface-lowest">
      <header className="px-4 pt-3 pb-2 sticky top-0 z-30 bg-surface-lowest/90 backdrop-blur-xl flex items-center justify-center">
        <h1 className="m3-label-large text-lg font-bold text-center text-on-surface">{t('addStudent.title')}</h1>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-8 space-y-5">
        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold text-on-surface-variant block mb-1.5">
              {t('addStudent.fullNameLabel')}
            </label>
            <div className="relative">
              <UserRound size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant" />
              <input
                className="m3-input pl-10"
                placeholder={t('addStudent.fullName')}
                value={form.name}
                onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-on-surface-variant block mb-1.5">
              {t('addStudent.contactLabel')}
            </label>
            <div className="relative">
              <Smartphone size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant" />
              <input
                className="m3-input pl-10"
                placeholder={t('addStudent.contact')}
                value={form.contact}
                onChange={(event) => setForm((prev) => ({ ...prev, contact: event.target.value }))}
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-on-surface-variant block mb-1.5">
              {t('addStudent.subjectLabel')}
            </label>
            <div className="relative">
              <GraduationCap size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-on-surface-variant" />
              <input
                className="m3-input pl-10"
                placeholder={t('addStudent.subject')}
                value={form.subject}
                onChange={(event) => setForm((prev) => ({ ...prev, subject: event.target.value }))}
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-red-400 text-sm">
            {error}
          </div>
        )}

        {claimLink && (
          <div className="rounded-xl border border-primary/40 bg-primary/10 px-4 py-3 space-y-2">
            <p className="text-sm font-semibold text-on-surface">
              {t('addStudent.claimTitle')}
            </p>
            <p className="text-xs text-on-surface-variant">
              {t('addStudent.claimHint')}
            </p>
            <code className="block text-xs break-all text-primary">{claimLink}</code>
            {claimExpiresAt && (
              <p className="text-[11px] text-on-surface-variant">
                {t('groupDetail.claimTtl', { ttl: formatZonedDate(claimExpiresAt, lang, { day: 'numeric', month: 'short', year: 'numeric' }) })}
              </p>
            )}
            {conflictInfo?.conflict && (
              <p className="text-[11px] text-amber-600 dark:text-amber-300">
                {t('groupDetail.conflictTitle')}: {(conflictInfo.reasons || []).map((reason) => {
                  if (reason === 'already_linked') return t('groupDetail.reasonAlreadyLinked')
                  if (reason === 'telegram_taken') return t('groupDetail.reasonTelegramTaken')
                  if (reason === 'deactivated') return t('groupDetail.reasonDeactivated')
                  return reason
                }).join(', ')}
              </p>
            )}
            <button
              type="button"
              className="m3-btn-primary w-full mt-2"
              onClick={() => {
                navigator.clipboard?.writeText(claimLink)
                haptic?.success?.()
              }}
            >
              {t('addStudent.copy')}
            </button>
          </div>
        )}

        <div>
          <p className="font-semibold text-on-surface mb-3">{t('addStudent.assignGroup')}</p>
          {groupsError && !groups ? (
            <QueryErrorState compact error={groupsErr} onRetry={refetchGroups} retrying={fetchingGroups} className="mb-3" />
          ) : null}
          <div className="chip-row flex-wrap gap-2">
            {availableGroups.map((group) => {
              const isSelected = selectedGroupIds.includes(group.id)
              return (
                <button
                  key={group.id}
                  onClick={() => toggleGroup(group.id)}
                  className={`chip whitespace-nowrap transition-colors duration-200 ${
                    isSelected
                      ? 'bg-brand text-on-primary font-bold shadow-glow-sm scale-105'
                      : 'bg-surface-high text-on-surface-variant'
                  }`}
                >
                  {group.name}
                </button>
              )
            })}
          </div>
          {!availableGroups.length && (
            <p className="text-on-surface-variant text-xs mt-2">{t('addStudent.createGroupFirst')}</p>
          )}
        </div>

        <div>
          <p className="font-semibold text-on-surface mb-2">{t('addStudent.monthlyRate')}</p>
          <div className="relative">
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-on-surface-variant text-xs font-semibold">UZS</span>
            <input
              type="text"
              inputMode="numeric"
              className="m3-input pr-14 font-semibold tracking-wide"
              placeholder="200 000"
              value={formatNumberWithSpaces(form.rate)}
              onChange={(event) => {
                const clean = parseFormattedNumber(event.target.value)
                setForm((prev) => ({ ...prev, rate: clean }))
              }}
            />
          </div>
        </div>

        <div>
          <p className="font-semibold text-on-surface mb-0.5">{t('addStudent.billingDay')}</p>
          <p className="text-xs text-on-surface-variant/80 mb-3 leading-tight">
            {t('addStudent.billingHint')}
          </p>
          <div className="bg-surface-container rounded-[24px] grid grid-cols-7 gap-1 p-4 shadow-m3-elevation-1">
            {Array.from({ length: 31 }, (_, index) => index + 1).map((day) => (
              <button
                key={day}
                onClick={() => {
                  setBillingDay(day)
                  haptic?.selection()
                }}
                className={`h-9 w-full rounded-xl text-sm font-semibold transition-colors duration-150 ${
                  billingDay === day
                    ? 'bg-brand text-white'
                    : 'text-on-surface-variant hover:bg-surface-high active:scale-90'
                }`}
              >
                {day}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="font-semibold text-on-surface mb-2">{t('addStudent.notes')}</p>
          <textarea
            className="w-full rounded-[24px] bg-surface-container border border-outline-variant px-4 py-3 text-on-surface text-sm placeholder-on-surface-variant outline-none focus:border-brand resize-none"
            placeholder={t('addStudent.notesPlaceholder')}
            rows={3}
            value={form.notes}
            onChange={(event) => setForm((prev) => ({ ...prev, notes: event.target.value }))}
          />
        </div>
      </div>

      <div className="px-4 pb-6 pt-3 bg-surface-lowest">
        <button
          className="m3-btn-filled w-full py-4 rounded-2xl flex items-center justify-center gap-2 font-bold text-sm shadow-lg shadow-purple-500/20 active:scale-98 transition-[transform,background-color,color,border-color,opacity]"
          onClick={handleSubmit}
          disabled={!canSubmit || saving}
        >
          <UserRoundPlus size={18} />
          <span>{saving ? t('common.loading') : t('addStudent.submit')}</span>
        </button>
      </div>
    </div>
  )
}
