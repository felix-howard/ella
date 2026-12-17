/** One day in the month list; opens the same form as today */
import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import type { DayEditors } from '../hooks/use-day-editors'
import type { TipPageData } from '../lib/tip-api'
import { formatDay, formatWeekday } from '../lib/tip-calendar'
import { dayRowId, goToSection } from '../lib/go-to-section'
import { amountToCents, centsToAmount, formatMoney } from '../lib/tip-money'
import { DayPanel } from './day-panel'
import { FOCUS_RING } from './tip-button'
import { TODAY_CARD_ID } from './today-card'

/** The tech still has something to do here */
function StatusBadge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">
      {children}
    </span>
  )
}

interface MonthDayRowProps {
  date: string
  data: TipPageData
  editors: DayEditors
  isMissing: boolean
  isOpen: boolean
  onToggle: () => void
}

export function MonthDayRow({
  date,
  data,
  editors,
  isMissing,
  isOpen,
  onToggle,
}: MonthDayRowProps) {
  const { t, i18n } = useTranslation()
  const panelId = useId()
  const entries = data.entries.filter((entry) => entry.date === date)
  // Already open at the top of the page
  const isLogDay = date === data.logDate
  const showPanel = isOpen && !isLogDay
  const hasUnsaved = editors.unfinishedDates.includes(date)

  const status = () => {
    if (hasUnsaved && !showPanel) return <StatusBadge>{t('tips.unsaved')}</StatusBadge>
    if (entries.length === 0) {
      const label = t('tips.notLogged')
      if (isMissing) return <StatusBadge>{label}</StatusBadge>
      return <span className="text-sm text-slate-600">{label}</span>
    }
    if (entries.every((entry) => entry.isDayOff)) {
      return <span className="text-base text-slate-600">{t('tips.dayOff')}</span>
    }
    const cents = entries.reduce((sum, entry) => sum + amountToCents(entry.total), 0)
    return (
      <span className="text-base font-semibold tabular-nums text-slate-900">
        {formatMoney(centsToAmount(cents))}
      </span>
    )
  }

  return (
    <li className="border-t border-slate-200 first:border-t-0">
      <button
        type="button"
        id={dayRowId(date)}
        aria-expanded={isLogDay ? undefined : isOpen}
        aria-controls={showPanel ? panelId : undefined}
        onClick={isLogDay ? () => goToSection(TODAY_CARD_ID) : onToggle}
        className={`flex min-h-13 w-full scroll-mt-4 items-center gap-3 rounded-lg py-2 text-left ${FOCUS_RING}`}
      >
        <span className="sr-only">{formatDay(date, i18n.language)}</span>
        <span aria-hidden="true" className="w-7 text-right text-lg font-bold tabular-nums">
          {Number(date.slice(8))}
        </span>
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
          <span aria-hidden="true" className="text-base text-slate-600">
            {isLogDay
              ? t(data.logDate === data.today ? 'tips.today' : 'tips.lastNight')
              : formatWeekday(date, i18n.language)}
          </span>
          {status()}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-5 w-5 shrink-0 text-slate-600 transition-transform ${isOpen ? 'rotate-180' : ''} ${isLogDay ? 'invisible' : ''}`}
        />
      </button>
      {showPanel && (
        <div id={panelId} className="pb-5 pt-1">
          <DayPanel date={date} data={data} editors={editors} />
        </div>
      )}
    </li>
  )
}
