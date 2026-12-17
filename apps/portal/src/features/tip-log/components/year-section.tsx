/** Twelve months and the year total, in the columns of the CPA's Excel file */
import { useTranslation } from 'react-i18next'
import type { TipPageState } from '../hooks/use-tip-page'
import type { TipPageData, TipTotals } from '../lib/tip-api'
import { formatMonth, formatShortMonth, monthOfDate, yearOfDate } from '../lib/tip-calendar'
import { goToSection } from '../lib/go-to-section'
import { formatAmount } from '../lib/tip-money'
import { MONTH_SECTION_ID } from './month-section'
import { FOCUS_RING, TipButton, TipCard } from './tip-button'

const NUMBER_CELL = 'py-1 pl-1 text-right min-[375px]:pl-2'

function TotalsCells({ totals }: { totals: TipTotals }) {
  return (
    <>
      <td className={NUMBER_CELL}>{formatAmount(totals.cash)}</td>
      <td className={NUMBER_CELL}>{formatAmount(totals.card)}</td>
      <td className={`${NUMBER_CELL} font-bold`}>{formatAmount(totals.total)}</td>
    </>
  )
}

export function YearSection({ data, page }: { data: TipPageData; page: TipPageState }) {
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
      {/* Scrolls on its own when the text is enlarged; the page never moves sideways */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs tabular-nums text-slate-900 min-[375px]:text-sm sm:text-base">
          <thead>
            <tr className="border-b-2 border-slate-300 align-bottom text-slate-700">
              <th scope="col" className="py-1 text-left font-semibold">
                {t('tips.month')}
              </th>
              <th scope="col" className={`${NUMBER_CELL} font-semibold`}>
                {t('tips.cashColumn')}
              </th>
              <th scope="col" className={`${NUMBER_CELL} font-semibold`}>
                {t('tips.cardColumn')}
              </th>
              <th scope="col" className={`${NUMBER_CELL} font-semibold`}>
                {t('tips.totalColumn')}
              </th>
            </tr>
          </thead>
          <tbody>
            {year.months.map((item) => {
              const key = `${year.year}-${String(item.month).padStart(2, '0')}`
              const hasStarted = key <= monthOfDate(data.today)
              return (
                <tr key={key} className="h-11 border-b border-slate-200">
                  <th scope="row" className="text-left font-medium">
                    {hasStarted ? (
                      <button
                        type="button"
                        aria-label={formatMonth(key, i18n.language)}
                        onClick={() => openMonth(key)}
                        className={`min-h-11 min-w-11 whitespace-nowrap rounded text-left text-emerald-800 underline underline-offset-4 ${FOCUS_RING}`}
                      >
                        {formatShortMonth(key, i18n.language)}
                      </button>
                    ) : (
                      <span className="text-slate-600">{formatShortMonth(key, i18n.language)}</span>
                    )}
                  </th>
                  {hasStarted ? (
                    <TotalsCells totals={item} />
                  ) : (
                    <td colSpan={3} className={`${NUMBER_CELL} text-slate-600`}>
                      –
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="h-12 font-bold">
              <th scope="row" className="text-left">
                {t('tips.totalColumn')}
              </th>
              <TotalsCells totals={year} />
            </tr>
          </tfoot>
        </table>
      </div>
    </TipCard>
  )
}
