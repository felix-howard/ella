/** A logged day: amounts in large type and one way to change them */
import { useTranslation } from 'react-i18next'
import { Check, Pencil } from 'lucide-react'
import { formatMoney } from '@ella/shared/tip-log'
import type { TipEntry } from '../lib/tip-api'
import { TipButton } from './tip-button'

interface DaySummaryProps {
  entry: TipEntry
  /** Missing when the year is closed */
  onEdit?: () => void
}

export function DaySummary({ entry, onEdit }: DaySummaryProps) {
  const { t } = useTranslation()
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white">
          <Check className="h-6 w-6" aria-hidden="true" />
        </span>
        <p className="min-w-0 text-3xl font-bold tabular-nums text-slate-900 [overflow-wrap:anywhere]">
          {entry.isDayOff ? t('tips.dayOff') : formatMoney(entry.total)}
        </p>
      </div>
      {!entry.isDayOff && (
        <p className="mt-2 text-base tabular-nums text-slate-700">
          {t('tips.cashAndCard', {
            cash: formatMoney(entry.cashAmount),
            card: formatMoney(entry.cardAmount),
          })}
        </p>
      )}
      {entry.note && (
        <p className="mt-2 whitespace-pre-line break-words text-base text-slate-700">
          {entry.note}
        </p>
      )}
      {onEdit && (
        <TipButton variant="secondary" className="mt-4 w-full" onClick={onEdit}>
          <Pencil className="h-4 w-4" aria-hidden="true" />
          {t('tips.edit')}
        </TipButton>
      )}
    </div>
  )
}
