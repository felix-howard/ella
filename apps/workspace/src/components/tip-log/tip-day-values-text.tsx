import { useTranslation } from 'react-i18next'
import { formatMoney, type TipDayValues } from '@ella/shared/tip-log'

/** "Cash $45.00, card $30.00 (note)", "Day off" or "Empty" */
export function TipDayValuesText({ values }: { values: TipDayValues | null }) {
  const { t } = useTranslation()
  if (!values) return <>{t('tipLog.day.empty')}</>
  const { cashAmount, cardAmount, isDayOff, note } = values
  return (
    <>
      {isDayOff
        ? t('tipLog.day.off')
        : t('tipLog.day.amounts', { cash: formatMoney(cashAmount), card: formatMoney(cardAmount) })}
      {note && <span className="break-words text-muted-foreground"> ({note})</span>}
    </>
  )
}
