/** Changes contact and text settings of a tip log */
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { Button, Modal, ModalFooter, ModalHeader, ModalTitle } from '@ella/ui'
import { tipLogApi, type TipLogSettingsInput, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { isCompletePhone } from './tip-log-labels'
import { TipSettingsFields, type TipSettingsDraft } from './tip-settings-fields'
import type { TipLogChanges } from './use-tip-log'

interface TipSettingsModalProps {
  tipLog: TipStaffLog
  changes: TipLogChanges
  onClose: () => void
}

export function TipSettingsModal({ tipLog, changes, onClose }: TipSettingsModalProps) {
  const { t } = useTranslation()
  /** As it was when the window opened: the log can change in the background */
  const [opened] = useState<TipSettingsDraft>(() => ({
    displayName: tipLog.displayName,
    language: tipLog.language,
    timezone: tipLog.timezone,
    reminderTime: tipLog.reminders.time,
    newPhone: '',
  }))
  const [draft, setDraft] = useState(opened)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (draft.newPhone && !isCompletePhone(draft.newPhone)) {
      toast.error(t('tipLog.error.INVALID_PHONE'))
      return
    }
    // Only what was changed here: somebody else may have changed the rest meanwhile
    const settings: TipLogSettingsInput = {
      ...(draft.displayName !== opened.displayName ? { displayName: draft.displayName } : {}),
      ...(draft.language !== opened.language ? { language: draft.language } : {}),
      ...(draft.timezone !== opened.timezone ? { timezone: draft.timezone } : {}),
      ...(draft.reminderTime !== opened.reminderTime ? { reminderTime: draft.reminderTime } : {}),
      ...(draft.newPhone ? { phone: draft.newPhone } : {}),
    }
    if (Object.keys(settings).length === 0) return onClose()
    changes.start({
      key: 'settings',
      run: (logId, month) => tipLogApi.updateSettings(logId, settings, month),
      onDone: () => {
        toast.success(t(settings.phone ? 'tipLog.settings.savedPhone' : 'tipLog.settings.saved'))
        onClose()
      },
    })
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      closeOnOverlayClick={false}
      closeButtonAriaLabel={t('common.close')}
      aria-labelledby="tip-settings-title"
    >
      <form onSubmit={submit}>
        <ModalHeader>
          <ModalTitle id="tip-settings-title">{t('tipLog.settings.title')}</ModalTitle>
        </ModalHeader>
        <TipSettingsFields
          draft={draft}
          onChange={(change) => setDraft((current) => ({ ...current, ...change }))}
          currentPhone={tipLog.phone}
          phoneHint={t('tipLog.settings.phoneHint')}
          isDisabled={changes.isPending}
        />
        <ModalFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={changes.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" disabled={changes.isPending}>
            {changes.pendingKey === 'settings' && (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            )}
            {t('common.save')}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  )
}
