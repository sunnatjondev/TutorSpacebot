import { Download, Pencil, Trash2, Users } from 'lucide-react'
import { Modal } from '../../../components/ui/Modal'

export function GroupActionsModal({
  isOpen,
  onClose,
  onEdit,
  onManageStudents,
  onDeleteGroup,
  onExportCSV,
  manageStudents,
  t,
}) {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('groupDetail.groupManagement')}>
      <div className="divide-y divide-outline-variant/30 bg-surface-high rounded-2xl overflow-hidden border border-outline-variant/50">
        <button
          onClick={() => { onEdit(); onClose() }}
          className="w-full flex items-center gap-4 px-5 py-4 hover:bg-surface-container/50 active:bg-surface-container transition-colors text-left"
        >
          <div className="w-10 h-10 rounded-2xl bg-primary-container flex items-center justify-center text-on-primary-container shrink-0">
            <Pencil size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-on-surface">{t('groupDetail.editGroup')}</p>
            <p className="text-xs text-on-surface-variant mt-0.5">{t('groupDetail.editGroupSub')}</p>
          </div>
        </button>

        <button
          onClick={() => { onManageStudents(); onClose() }}
          className="w-full flex items-center gap-4 px-5 py-4 hover:bg-surface-container/50 active:bg-surface-container transition-colors text-left"
        >
          <div className="w-10 h-10 rounded-2xl bg-secondary-container flex items-center justify-center text-on-secondary-container shrink-0">
            <Users size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-on-surface">
              {manageStudents ? t('groupDetail.hideManageStudents') : t('groupDetail.manageStudents')}
            </p>
            <p className="text-xs text-on-surface-variant mt-0.5">{t('groupDetail.manageStudentsSub')}</p>
          </div>
        </button>

        <button
          onClick={() => { onExportCSV(); onClose() }}
          className="w-full flex items-center gap-4 px-5 py-4 hover:bg-success-container/30 active:bg-success-container/50 transition-colors text-left"
        >
          <div className="w-10 h-10 rounded-2xl bg-success-container flex items-center justify-center text-on-success-container shrink-0">
            <Download size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-success">{t('groupDetail.exportCSV')}</p>
              <span className="px-2 py-0.5 text-[9px] font-bold bg-warning-container text-on-warning-container border border-warning/30 rounded-md">
                Center
              </span>
            </div>
            <p className="text-xs text-on-surface-variant mt-0.5">{t('groupDetail.exportCSVSub')}</p>
          </div>
        </button>

        <button
          onClick={() => { onDeleteGroup(); onClose() }}
          className="w-full flex items-center gap-4 px-5 py-4 hover:bg-error-container/30 active:bg-error-container/50 transition-colors text-left bg-error-container/10"
        >
          <div className="w-10 h-10 rounded-2xl bg-error-container flex items-center justify-center text-on-error-container shrink-0">
            <Trash2 size={18} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-error">{t('groupDetail.deleteGroup')}</p>
            <p className="text-xs text-on-surface-variant mt-0.5">{t('groupDetail.deleteGroupConfirm')}</p>
          </div>
        </button>
      </div>
    </Modal>
  )
}
