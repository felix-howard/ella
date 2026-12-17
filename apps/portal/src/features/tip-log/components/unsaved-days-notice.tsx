/** Typed tips that are out of sight: another month, a closed day, or a new day began */
import { useTranslation } from 'react-i18next'
import { formatDay } from '@ella/shared/tip-log'
import { TipButton, TipNotice } from './tip-button'

interface UnsavedDaysNoticeProps {
  dates: string[]
  /** A month is on its way */
  isBusy: boolean
  onOpen: (date: string) => void
}

export function UnsavedDaysNotice({ dates, isBusy, onOpen }: UnsavedDaysNoticeProps) {
  const { t, i18n } = useTranslation()
  // The region stays, so that a screen reader announces what appears in it
  return (
    <div role="status" className="grid gap-3 empty:hidden">
      {dates.map((date) => (
        <TipNotice key={date} tone="warning">
          <p className="font-medium">
            {t('tips.unsavedDay', { day: formatDay(date, i18n.language) })}
          </p>
          <TipButton
            variant="secondary"
            className="mt-3 w-full"
            isBusy={isBusy}
            onClick={() => onOpen(date)}
          >
            {t('tips.openDay')}
          </TipButton>
        </TipNotice>
      ))}
    </div>
  )
}
