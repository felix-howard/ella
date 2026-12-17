/** The months of a year, and the whole year as a file */
import { useTranslation } from 'react-i18next'
import { formatMonth, monthOfDate, yearOfDate } from '@ella/shared/tip-log'
import type { TipPageState } from '../hooks/use-tip-page'
import type { TipPageData } from '../lib/tip-api'
import { goToSection } from '../lib/go-to-section'
import { MONTH_SECTION_ID } from './month-section'
import { FOCUS_RING, TipButton, TipCard } from './tip-button'
import { YearDownloads } from './year-downloads'
import { YearTotalsTable } from './year-totals-table'

interface YearSectionProps {
  token: string
  data: TipPageData
  page: TipPageState
}

export function YearSection({ token, data, page }: YearSectionProps) {
  const { t, i18n } = useTranslation()
  const { year, firstMonth, lastMonth, month } = data
  const lastYear = yearOfDate(lastMonth)
  const isLastYear = year.year === lastYear
  const otherYear = isLastYear ? yearOfDate(firstMonth) : lastYear

  const openMonth = (target: string) => {
    if (page.loadingMonth !== null) return
    if (target !== month.month) void page.showMonth(target)
    goToSection(MONTH_SECTION_ID)
  }

  return (
    <TipCard
      id="tip-year"
      title={t('tips.yearTitle', { year: year.year })}
      action={
        <TipButton
          variant="quiet"
          className="px-1"
          isBusy={page.loadingMonth !== null}
          onClick={() => void page.showMonth(isLastYear ? `${otherYear}-12` : lastMonth)}
        >
          {t('tips.showYear', { year: otherYear })}
        </TipButton>
      }
    >
      <YearTotalsTable
        year={year}
        currentMonth={monthOfDate(data.today)}
        renderMonth={(key, shortName) => (
          <button
            type="button"
            aria-label={formatMonth(key, i18n.language)}
            onClick={() => openMonth(key)}
            className={`min-h-11 min-w-11 whitespace-nowrap rounded text-left text-emerald-800 underline underline-offset-4 ${FOCUS_RING}`}
          >
            {shortName}
          </button>
        )}
      />
      {Number(year.total) > 0 && (
        <YearDownloads key={year.year} token={token} month={month.month} />
      )}
    </TipCard>
  )
}
