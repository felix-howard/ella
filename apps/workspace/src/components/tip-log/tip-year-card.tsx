/** Totals of the year by month, and closing the year once the tax return is done */
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Lock, LockOpen } from 'lucide-react'
import { formatAmount, formatMoney, formatShortMonth, yearOfDate } from '@ella/shared/tip-log'
import { Badge, Button, Card, cn } from '@ella/ui'
import { useOrgRole } from '../../hooks/use-org-role'
import { tipLogApi, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { TipConfirmModal } from './tip-confirm-modal'
import { TipYearRecord } from './tip-year-record'
import type { TipLogChanges } from './use-tip-log'

interface TipYearCardProps {
  tipLog: TipStaffLog
  changes: TipLogChanges
  onMonthChange: (month: string) => void
}

export function TipYearCard({ tipLog, changes, onMonthChange }: TipYearCardProps) {
  const { t, i18n } = useTranslation()
  const { canManageClients } = useOrgRole()
  const [isConfirming, setIsConfirming] = useState(false)
  const { year } = tipLog
  const isLocked = tipLog.lockedYears.includes(year.year)
  const canLock = year.year >= yearOfDate(tipLog.editableFrom)
  const monthKey = (month: number) => `${year.year}-${String(month).padStart(2, '0')}`
  const isOpenable = (month: string) => month >= tipLog.firstMonth && month <= tipLog.lastMonth

  const changeLock = () =>
    changes.start({
      key: 'year',
      run: (logId, month) => tipLogApi.setYearLock(logId, year.year, !isLocked, month),
      onDone: () => {
        toast.success(
          t(isLocked ? 'tipLog.year.unlocked' : 'tipLog.year.locked', { year: year.year })
        )
        setIsConfirming(false)
      },
    })

  /** December of the year before, January of the year after */
  const step = (month: string, label: string, Icon: typeof ChevronLeft) => (
    <Button
      variant="ghost"
      size="icon"
      className="h-8 w-8"
      aria-label={label}
      disabled={changes.isPending || !isOpenable(month)}
      onClick={() => onMonthChange(month)}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  )

  return (
    <Card className="p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {step(`${year.year - 1}-12`, t('tipLog.year.previous'), ChevronLeft)}
          <h3 className="text-base font-semibold text-foreground">{year.year}</h3>
          {step(`${year.year + 1}-01`, t('tipLog.year.next'), ChevronRight)}
        </div>
        {isLocked && (
          <Badge variant="secondary" className="gap-1">
            <Lock className="h-3 w-3" aria-hidden="true" />
            {t('tipLog.year.closedBadge')}
          </Badge>
        )}
      </div>
      <table className="w-full text-sm tabular-nums">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="pb-2 text-left font-medium">{t('tipLog.year.month')}</th>
            <th className="pb-2 text-right font-medium">{t('tipLog.amount.cash')}</th>
            <th className="pb-2 text-right font-medium">{t('tipLog.amount.card')}</th>
            <th className="pb-2 text-right font-medium">{t('tipLog.amount.total')}</th>
          </tr>
        </thead>
        <tbody>
          {year.months.map((totals) => {
            const month = monthKey(totals.month)
            const isShown = month === tipLog.month.month
            const name = formatShortMonth(month, i18n.language)
            return (
              <tr key={month} className={cn(isShown && 'bg-primary/10')}>
                <td className="py-1">
                  {isOpenable(month) ? (
                    <button
                      type="button"
                      aria-current={isShown ? 'true' : undefined}
                      disabled={changes.isPending}
                      onClick={() => onMonthChange(month)}
                      className="rounded px-1 font-medium text-primary-dark hover:underline dark:text-primary"
                    >
                      {name}
                    </button>
                  ) : (
                    <span className="px-1 text-muted-foreground">{name}</span>
                  )}
                </td>
                {[totals.cash, totals.card, totals.total].map((amount, index) => (
                  <td
                    key={index}
                    className={cn(
                      'py-1 pl-2 text-right',
                      amount === '0.00' ? 'text-muted-foreground' : 'text-foreground'
                    )}
                  >
                    {formatAmount(amount)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
        <tfoot className="border-t border-border font-semibold text-foreground">
          <tr>
            <td className="px-1 pt-2">{t('tipLog.amount.total')}</td>
            <td className="pl-2 pt-2 text-right">{formatMoney(year.cash)}</td>
            <td className="pl-2 pt-2 text-right">{formatMoney(year.card)}</td>
            <td className="pl-2 pt-2 text-right">{formatMoney(year.total)}</td>
          </tr>
        </tfoot>
      </table>

      <TipYearRecord tipLog={tipLog} />

      <div className="mt-4 border-t border-border pt-4">
        {isLocked ? (
          canManageClients ? (
            <Button
              size="sm"
              variant="outline"
              disabled={changes.isPending}
              onClick={() => setIsConfirming(true)}
            >
              <LockOpen className="h-4 w-4" aria-hidden="true" />
              {t('tipLog.year.unlock', { year: year.year })}
            </Button>
          ) : (
            <p className="text-xs text-muted-foreground">{t('tipLog.year.unlockByManager')}</p>
          )
        ) : canLock ? (
          <Button
            size="sm"
            variant="outline"
            disabled={changes.isPending}
            onClick={() => setIsConfirming(true)}
          >
            <Lock className="h-4 w-4" aria-hidden="true" />
            {t('tipLog.year.lock', { year: year.year })}
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{t('tipLog.month.tooOld')}</p>
        )}
      </div>

      {isConfirming && (
        <TipConfirmModal
          title={t(isLocked ? 'tipLog.year.unlock' : 'tipLog.year.lock', { year: year.year })}
          confirmLabel={t(isLocked ? 'tipLog.year.unlock' : 'tipLog.year.lock', {
            year: year.year,
          })}
          isPending={changes.pendingKey === 'year'}
          onConfirm={changeLock}
          onClose={() => setIsConfirming(false)}
        >
          {t(isLocked ? 'tipLog.year.unlockText' : 'tipLog.year.lockText', { year: year.year })}
        </TipConfirmModal>
      )}
    </Card>
  )
}
