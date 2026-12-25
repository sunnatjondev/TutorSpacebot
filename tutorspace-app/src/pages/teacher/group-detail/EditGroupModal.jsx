import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, CheckCircle, CreditCard, Info, Palette } from 'lucide-react'
import { Modal } from '../../../components/ui/Modal'
import { useI18n } from '../../../i18n/index.jsx'

const GROUP_COLORS = [
  { value: 'purple', bg: 'bg-purple-500', ring: 'ring-purple-500' },
  { value: 'blue', bg: 'bg-blue-500', ring: 'ring-blue-500' },
  { value: 'green', bg: 'bg-green-500', ring: 'ring-green-500' },
  { value: 'orange', bg: 'bg-orange-500', ring: 'ring-orange-500' },
  { value: 'rose', bg: 'bg-rose-500', ring: 'ring-rose-500' },
  { value: 'teal', bg: 'bg-teal-500', ring: 'ring-teal-500' },
]

export function EditGroupModal({ isOpen, onClose, group, onSave, saving, t }) {
  const { lang } = useI18n()
  const [name, setName] = useState(group?.name || '')
  const [subject, setSubject] = useState(group?.subject || '')
  const [telegramGroupLink, setTelegramGroupLink] = useState(group?.telegram_group_link || '')
  const [color, setColor] = useState(group?.color || 'purple')
  const [billingDay, setBillingDay] = useState(group?.billing_day || 1)
  const [pricePerMonth, setPricePerMonth] = useState(group?.price_per_month || 0)
  const [scheduleTemplate, setScheduleTemplate] = useState(group?.schedule_template || [])

  const weekDays = useMemo(() => [
    { id: 1, short: lang === 'ru' ? 'Пн' : 'Du', full: lang === 'ru' ? 'Понедельник' : 'Dushanba' },
    { id: 2, short: lang === 'ru' ? 'Вт' : 'Se', full: lang === 'ru' ? 'Вторник' : 'Seshanba' },
    { id: 3, short: lang === 'ru' ? 'Ср' : 'Ch', full: lang === 'ru' ? 'Среда' : 'Chorshanba' },
    { id: 4, short: lang === 'ru' ? 'Чт' : 'Pa', full: lang === 'ru' ? 'Четверг' : 'Payshanba' },
    { id: 5, short: lang === 'ru' ? 'Пт' : 'Ju', full: lang === 'ru' ? 'Пятница' : 'Juma' },
    { id: 6, short: lang === 'ru' ? 'Сб' : 'Sh', full: lang === 'ru' ? 'Суббота' : 'Shanba' },
    { id: 0, short: lang === 'ru' ? 'Вс' : 'Ya', full: lang === 'ru' ? 'Воскресенье' : 'Yakshanba' },
  ], [lang])

  useEffect(() => {
    if (!isOpen) return undefined
    const frameId = window.requestAnimationFrame(() => {
      setName(group?.name || '')
      setSubject(group?.subject || '')
      setTelegramGroupLink(group?.telegram_group_link || '')
      setColor(group?.color || 'purple')
      setBillingDay(group?.billing_day || 1)
      setPricePerMonth(group?.price_per_month || 0)
      setScheduleTemplate(group?.schedule_template || [])
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [group?.name, group?.subject, group?.telegram_group_link, group?.color, group?.billing_day, group?.price_per_month, group?.schedule_template, isOpen])

  const toggleDay = (dayId) => {
    const exists = scheduleTemplate.some((st) => st.dayOfWeek === dayId)
    if (exists) {
      setScheduleTemplate(scheduleTemplate.filter((st) => st.dayOfWeek !== dayId))
    } else {
      setScheduleTemplate([...scheduleTemplate, { dayOfWeek: dayId, time: '15:00' }])
    }
  }

  const updateDayTime = (dayId, field, value) => {
    setScheduleTemplate(scheduleTemplate.map((st) => (
      st.dayOfWeek === dayId ? { ...st, [field]: value } : st
    )))
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('groupDetail.editGroup')} closeOnBackdropClick={false}>
      <div className="space-y-5">
        <div className="space-y-3">
          <div>
            <label className="text-xs font-semibold text-on-surface-variant mb-1.5 block">{t('groupDetail.groupName')}</label>
            <input
              className="m3-input border !border-primary/30 focus:!border-primary !rounded-xl"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t('groupDetail.groupNamePlaceholder')}
            />
          </div>
          <div>
            <label className="text-xs font-semibold text-on-surface-variant mb-1.5 block">{t('groupDetail.subject')}</label>
            <input
              className="m3-input border !border-primary/30 focus:!border-primary !rounded-xl"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              placeholder={t('groupDetail.subjectPlaceholder')}
            />
          </div>
        </div>

        <div className="bg-surface-container/60 rounded-xl p-4 space-y-3 border border-primary/30 shadow-m3-elevation-1">
          <p className="text-xs font-bold text-on-surface flex items-center gap-1.5">
            <CreditCard size={15} className="text-primary" />
            <span>{t('groupDetail.paymentSettings')}</span>
          </p>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="text-xs text-on-surface-variant mb-1 block font-medium">{t('groupDetail.monthlyRate')}</label>
              <input
                className="m3-input !py-3 border !border-primary/30 focus:!border-primary !rounded-xl"
                type="number"
                value={pricePerMonth}
                onChange={(event) => setPricePerMonth(parseInt(event.target.value, 10) || 0)}
              />
            </div>
            <div className="w-32">
              <label className="text-xs text-on-surface-variant mb-1 block font-medium">{t('groupDetail.billingDay')}</label>
              <input
                className="m3-input !py-3 text-center border !border-primary/30 focus:!border-primary !rounded-xl"
                type="number"
                min="1"
                max="31"
                value={billingDay}
                onChange={(event) => setBillingDay(parseInt(event.target.value, 10) || 1)}
              />
            </div>
          </div>
          <p className="text-[11px] text-on-surface-variant/80 mt-1.5 leading-tight flex items-center gap-1.5">
            <Info size={13} className="text-primary shrink-0" />
            <span>{t('groupDetail.billingDayHint')}</span>
          </p>
        </div>

        <div>
          <label className="text-xs font-semibold text-on-surface-variant mb-1.5 block">{t('groupDetail.telegramGroupOptional')}</label>
          <input
            className="m3-input border !border-primary/30 focus:!border-primary !rounded-xl"
            value={telegramGroupLink}
            onChange={(event) => setTelegramGroupLink(event.target.value)}
            placeholder="https://t.me/+"
          />
        </div>

        <div>
          <label className="text-xs font-bold text-on-surface-variant mb-2.5 flex items-center gap-1.5">
            <Palette size={15} className="text-primary" />
            <span>{t('groupDetail.groupColor')}</span>
          </label>
          <div className="flex items-center gap-3">
            {GROUP_COLORS.map((c) => (
              <button
                key={c.value}
                type="button"
                onClick={() => setColor(c.value)}
                className={`w-10 h-10 rounded-full ${c.bg} transition-[transform,opacity] duration-200 ${color === c.value ? `ring-[3px] ring-offset-2 ${c.ring} ring-offset-[var(--surface-container)] scale-105` : 'opacity-60 hover:opacity-90 scale-90'}`}
              />
            ))}
          </div>
        </div>

        <div>
          <label className="text-xs font-bold text-on-surface-variant mb-3 flex items-center gap-1.5">
            <CalendarDays size={15} className="text-primary" />
            <span>{t('groupDetail.weeklySchedule')}</span>
          </label>

          <div className="flex flex-wrap gap-2 mb-3">
            {weekDays.map((wd) => {
              const isActive = scheduleTemplate.some((st) => st.dayOfWeek === wd.id)
              return (
                <button
                  key={wd.id}
                  type="button"
                  onClick={() => toggleDay(wd.id)}
                  className={`h-10 px-4 rounded-xl text-sm font-bold transition-colors duration-200 border ${
                    isActive
                      ? 'bg-primary text-on-primary border-primary shadow-m3-elevation-1'
                      : 'bg-surface-high text-on-surface-variant border-primary/30 hover:border-primary'
                  }`}
                >
                  {wd.short}
                </button>
              )
            })}
          </div>

          {scheduleTemplate.length > 0 && (
            <div className="space-y-2 mt-2">
              {weekDays
                .filter((wd) => scheduleTemplate.some((st) => st.dayOfWeek === wd.id))
                .map((wd) => {
                  const entry = scheduleTemplate.find((st) => st.dayOfWeek === wd.id)
                  const [h, m] = (entry?.time || '15:00').split(':')
                  return (
                    <div key={wd.id} className="flex items-center gap-3 bg-surface-high/60 rounded-xl px-3.5 py-2.5 border border-primary/30">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <CheckCircle size={16} className="text-primary shrink-0" />
                        <span className="text-sm font-semibold text-on-surface">{wd.full}</span>
                      </div>
                      <div className="flex items-center gap-1 bg-surface-container rounded-lg px-2.5 py-1.5 border border-primary/30 shrink-0">
                        <input
                          type="number"
                          min="0"
                          max="23"
                          value={h}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10)
                            const hh = isNaN(val) ? '00' : String(Math.min(23, Math.max(0, val))).padStart(2, '0')
                            updateDayTime(wd.id, 'time', `${hh}:${m}`)
                          }}
                          className="w-8 text-center bg-transparent text-on-surface text-sm font-bold outline-none"
                        />
                        <span className="text-on-surface-variant font-bold text-sm">:</span>
                        <input
                          type="number"
                          min="0"
                          max="59"
                          value={m}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10)
                            const mm = isNaN(val) ? '00' : String(Math.min(59, Math.max(0, val))).padStart(2, '0')
                            updateDayTime(wd.id, 'time', `${h}:${mm}`)
                          }}
                          className="w-8 text-center bg-transparent text-on-surface text-sm font-bold outline-none"
                        />
                      </div>
                    </div>
                  )
                })}
            </div>
          )}
        </div>

        <button
          className="m3-btn-filled w-full mt-2"
          disabled={!name.trim() || !subject.trim() || saving}
          onClick={() => onSave({
            name,
            subject,
            telegram_group_link: telegramGroupLink || null,
            color,
            billing_day: billingDay,
            price_per_month: pricePerMonth,
            schedule_template: scheduleTemplate,
          })}
        >
          {saving ? t('groupDetail.saving') : t('groupDetail.saveChanges')}
        </button>
      </div>
    </Modal>
  )
}
