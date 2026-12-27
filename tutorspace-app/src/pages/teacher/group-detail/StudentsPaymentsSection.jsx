import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Pencil, UserPlus, Users } from 'lucide-react'
import { Avatar } from '../../../components/ui/Avatar'
import { Modal } from '../../../components/ui/Modal'
import { formatUZS, formatNumberWithSpaces, parseFormattedNumber } from '../../../utils/currency'
import { useUpdateStudentRate } from '../../../hooks/api/useGroups'
import { useRecordPayment, useVoidPayment } from '../../../hooks/api/useTeacher'
import { displayStudentName } from './dateUtils.js'
import { subscriptionErrorMessage } from '../../../utils/subscriptionErrors'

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
  const recordPaymentMutation = useRecordPayment()
  const voidPaymentMutation = useVoidPayment()

  const [editingStudent, setEditingStudent] = useState(null)
  const [updatingRate, setUpdatingRate] = useState(false)
  const [newRateValue, setNewRateValue] = useState('')

  const [markingPaymentStudent, setMarkingPaymentStudent] = useState(null)
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [paymentAmount, setPaymentAmount] = useState('')
  const [voidReason, setVoidReason] = useState('')
  const [markingPayment, setMarkingPayment] = useState(false)
  const [voidingPayment, setVoidingPayment] = useState(false)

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
      await showAlert(t('errors.generic'))
    } finally {
      setUpdatingRate(false)
    }
  }

  const remainingFor = (student) => {
    const invoice = Number(student?.amount) || 0
    const paid = Number(student?.paid_amount) || (student?.status === 'paid' ? invoice : 0)
    return Math.max(invoice - paid, 0)
  }

  const openPaymentModal = (student) => {
    setMarkingPaymentStudent(student)
    setPaymentMethod('cash')
    setPaymentAmount(String(remainingFor(student) || student.amount || 0))
    setVoidReason('')
    haptic?.light()
  }

  const handleConfirmMarkPaid = async () => {
    if (!markingPaymentStudent?.payment_id) return
    const parsed = Number(paymentAmount)
    if (!Number.isFinite(parsed) || parsed <= 0) {
      await showAlert(t('errors.generic'))
      return
    }
    setMarkingPayment(true)
    haptic?.medium()
    try {
      await recordPaymentMutation.mutateAsync({
        paymentId: markingPaymentStudent.payment_id,
        amount: parsed,
        method: paymentMethod,
      })
      haptic?.success()
      queryClient.invalidateQueries({ queryKey: ['group-detail', groupId] })
      setMarkingPaymentStudent(null)
    } catch (err) {
      await showAlert(subscriptionErrorMessage(err, t))
    } finally {
      setMarkingPayment(false)
    }
  }

  const handleVoidPayment = async () => {
    if (!markingPaymentStudent?.payment_id) return
    if (voidReason.trim().length < 3) {
      await showAlert(t('groupDetail.voidReasonHint'))
      return
    }
    setVoidingPayment(true)
    haptic?.warning()
    try {
      await voidPaymentMutation.mutateAsync({
        paymentId: markingPaymentStudent.payment_id,
        reason: voidReason.trim(),
      })
      haptic?.success()
      queryClient.invalidateQueries({ queryKey: ['group-detail', groupId] })
      setMarkingPaymentStudent(null)
    } catch (err) {
      await showAlert(subscriptionErrorMessage(err, t))
    } finally {
      setVoidingPayment(false)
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
                    title={t('groupDetail.parentInvite')}
                  >
                    <UserPlus size={14} />
                  </button>

                  {student.status === 'paid' ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        if (student.payment_id) openPaymentModal(student)
                      }}
                      className="badge-paid cursor-pointer"
                    >
                      ✓ {t('common.paid')}
                    </button>
                  ) : (
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        if (student.payment_id) {
                          openPaymentModal(student)
                        } else {
                          showAlert(t('groupDetail.createPaymentFirst'))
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

      <Modal isOpen={!!markingPaymentStudent} onClose={() => setMarkingPaymentStudent(null)} title={t('teacherFinance.markPayment')} closeOnBackdropClick={false}>
        {markingPaymentStudent && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 bg-surface-container rounded-2xl p-4">
              <Avatar name={displayStudentName(markingPaymentStudent.name, noNameFallback)} size="md" />
              <div className="flex-1 min-w-0">
                <p className="text-on-surface font-semibold truncate text-base">{markingPaymentStudent.name}</p>
                <p className="text-on-surface-variant text-xs truncate flex items-center gap-1 mt-0.5"><Users size={12} /> {groupName}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-lg font-extrabold text-error">{formatUZS(remainingFor(markingPaymentStudent) || markingPaymentStudent.amount, false, lang)}</p>
                <p className="text-xs text-error font-bold">
                  {markingPaymentStudent.status === 'partial' ? t('common.partial').toUpperCase() : t('common.unpaid').toUpperCase()}
                </p>
              </div>
            </div>

            {markingPaymentStudent.status !== 'paid' && (
              <>
                <div>
                  <label className="text-sm font-semibold text-on-surface-variant mb-2 block">
                    {t('teacherFinance.amountReceived')}
                  </label>
                  <input
                    type="number"
                    value={paymentAmount}
                    onChange={(event) => setPaymentAmount(event.target.value)}
                    className="m3-input"
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-on-surface-variant mb-2 block">
                    {t('teacherFinance.method')}
                  </label>
                  <div className="flex gap-2">
                    {[
                      { key: 'cash', label: t('teacherFinance.cash') },
                      { key: 'card', label: t('teacherFinance.card') },
                      { key: 'transfer', label: t('teacherFinance.transfer') },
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
                  {markingPayment ? t('groupDetail.saving') : t('common.confirm')}
                </button>
              </>
            )}

            {(markingPaymentStudent.status === 'paid' || markingPaymentStudent.status === 'partial') && (
              <div className="space-y-2">
                <label className="text-sm font-semibold text-on-surface-variant block">
                  {t('groupDetail.voidReason')}
                </label>
                <input
                  type="text"
                  value={voidReason}
                  onChange={(event) => setVoidReason(event.target.value)}
                  className="m3-input"
                  placeholder={t('groupDetail.voidReasonHint')}
                />
                <button
                  type="button"
                  onClick={handleVoidPayment}
                  disabled={voidingPayment}
                  className="w-full h-11 rounded-2xl border border-error/40 text-error font-bold text-sm"
                >
                  {voidingPayment ? t('groupDetail.saving') : t('groupDetail.voidPayment')}
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  )
}
