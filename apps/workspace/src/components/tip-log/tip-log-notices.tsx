/** What staff should know or do about this log now */
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Info } from 'lucide-react'
import { Button } from '@ella/ui'
import { formatPhone } from '../../lib/formatters'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { TipConfirmModal } from './tip-confirm-modal'
import type { TipLogChanges } from './use-tip-log'

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-sm text-foreground">
      <Info
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
        aria-hidden="true"
      />
      <div className="min-w-0 space-y-2">{children}</div>
    </div>
  )
}

export function TipLogNotices({
  tipLog,
  changes,
}: {
  tipLog: TipStaffLog
  changes: TipLogChanges
}) {
  const { t } = useTranslation()
  const [isConfirming, setIsConfirming] = useState(false)
  const { status, reminders } = tipLog

  const takeClientPhone = () =>
    changes.start({
      key: 'client-phone',
      run: (logId, month) => tipLogApi.updateSettings(logId, { useClientPhone: true }, month),
      onDone: () => {
        toast.success(t('tipLog.settings.savedPhone'))
        setIsConfirming(false)
      },
    })

  return (
    <>
      {tipLog.isClientPhoneDifferent && (
        <Notice>
          <p>{t('tipLog.notice.otherPhone', { phone: formatPhone(tipLog.phone) })}</p>
          <Button
            size="sm"
            variant="outline"
            disabled={changes.isPending}
            onClick={() => setIsConfirming(true)}
          >
            {t('tipLog.notice.useClientPhone')}
          </Button>
        </Notice>
      )}
      {!tipLog.canSendTexts && <Notice>{t('tipLog.notice.noTipNumber')}</Notice>}
      {status === 'STOPPED' && <Notice>{t('tipLog.notice.stopped')}</Notice>}
      {tipLog.isPaused && <Notice>{t('tipLog.notice.paused')}</Notice>}
      {status !== 'INVITED' && status !== 'PAUSED' && reminders.state === 'NOT_ACCEPTED' && (
        <Notice>{t('tipLog.notice.notAccepted')}</Notice>
      )}
      {isConfirming && (
        <TipConfirmModal
          title={t('tipLog.notice.useClientPhone')}
          confirmLabel={t('tipLog.notice.useClientPhone')}
          isPending={changes.pendingKey === 'client-phone'}
          onConfirm={takeClientPhone}
          onClose={() => setIsConfirming(false)}
        >
          {t('tipLog.settings.phoneHint')}
        </TipConfirmModal>
      )}
    </>
  )
}
