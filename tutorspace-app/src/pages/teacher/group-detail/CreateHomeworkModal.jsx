import { useState } from 'react'
import { CalendarDays, RotateCcw, Send } from 'lucide-react'
import { Modal } from '../../../components/ui/Modal'
import { CustomDatePickerModal } from '../../../components/ui/CustomDatePickerModal'
import { useCreateHomework } from '../../../hooks/api/useGroups'
import { getZonedParts, parseClockPart, zonedWallTimeToUtc } from '../../../utils/timezone'

export function CreateHomeworkModal({ isOpen, onClose, groupId, onCreated, haptic, t }) {
  const [title, setTitle] = useState('')
  const [selectedDate, setSelectedDate] = useState(null)
  const [timeHour, setTimeHour] = useState('23')
  const [timeMinute, setTimeMinute] = useState('59')
  const [showCalendar, setShowCalendar] = useState(false)
  const [description, setDescription] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const createHomeworkMutation = useCreateHomework()

  const formatDisplayDate = (date) => {
    if (!date) return null
    const parts = getZonedParts(date)
    return `${String(parts.day).padStart(2, '0')}.${String(parts.month).padStart(2, '0')}.${parts.year}`
  }

  const handleCreate = async () => {
    if (!title.trim()) return
    setLoading(true)
    setError(null)
    haptic?.medium?.()

    let dueDateISO = null
    if (selectedDate) {
      dueDateISO = zonedWallTimeToUtc(
        selectedDate,
        parseClockPart(timeHour, 23),
        parseClockPart(timeMinute, 59),
      ).toISOString()
    }

    try {
      await createHomeworkMutation.mutateAsync({
        groupId,
        title: title.trim(),
        dueDate: dueDateISO,
        description: description.trim(),
      })

      haptic?.success?.()
      onCreated?.()
      onClose()
      setTitle('')
      setSelectedDate(null)
      setTimeHour('23')
      setTimeMinute('59')
      setDescription('')
    } catch (err) {
      setError(err.message || t('errors.generic'))
      haptic?.error?.()
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} title={t('homework.createTitle')} closeOnBackdropClick={false}>
        <div className="space-y-4">
          <div>
            <label className="text-sm font-semibold text-on-surface-variant mb-2 block">{t('homework.title')}</label>
            <input
              className="m3-input"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={t('homework.titlePlaceholder')}
              autoFocus
            />
          </div>

          <div>
            <label className="text-sm font-semibold text-on-surface-variant mb-2 block">{t('homework.dueDate')}</label>
            <button
              type="button"
              onClick={() => { haptic?.light(); setShowCalendar(true) }}
              className="m3-input w-full text-left flex items-center justify-between"
            >
              <span className={selectedDate ? 'text-on-surface' : 'text-on-surface-variant'}>
                {selectedDate
                  ? `${formatDisplayDate(selectedDate)}, ${timeHour}:${timeMinute}`
                  : t('homework.selectDate')}
              </span>
              <CalendarDays size={16} className="text-on-surface-variant" />
            </button>
            {selectedDate && (
              <div className="flex items-center gap-3 mt-3">
                <span className="text-sm text-on-surface-variant">{t('teacherSchedule.time')}</span>
                <div className="flex items-center gap-2 bg-surface-container border border-outline-variant/60 rounded-xl px-3 py-1.5 shadow-m3-elevation-1">
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={timeHour}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10)
                      setTimeHour(isNaN(val) ? '00' : String(val % 100).padStart(2, '0'))
                    }}
                    className="w-10 text-center bg-transparent text-on-surface text-sm font-bold outline-none"
                  />
                  <span className="text-on-surface-variant font-bold">:</span>
                  <input
                    type="number"
                    min="0"
                    max="59"
                    value={timeMinute}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10)
                      setTimeMinute(isNaN(val) ? '00' : String(val % 100).padStart(2, '0'))
                    }}
                    className="w-10 text-center bg-transparent text-on-surface text-sm font-bold outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => { haptic?.light?.(); setSelectedDate(null) }}
                  className="ml-auto px-3 py-1.5 rounded-xl bg-primary-container hover:opacity-90 border border-primary/30 text-on-primary-container text-xs font-bold flex items-center gap-1.5 transition-[transform,opacity] active:scale-95 shadow-m3-elevation-1"
                  title={t('homework.resetDate')}
                >
                  <RotateCcw size={13} />
                  <span>{t('homework.reset')}</span>
                </button>
              </div>
            )}
          </div>

          <div>
            <label className="text-sm font-semibold text-on-surface-variant mb-2 block">{t('homework.description')}</label>
            <textarea
              className="w-full rounded-[24px] bg-surface-container border border-outline-variant px-4 py-3 text-on-surface text-sm placeholder-on-surface-variant outline-none focus:border-primary resize-none"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder={t('homework.descriptionPlaceholder')}
              rows={3}
            />
          </div>

          {error && (
            <div className="rounded-xl border border-error/30 bg-error-container px-4 py-3 text-on-error-container text-sm">
              {error}
            </div>
          )}
          <button
            className="m3-btn-filled w-full py-3.5 flex items-center justify-center gap-2 mt-2"
            onClick={handleCreate}
            disabled={!title.trim() || loading}
          >
            <Send size={16} />
            <span>{loading ? t('common.sending') : t('homework.send')}</span>
          </button>
        </div>
      </Modal>

      <CustomDatePickerModal
        isOpen={showCalendar}
        onClose={() => setShowCalendar(false)}
        selectedDate={selectedDate || new Date()}
        onSelectDate={(date) => { setSelectedDate(date); setShowCalendar(false) }}
        haptic={haptic}
      />
    </>
  )
}
