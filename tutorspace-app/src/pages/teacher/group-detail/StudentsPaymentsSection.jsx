import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil, UserPlus, Users } from 'lucide-react'
import { Avatar } from '../../../components/ui/Avatar'
import { Modal } from '../../../components/ui/Modal'
import { formatUZS, formatNumberWithSpaces, parseFormattedNumber } from '../../../utils/currency'
import { useUpdateStudentRate } from '../../../hooks/api/useGroups'
import { useMarkPaymentPaid } from '../../../hooks/api/useTeacher'
import { displayStudentName } from './dateUtils.js'

export function StudentsPaymentsSection({
  groupId,
  groupName,
  students,
  onCopyParentInvite,
  haptic,
  showAlert,
  t,
  lang,
}) {
  const queryClient = useQueryClient()
  const updateStudentRateMutation = useUpdateStudentRate()
  const markPaymentPaidMutation = useMarkPaymentPaid()

  const [editingStudent, setEditingStudent] = useState(null)
  const [updatingRate, setUpdatingRate] = useState(false)
  const [newRateValue, setNewRateValue] = useState('')

  const [markingPaymentStudent, setMarkingPaymentStudent] = useState(null)
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [markingPayment, setMarkingPayment] = useState(false)

  const handleEditRateClick = (student) => {
    setEditingStudent(student)
    setNewRateValue(String(student.amount || ''))
    haptic?.light()
  }

  const handleSaveRate = async () => {
    if (!editingStudent) return
    setUpdatingRate(true)
    haptic?.medium()
    try {
      await updateStudentRateMutation.mutateAsync({
        groupId,
        studentId: editingStudent.id,
        amount: Number(newRateValue),
      })
      haptic?.success()
      setEditingStudent(null)
    } catch {
      haptic?.error()
      await showAlert("O'quv haqini yangilab bo'lmadi")
    } finally {
      setUpdatingRate(false)
    }
  }

  const handleConfirmMarkPaid = async () => {
    if (!markingPaymentStudent?.payment_id) return
    setMarkingPayment(true)
    haptic?.medium()
    try {
      await markPaymentPaidMutation.mutateAsync({
        paymentId: markingPaymentStudent.payment_id,
        method: paymentMethod,
      })
      haptic?.success()
      queryClient.invalidateQueries({ queryKey: ['group-detail', groupId] })
      setMarkingPaymentStudent(null)
    } catch {
      await showAlert("To'lovni tasdiqlashda xatolik")
    } finally {
      setMarkingPayment(false)
    }
  }

  const noNameFallback = t('common.noName')

  return (
    <>
      <div className="m3-card">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-base font-bold text-on-surface">
            {t('groupDetail.paymentStatus')}
          </h3>
          <span className="text-[10px] bg-surface-high text-on-surface-variant px-2 py-0.5 rounded-full">{t('common.edit')}</span>
        </div>
        <p className="text-[10px] text-on-surface-variant mb-2">
          {t('groupDetail.editRateHint')}
        </p>
        <div className="space-y-0">
          {students.map((student, index) => (
            <div key={student.id}>
              <div className="flex items-center gap-2.5 py-3">
                <Avatar name={displayStudentName(student.name, noNameFallback)} size="sm" />
                <div
                  className="flex-1 min-w-0 cursor-pointer hover:opacity-80 group pr-1"
                  onClick={() => handleEditRateClick(student)}
                >
                  <p className="text-on-surface text-sm font-semibold truncate leading-tight">
                    {displayStudentName(student.name, noNameFallback)}
                  </p>
                  <p className="text-on-surface-variant text-xs flex items-center gap-1 mt-0.5 truncate">
                    <span className="whitespace-nowrap font-medium">{formatUZS(student.amount, false, lang)}</span>
                    <Pencil size={10} className="text-on-surface-variant/50 group-hover:text-primary transition-colors shrink-0" />
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onCopyParentInvite(student.id)}
                    className="w-8 h-8 rounded-full bg-primary-container/70 hover:bg-primary-container flex items-center justify-center text-on-primary-container active:scale-90 transition-transform"
                    title={lang === 'ru' ? 'Ссылка для родителей' : 'Ota-ona taklif havolasi'}
                  >
                    <UserPlus size={14} />
                  </button>

                  {student.status === 'paid' ? (
                    <span className="badge-paid select-none">✓ {t('common.paid')}</span>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        if (student.payment_id) {
                          setMarkingPaymentStudent(student)
                          setPaymentMethod('cash')
                          haptic?.light()
                        } else {
                          showAlert(lang === 'ru' ? 'Сначала создайте платеж в Финансах' : "Avval moliya bo'limida to'lov yarating")
                        }
                      }}
                      className={`active:scale-95 transition-transform ${
                        student.status === 'unpaid' ? 'badge-unpaid cursor-pointer' : 'badge-partial cursor-pointer'
                      }`}
                    >
                      {student.status === 'unpaid' ? t('common.unpaid') : t('common.partial')}
                    </button>
                  )}
                </div>
              </div>
              {index < students.length - 1 && <hr className="w-full h-px bg-outline-variant/20 border-0" />}
            </div>
          ))}
        </div>
      </div>

      <Modal isOpen={!!editingStudent} onClose={() => setEditingStudent(null)} title={t('groupDetail.editRateTitle')} closeOnBackdropClick={false}>
        <div className="space-y-4">
          <div>
            <p className="text-sm font-semibold text-on-surface mb-1">{editingStudent?.name}</p>
            <p className="text-xs text-on-surface-variant mb-3">{t('groupDetail.editRateDesc')}</p>
            <div className="relative">
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-on-surface-variant text-xs font-semibold">UZS</span>
              <input
                type="text"
                inputMode="numeric"
                className="m3-input pr-14 font-semibold tracking-wide"
                value={formatNumberWithSpaces(newRateValue)}
                onChange={(event) => setNewRateValue(parseFormattedNumber(event.target.value))}
                placeholder="200 000"
                autoFocus
              />
            </div>
          </div>
          <button
            className="m3-btn-filled w-full"
            onClick={handleSaveRate}
            disabled={updatingRate}
          >
            {updatingRate ? t('groupDetail.saving') : t('common.save')}
          </button>
        </div>
      </Modal>

      <Modal isOpen={!!markingPaymentStudent} onClose={() => setMarkingPaymentStudent(null)} title={lang === 'ru' ? 'Подтверждение оплаты' : "To'lovni tasdiqlash"} closeOnBackdropClick={false}>
        {markingPaymentStudent && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 bg-surface-container rounded-2xl p-4">
              <Avatar name={displayStudentName(markingPaymentStudent.name, noNameFallback)} size="md" />
              <div className="flex-1 min-w-0">
                <p className="text-on-surface font-semibold truncate text-base">{markingPaymentStudent.name}</p>
                <p className="text-on-surface-variant text-xs truncate flex items-center gap-1 mt-0.5"><Users size={12} /> {groupName}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-lg font-extrabold text-error">{formatUZS(markingPaymentStudent.amount)}</p>
                <p className="text-xs text-error font-bold">{t('common.unpaid').toUpperCase()}</p>
              </div>
            </div>

            <div>
              <label className="text-sm font-semibold text-on-surface-variant mb-2 block">
                {lang === 'ru' ? 'Способ оплаты' : "To'lov usuli"}
              </label>
              <div className="flex gap-2">
                {[
                  { key: 'cash', label: lang === 'ru' ? 'Наличные' : 'Naqd' },
                  { key: 'card', label: lang === 'ru' ? 'Карта' : 'Karta' },
                  { key: 'transfer', label: lang === 'ru' ? 'Перевод' : "O'tkazma" },
                ].map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setPaymentMethod(item.key)
                      haptic?.selection()
                    }}
                    className={`flex-1 h-11 rounded-full border font-semibold text-sm transition-colors duration-200 ${
                      paymentMethod === item.key ? 'bg-primary border-primary text-on-primary' : 'bg-transparent border-outline-variant text-on-surface'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={handleConfirmMarkPaid}
              disabled={markingPayment}
              className="m3-btn-filled w-full mt-2"
            >
              {markingPayment ? t('groupDetail.saving') : (lang === 'ru' ? 'Подтвердить' : 'Tasdiqlash')}
            </button>
          </div>
        )}
      </Modal>
    </>
  )
}
