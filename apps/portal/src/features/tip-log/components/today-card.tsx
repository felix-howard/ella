/** The reason to open the page: log the day that just ended */
import { useTranslation } from 'react-i18next'
import { formatDay } from '@ella/shared/tip-log'
import type { DayEditors } from '../hooks/use-day-editors'
import type { TipPageData } from '../lib/tip-api'
import { DayPanel } from './day-panel'

export const TODAY_CARD_ID = 'tip-today'

export function TodayCard({ data, editors }: { data: TipPageData; editors: DayEditors }) {
  const { t, i18n } = useTranslation()
  const { logDate, today } = data
  return (
    <section
      id={TODAY_CARD_ID}
      aria-labelledby={`${TODAY_CARD_ID}-title`}
      className="scroll-mt-4 overflow-hidden rounded-2xl border border-emerald-900 bg-white shadow-md"
    >
      <h2
        id={`${TODAY_CARD_ID}-title`}
        tabIndex={-1}
        className="bg-emerald-800 px-4 py-3 text-xl font-bold text-white outline-none [overflow-wrap:anywhere] sm:px-6"
      >
        <span className="block text-sm font-medium text-emerald-50">
          {t(logDate === today ? 'tips.today' : 'tips.lastNight')}
        </span>
        {formatDay(logDate, i18n.language)}
      </h2>
      <div className="p-4 sm:p-6">
        {/* A new day starts empty; what was typed for the day before is offered separately */}
        <DayPanel key={logDate} date={logDate} data={data} editors={editors} />
      </div>
    </section>
  )
}
