/** First visit: what this is, and whether reminder texts are welcome. Both answers are fine. */
import { useTranslation } from 'react-i18next'
import { formatTime } from '@ella/shared/tip-log'
import { useSettingsChange } from '../hooks/use-settings-change'
import type { TipPageState } from '../hooks/use-tip-page'
import type { TipPageData } from '../lib/tip-api'
import { TipButton, TipCard, TipNotice } from './tip-button'

interface WelcomeCardProps {
  data: TipPageData
  page: TipPageState
  onAccepted: () => void
  onDecline: () => void
}

export function WelcomeCard({ data, page, onAccepted, onDecline }: WelcomeCardProps) {
  const { t } = useTranslation()
  const { save, isSaving, hasFailed } = useSettingsChange()
  return (
    <TipCard id="tip-welcome" title={t('tips.welcome.title', { name: data.displayName })}>
      <p className="text-base leading-relaxed text-slate-700">{t('tips.welcome.intro')}</p>
      <p className="mt-3 text-base font-semibold text-slate-900">
        {t('tips.welcome.question', { time: formatTime(data.reminders.time) })}
      </p>
      <p className="mt-1 text-sm leading-relaxed text-slate-600">{t('tips.consentDetails')}</p>
      {hasFailed && (
        <div className="mt-3">
          <TipNotice tone="error">{t('tips.error.settingsNotSaved')}</TipNotice>
        </div>
      )}
      <div className="mt-4 grid gap-3">
        <TipButton
          className="w-full"
          isBusy={isSaving}
          onClick={() => void save(page.acceptReminders).then((isSaved) => isSaved && onAccepted())}
        >
          {t('tips.acceptReminders')}
        </TipButton>
        <TipButton variant="secondary" className="w-full" isBusy={isSaving} onClick={onDecline}>
          {t('tips.declineReminders')}
        </TipButton>
      </div>
    </TipCard>
  )
}
