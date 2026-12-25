import { AlertCircle, RefreshCw } from 'lucide-react'
import { useI18n } from '../../../i18n/index.jsx'
import { Button } from './Button.jsx'

export function QueryErrorState({
  title,
  description,
  error,
  onRetry,
  retrying = false,
  compact = false,
  className = '',
}) {
  const { lang } = useI18n()
  const isRu = lang === 'ru'

  const heading = title || (isRu ? 'Не удалось загрузить данные' : "Ma'lumotlarni yuklab bo'lmadi")
  const detail = description || error?.message || (
    isRu
      ? 'Проверьте соединение с интернетом и попробуйте ещё раз.'
      : "Internet aloqasini tekshiring va qayta urinib ko'ring."
  )
  const retryLabel = isRu ? 'Повторить' : 'Qayta urinish'

  if (compact) {
    return (
      <div className={`m3-banner-error ${className}`.trim()} role="alert">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-full bg-error/15 text-on-error-container flex items-center justify-center shrink-0">
            <AlertCircle size={18} aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-m3-title-sm text-on-error-container text-balance-safe">{heading}</p>
            <p className="text-m3-body-sm text-on-error-container/90 text-balance-safe">{detail}</p>
          </div>
        </div>
        {onRetry ? (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              loading={retrying}
              onClick={onRetry}
              className="!border-on-error-container/40 !text-on-error-container"
            >
              {!retrying ? <RefreshCw size={15} aria-hidden="true" /> : null}
              <span>{retryLabel}</span>
            </Button>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      className={`m3-card flex flex-col items-center justify-center text-center gap-3 py-8 px-5 ${className}`.trim()}
      role="alert"
    >
      <div className="w-12 h-12 rounded-2xl bg-error-container text-on-error-container flex items-center justify-center">
        <AlertCircle size={24} aria-hidden="true" />
      </div>
      <div className="space-y-1 max-w-[20rem]">
        <p className="text-m3-title-md text-on-surface text-balance-safe">{heading}</p>
        <p className="text-m3-body-sm text-on-surface-variant text-balance-safe">{detail}</p>
      </div>
      {onRetry ? (
        <Button
          variant="tonal"
          size="md"
          loading={retrying}
          onClick={onRetry}
          className="mt-1"
        >
          {!retrying ? <RefreshCw size={16} aria-hidden="true" /> : null}
          <span>{retryLabel}</span>
        </Button>
      ) : null}
    </div>
  )
}
