/** Total of a month and its days; days without tips stand out */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react'
import type { DayEditors } from '../hooks/use-day-editors'
import type { TipPageState } from '../hooks/use-tip-page'
import type { TipPageData } from '../lib/tip-api'
import { daysOfMonth, formatMonth, shiftMonth } from '../lib/tip-calendar'
import { formatMoney } from '../lib/tip-money'
import { MonthDayRow } from './month-day-row'
import { FOCUS_RING, TipButton, TipCard, TipNotice } from './tip-button'

export const MONTH_SECTION_ID = 'tip-month'
const RECENT_DAYS = 7

interface MonthSectionProps {
  data: TipPageData
  page: TipPageState
  editors: DayEditors
  openDates: string[]
  onToggleDate: (date: string) => void
}

export function MonthSection({ data, page, editors, openDates, onToggleDate }: MonthSectionProps) {
  const { t, i18n } = useTranslation()
  const { month, year, firstMonth, lastMonth } = data
  const [completeMonth, setCompleteMonth] = useState<string | null>(null)
  // Days that were opened stay listed: one that was just filled in must not jump away
  const [openedDates, setOpenedDates] = useState<string[]>([])

  const days = daysOfMonth(month.month, data.today)
  // Nothing can be filled in any more in a closed year
  const missingDays = data.lockedYears.includes(year.year) ? [] : month.missingDays
  const shownDays = days.filter(
    (date, index) =>
      completeMonth === month.month ||
      index < RECENT_DAYS ||
      missingDays.includes(date) ||
      openDates.includes(date) ||
      openedDates.includes(date)
  )

  const arrow = (target: string, label: string, Icon: typeof ChevronLeft) => {
    const isUnavailable = target < firstMonth || target > lastMonth || page.loadingMonth !== null
    return (
      <button
        type="button"
        aria-label={label}
        aria-disabled={isUnavailable || undefined}
        onClick={() => {
          if (!isUnavailable) void page.showMonth(target)
        }}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-500 bg-white text-slate-800 aria-disabled:opacity-40 ${FOCUS_RING}`}
      >
        {page.loadingMonth === target ? (
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        ) : (
          <Icon className="h-5 w-5" aria-hidden="true" />
        )}
      </button>
    )
  }

  return (
    <TipCard
      id={MONTH_SECTION_ID}
      title={<span aria-live="polite">{formatMonth(month.month, i18n.language)}</span>}
      action={
        <div className="flex gap-2">
          {arrow(shiftMonth(month.month, -1), t('tips.previousMonth'), ChevronLeft)}
          {arrow(shiftMonth(month.month, 1), t('tips.nextMonth'), ChevronRight)}
        </div>
      }
    >
      {page.failedMonth && (
        <div className="mb-3">
          <TipNotice tone="error">
            <p>
              {t('tips.error.monthNotLoaded', {
                month: formatMonth(page.failedMonth, i18n.language),
              })}
            </p>
            <TipButton
              className="mt-3 w-full"
              onClick={() => page.failedMonth && void page.showMonth(page.failedMonth)}
            >
              {t('common.tryAgain')}
            </TipButton>
          </TipNotice>
        </div>
      )}

      <p className="text-3xl font-bold tabular-nums text-slate-900 [overflow-wrap:anywhere]">
        {formatMoney(month.total)}
      </p>
      <p className="mt-1 text-base tabular-nums text-slate-700">
        {t('tips.cashAndCard', { cash: formatMoney(month.cash), card: formatMoney(month.card) })}
      </p>
      {missingDays.length > 0 && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-base font-medium text-amber-950">
          {t('tips.missingDays', { count: missingDays.length })}
        </p>
      )}

      <ul className="mt-3">
        {shownDays.map((date) => (
          <MonthDayRow
            key={date}
            date={date}
            data={data}
            editors={editors}
            isMissing={missingDays.includes(date)}
            isOpen={openDates.includes(date)}
            onToggle={() => {
              setOpenedDates((dates) => [...new Set([...dates, date])])
              onToggleDate(date)
            }}
          />
        ))}
      </ul>
      {shownDays.length < days.length && (
        <TipButton
          variant="quiet"
          className="mt-2 w-full"
          onClick={() => setCompleteMonth(month.month)}
        >
          {t('tips.showAllDays')}
        </TipButton>
      )}
    </TipCard>
  )
}
