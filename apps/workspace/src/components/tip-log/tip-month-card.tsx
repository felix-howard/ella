/** One month: totals, every logged day and the days that are missing */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Loader2, Pencil, Plus } from 'lucide-react'
import { formatMoney, formatMonth, formatShortDay, shiftMonth } from '@ella/shared/tip-log'
import { Badge, Button, Card, cn } from '@ella/ui'
import type { TipStaffLog } from '../../lib/tip-log-api'
import { TipDayModal } from './tip-day-modal'
import { canChangeDay, listDays, type TipDayRow } from './tip-day-rows'
import { workplaceLabel } from './tip-log-labels'
import type { TipLogChanges } from './use-tip-log'

interface TipMonthCardProps {
  tipLog: TipStaffLog
  changes: TipLogChanges
  isLoading: boolean
  onMonthChange: (month: string) => void
}

export function TipMonthCard({ tipLog, changes, isLoading, onMonthChange }: TipMonthCardProps) {
  const { t, i18n } = useTranslation()
  /** The day being corrected; `null` while adding one */
  const [openDay, setOpenDay] = useState<TipDayRow | null>()
  const { month, workplaces } = tipLog
  const days = listDays(tipLog)
  const hasSeveralSalons = workplaces.length > 1
  const isBusy = isLoading || changes.isPending
  const year = Number(month.month.slice(0, 4))
  const isClosed = tipLog.lockedYears.includes(year)
  const isTooOld = month.month < tipLog.editableFrom.slice(0, 7)

  const step = (offset: number, label: string, Icon: typeof ChevronLeft) => {
    const other = shiftMonth(month.month, offset)
    return (
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        disabled={isBusy || other < tipLog.firstMonth || other > tipLog.lastMonth}
        onClick={() => onMonthChange(other)}
      >
        <Icon className="h-5 w-5" aria-hidden="true" />
      </Button>
    )
  }

  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div className="flex items-center gap-1">
          {step(-1, t('tipLog.month.previous'), ChevronLeft)}
          <h3 className="min-w-32 text-center text-base font-semibold text-foreground">
            {formatMonth(month.month, i18n.language)}
          </h3>
          {step(1, t('tipLog.month.next'), ChevronRight)}
          {isLoading && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        {!isClosed && !isTooOld && (
          <Button size="sm" variant="outline" disabled={isBusy} onClick={() => setOpenDay(null)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('tipLog.month.addDay')}
          </Button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-4 px-4 py-4 sm:grid-cols-4 sm:px-5">
        {(
          [
            ['tipLog.amount.cash', formatMoney(month.cash)],
            ['tipLog.amount.card', formatMoney(month.card)],
            ['tipLog.amount.total', formatMoney(month.total)],
            ['tipLog.month.missing', String(month.missingDays.length)],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{t(label)}</dt>
            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {(isClosed || isTooOld) && (
        <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-5">
          {t(isClosed ? 'tipLog.month.closed' : 'tipLog.month.tooOld', { year })}
        </p>
      )}

      {days.length === 0 ? (
        <p className="border-t border-border px-5 py-8 text-center text-sm text-muted-foreground">
          {t('tipLog.month.empty')}
        </p>
      ) : (
        // "relative" keeps the hidden heading inside, else it widens the page on a phone
        <div
          className={cn(
            'relative overflow-x-auto border-t border-border',
            isLoading && 'opacity-60'
          )}
        >
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 text-left font-medium sm:px-5">
                  {t('tipLog.day.date')}
                </th>
                <th className="px-2 py-2.5 text-right sm:px-3 font-medium">
                  {t('tipLog.amount.cash')}
                </th>
                <th className="px-2 py-2.5 text-right sm:px-3 font-medium">
                  {t('tipLog.amount.card')}
                </th>
                <th className="px-2 py-2.5 text-right sm:px-3 font-medium">
                  {t('tipLog.amount.total')}
                </th>
                <th className="hidden px-3 py-2.5 text-left font-medium sm:table-cell">
                  {t('tipLog.day.source')}
                </th>
                <th className="w-10 px-1 py-2.5 sm:w-12 sm:px-2">
                  <span className="sr-only">{t('common.edit')}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {days.map((day) => {
                const { date, entry } = day
                const label = formatShortDay(date, i18n.language)
                const source = entry && (
                  <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    {t(`tipLog.source.${entry.source}`)}
                    {entry.isLate && (
                      <Badge
                        variant="warning"
                        size="sm"
                        className="text-amber-800"
                        title={t('tipLog.day.lateHint')}
                      >
                        {t('tipLog.day.late')}
                      </Badge>
                    )}
                  </span>
                )
                return (
                  <tr key={`${date}-${entry?.workplaceId ?? ''}`}>
                    <td className="px-4 py-2.5 sm:px-5">
                      <span className="whitespace-nowrap text-foreground">{label}</span>
                      {entry && hasSeveralSalons && (
                        <span className="block text-xs text-muted-foreground">
                          {workplaceLabel(workplaces, entry.workplaceId, t)}
                        </span>
                      )}
                      {source && <span className="block text-xs sm:hidden">{source}</span>}
                      {entry?.note && (
                        <span className="block max-w-xs whitespace-pre-line break-words text-xs text-muted-foreground">
                          {entry.note}
                        </span>
                      )}
                    </td>
                    {!entry || entry.isDayOff ? (
                      <td
                        colSpan={3}
                        className="px-2 py-2.5 text-right sm:px-3 text-muted-foreground"
                      >
                        {entry ? (
                          t('tipLog.day.off')
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">
                            {t('tipLog.day.missing')}
                          </span>
                        )}
                      </td>
                    ) : (
                      [entry.cashAmount, entry.cardAmount, entry.total].map((amount, index) => (
                        <td
                          key={index}
                          className={cn(
                            'px-2 py-2.5 text-right sm:px-3 tabular-nums text-foreground',
                            index === 2 && 'font-medium'
                          )}
                        >
                          {formatMoney(amount)}
                        </td>
                      ))
                    )}
                    <td className="hidden px-3 py-2.5 sm:table-cell">{source}</td>
                    <td className="px-1 py-1.5 text-right sm:px-2">
                      {canChangeDay(tipLog, date) && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={isBusy}
                          aria-label={t(entry ? 'tipLog.day.correct' : 'tipLog.day.fillIn', {
                            day: label,
                          })}
                          onClick={() => setOpenDay(day)}
                        >
                          {entry ? (
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Plus className="h-4 w-4" aria-hidden="true" />
                          )}
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {openDay !== undefined && (
        <TipDayModal
          tipLog={tipLog}
          day={openDay}
          changes={changes}
          onClose={() => setOpenDay(undefined)}
        />
      )}
    </Card>
  )
}
