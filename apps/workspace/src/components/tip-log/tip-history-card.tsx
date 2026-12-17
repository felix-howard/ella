/** Who changed what in the shown month, and why */
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, History, Loader2 } from 'lucide-react'
import { formatShortDay } from '@ella/shared/tip-log'
import { Button, Card, cn } from '@ella/ui'
import type { TipHistoryItem, TipStaffLog } from '../../lib/tip-log-api'
import { TipDayValuesText } from './tip-day-values-text'
import { formatMoment, workplaceLabel } from './tip-log-labels'
import { useTipHistory } from './use-tip-log'

export function TipHistoryCard({ tipLog }: { tipLog: TipStaffLog }) {
  const { t } = useTranslation()
  const listId = useId()
  const [isOpen, setIsOpen] = useState(false)
  const { data, isError, refetch } = useTipHistory(tipLog.id, tipLog.month.month, isOpen)

  return (
    <Card className="p-0">
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={listId}
        onClick={() => setIsOpen(!isOpen)}
        className="flex w-full items-center gap-2.5 rounded-xl px-4 py-3.5 text-left text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5"
      >
        <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <span className="flex-1">{t('tipLog.history.title')}</span>
        <ChevronDown
          className={cn(
            'h-4 w-4 text-muted-foreground transition-transform',
            isOpen && 'rotate-180'
          )}
          aria-hidden="true"
        />
      </button>
      <div id={listId} hidden={!isOpen} className="border-t border-border text-sm">
        {isError ? (
          <div className="flex items-center gap-3 px-5 py-4">
            <p>{t('tipLog.history.loadFailed')}</p>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : !data ? (
          <Loader2
            className="mx-auto my-5 h-5 w-5 animate-spin text-muted-foreground"
            aria-hidden="true"
          />
        ) : data.items.length === 0 ? (
          <p className="px-5 py-5 text-muted-foreground">{t('tipLog.history.empty')}</p>
        ) : (
          <ul className="max-h-[480px] divide-y divide-border/60 overflow-y-auto">
            {data.items.map((item) => (
              <HistoryRow key={item.id} item={item} tipLog={tipLog} />
            ))}
            {data.hasMore && (
              <li className="px-5 py-3 text-xs text-muted-foreground">
                {t('tipLog.history.hasMore', { count: data.items.length })}
              </li>
            )}
          </ul>
        )}
      </div>
    </Card>
  )
}

function HistoryRow({ item, tipLog }: { item: TipHistoryItem; tipLog: TipStaffLog }) {
  const { t, i18n } = useTranslation()
  const { workplaces } = tipLog
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="font-medium text-foreground">
          {formatShortDay(item.date, i18n.language)}
          {workplaces.length > 1 && (
            <span className="font-normal text-muted-foreground">
              {' · '}
              {workplaceLabel(workplaces, item.workplaceId, t)}
            </span>
          )}
        </p>
        <p className="text-xs text-muted-foreground">
          {item.source === 'STAFF' && item.staffName
            ? t('tipLog.history.byStaff', { name: item.staffName })
            : t(`tipLog.source.${item.source}`)}
          {' · '}
          {formatMoment(item.changedAt, i18n.language)}
        </p>
      </div>
      <p className="mt-1 text-foreground">
        {item.before && (
          <>
            <span className="text-muted-foreground">
              <TipDayValuesText values={item.before} />
            </span>
            <span aria-label={t('tipLog.history.changedTo')}> → </span>
          </>
        )}
        {item.after ? <TipDayValuesText values={item.after} /> : t('tipLog.history.deleted')}
      </p>
      {item.reason && (
        <p className="mt-1 break-words text-xs text-muted-foreground">
          {t('tipLog.history.reason', { reason: item.reason })}
        </p>
      )}
    </li>
  )
}
