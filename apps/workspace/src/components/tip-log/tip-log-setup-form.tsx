/** The Tips tab of a client without a tip log */
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { HandCoins, Loader2 } from 'lucide-react'
import { Button, Card, InputField } from '@ella/ui'
import {
  tipLogApi,
  type EnrollTipLogResult,
  type TipLogSetup,
  type TipStaffLog,
} from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { tipLogErrorText, tipLogProblemText } from './tip-log-errors'
import { isCompletePhone } from './tip-log-labels'
import { TipSettingsFields, type TipSettingsDraft } from './tip-settings-fields'

const DEFAULT_REMINDER_TIME = '20:30'
const MAX_SALON_LENGTH = 120

interface TipLogSetupFormProps {
  clientId: string
  setup: TipLogSetup
  onDone: (tipLog: TipStaffLog) => Promise<void>
  /** The answer can get lost after saving: look again what is there */
  onFailed: () => void
}

export function TipLogSetupForm({ clientId, setup, onDone, onFailed }: TipLogSetupFormProps) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<TipSettingsDraft>({
    displayName: setup.displayName,
    newPhone: '',
    language: setup.language,
    timezone: setup.timezone,
    reminderTime: DEFAULT_REMINDER_TIME,
  })
  const [salon, setSalon] = useState('')
  const [sendInvitation, setSendInvitation] = useState(setup.canSendTexts)

  const announce = ({ isNew, invitation }: EnrollTipLogResult) => {
    if (!isNew) toast.info(t('tipLog.setup.alreadyDone'))
    else if (!invitation) toast.success(t('tipLog.setup.done'))
    else if (invitation.status === 'SENT') toast.success(t('tipLog.setup.doneAndSent'))
    else {
      const problem = tipLogProblemText(invitation.code ?? 'TEXT_NOT_SENT')
      toast.error(`${t('tipLog.setup.done')} ${problem}`, 8000)
    }
  }
  const enroll = useMutation({
    mutationFn: () =>
      tipLogApi.enroll({
        clientId,
        displayName: draft.displayName,
        language: draft.language,
        timezone: draft.timezone,
        reminderTime: draft.reminderTime,
        ...(draft.newPhone ? { phone: draft.newPhone } : {}),
        ...(salon.trim() ? { workplaceName: salon } : {}),
        sendInvitation,
      }),
    onSuccess: async (result) => {
      await onDone(result.tipLog)
      announce(result)
    },
    onError: (error) => {
      toast.error(tipLogErrorText(error))
      onFailed()
    },
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (draft.newPhone && !isCompletePhone(draft.newPhone)) {
      toast.error(t('tipLog.error.INVALID_PHONE'))
      return
    }
    if (!enroll.isPending) enroll.mutate()
  }

  return (
    <Card className="p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
          <HandCoins className="h-5 w-5 text-primary" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-foreground">{t('tipLog.setup.title')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t('tipLog.setup.text')}</p>
        </div>
      </div>
      {!setup.isIdentified ? (
        <p className="text-sm text-foreground">{t('tipLog.error.CLIENT_NOT_IDENTIFIED')}</p>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <TipSettingsFields
            draft={draft}
            onChange={(change) => setDraft((current) => ({ ...current, ...change }))}
            currentPhone={setup.phone}
            phoneHint={t('tipLog.field.phoneOfClient')}
            isDisabled={enroll.isPending}
          />
          <InputField
            label={t('tipLog.field.salon')}
            hint={t('tipLog.field.salonHint')}
            value={salon}
            maxLength={MAX_SALON_LENGTH}
            disabled={enroll.isPending}
            onChange={(event) => setSalon(event.target.value)}
          />
          {setup.canSendTexts ? (
            <label className="flex items-start gap-2.5 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-primary"
                checked={sendInvitation}
                disabled={enroll.isPending}
                onChange={(event) => setSendInvitation(event.target.checked)}
              />
              <span>
                {t('tipLog.setup.sendInvitation')}
                <span className="block text-xs text-muted-foreground">
                  {t('tipLog.setup.sendInvitationHint')}
                </span>
              </span>
            </label>
          ) : (
            <p className="text-sm text-muted-foreground">{t('tipLog.setup.noTipNumber')}</p>
          )}
          <Button type="submit" disabled={enroll.isPending}>
            {enroll.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {t(sendInvitation ? 'tipLog.setup.submitAndSend' : 'tipLog.setup.submit')}
          </Button>
        </form>
      )}
    </Card>
  )
}
