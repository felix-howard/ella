/** Twelve months and the year total, in the columns of the CPA's Excel file */
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatAmount, formatShortMonth } from '@ella/shared/tip-log'
import type { TipTotals, TipYearTotals } from '../lib/tip-api'

const NUMBER_CELL = 'py-1 pl-1 text-right min-[400px]:pl-2'

function TotalsCells({ totals }: { totals: TipTotals }) {
  return (
    <>
      <td className={NUMBER_CELL}>{formatAmount(totals.cash)}</td>
      <td className={NUMBER_CELL}>{formatAmount(totals.card)}</td>
      <td className={`${NUMBER_CELL} font-bold`}>{formatAmount(totals.total)}</td>
    </>
  )
}

interface YearTotalsTableProps {
  year: TipYearTotals
  /** YYYY-MM: later ones have no numbers yet */
  currentMonth: string
  /** The name of a month that has started; by default plain text */
  renderMonth?: (month: string, shortName: string) => ReactNode
}

export function YearTotalsTable({ year, currentMonth, renderMonth }: YearTotalsTableProps) {
  const { t, i18n } = useTranslation()
  return (
    // Scrolls on its own when the text is enlarged; the page never moves sideways
    <div className="overflow-x-auto">
      <table className="w-full text-[11px] tabular-nums text-slate-900 min-[360px]:text-xs min-[400px]:text-sm sm:text-base">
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
            const month = `${year.year}-${String(item.month).padStart(2, '0')}`
            const hasStarted = month <= currentMonth
            const name = formatShortMonth(month, i18n.language)
            return (
              <tr
                key={month}
                className={`border-b border-slate-200 ${renderMonth ? 'h-11' : 'h-9'}`}
              >
                <th scope="row" className="text-left font-medium">
                  {hasStarted ? (
                    (renderMonth?.(month, name) ?? name)
                  ) : (
                    <span className="text-slate-600">{name}</span>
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
  )
}
