import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { formatMoney, formatShortDay, formatShortMonth, yearOfDate } from '@ella/shared/tip-log'
import { cn } from '@ella/ui'
import { formatPhone } from '../../lib/formatters'
import type { TipLogListRow } from '../../lib/tip-log-api'
import { TipStatusBadge } from './tip-status-badge'

interface TipLogTableProps {
  rows: TipLogListRow[]
  /** The rows still belong to the search before */
  isOutdated: boolean
}

export function TipLogTable({ rows, isOutdated }: TipLogTableProps) {
  const { t, i18n } = useTranslation()
  const headers = [
    { key: 'name', isNumber: false },
    { key: 'status', isNumber: false },
    { key: 'lastEntry', isNumber: false },
    { key: 'recent', isNumber: false },
    { key: 'missing', isNumber: true },
    { key: 'month', isNumber: true },
    { key: 'year', isNumber: true },
    { key: 'reports', isNumber: false },
  ]
  return (
    <div className="overflow-hidden rounded-xl border border-border/50 bg-card shadow-sm">
      <div className={cn('overflow-x-auto', isOutdated && 'opacity-60')}>
        <table className="w-full min-w-[1080px] text-sm">
          <thead className="border-b border-border/50 bg-muted/40 text-xs text-muted-foreground">
            <tr>
              {headers.map(({ key, isNumber }) => (
                <th
                  key={key}
                  className={cn('px-4 py-3 font-medium', isNumber ? 'text-right' : 'text-left')}
                >
                  {t(`tipLog.list.${key}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {rows.map((row) => (
              <tr key={row.id} className="transition-colors hover:bg-muted/40">
                <td className="max-w-64 px-4 py-3">
                  <Link
                    to="/clients/$clientId"
                    params={{ clientId: row.clientId }}
                    search={{ tab: 'tips' }}
                    className="block break-words font-medium text-foreground hover:text-primary-dark hover:underline dark:hover:text-primary"
                  >
                    {row.displayName}
                  </Link>
                  <span className="text-xs text-muted-foreground">{formatPhone(row.phone)}</span>
                </td>
                <td className="px-4 py-3">
                  <TipStatusBadge status={row.status} />
                  {row.reminders === 'NOT_ACCEPTED' && row.status !== 'INVITED' && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {t('tipLog.reminders.NOT_ACCEPTED')}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-foreground">
                  {row.lastEntryDate
                    ? formatShortDay(row.lastEntryDate, i18n.language, row.year.year)
                    : '–'}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-foreground">
                  {row.recentUse && row.recentUse.expectedDays > 0
                    ? t('tipLog.recent.days', {
                        logged: row.recentUse.loggedDays,
                        expected: row.recentUse.expectedDays,
                      })
                    : '–'}
                  {row.recentUse && row.recentUse.texts > row.recentUse.understoodTexts && (
                    <span className="block text-xs text-amber-700 dark:text-amber-400">
                      {t('tipLog.recent.unclear', {
                        unclear: row.recentUse.texts - row.recentUse.understoodTexts,
                        texts: row.recentUse.texts,
                      })}
                    </span>
                  )}
                </td>
                <td
                  className={cn(
                    'px-4 py-3 text-right tabular-nums',
                    row.month.missingDays > 0
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-muted-foreground'
                  )}
                >
                  {row.month.missingDays}
                </td>
                <td className="px-4 py-3 text-right tabular-nums text-foreground">
                  {formatMoney(row.month.total)}
                </td>
                <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                  {formatMoney(row.year.total)}
                </td>
                <td className="px-4 py-3 text-foreground">
                  {row.salonReports.lastSharedMonth
                    ? `${formatShortMonth(row.salonReports.lastSharedMonth, i18n.language)} ${yearOfDate(row.salonReports.lastSharedMonth)}`
                    : '–'}
                  {row.salonReports.openMonths > 0 && (
                    <span className="block text-xs text-amber-700 dark:text-amber-400">
                      {t('tipLog.list.reportsOpen', { count: row.salonReports.openMonths })}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
