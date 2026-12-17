/** The Tips tab of a client: the tip log, or the form that sets one up */
import { useTranslation } from 'react-i18next'
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@ella/ui'
import type { TipStaffLog } from '../../lib/tip-log-api'
import { TipHistoryCard } from './tip-history-card'
import { TipLogOverviewCard } from './tip-log-overview-card'
import { TipLogSetupForm } from './tip-log-setup-form'
import { TipMonthCard } from './tip-month-card'
import { TipReportsCard } from './tip-reports-card'
import { TipWorkplacesCard } from './tip-workplaces-card'
import { TipYearCard } from './tip-year-card'
import { useTipLog, useTipLogChanges } from './use-tip-log'

export function TipLogTab({ clientId }: { clientId: string }) {
  const { t } = useTranslation()
  const { query, setMonth, store } = useTipLog(clientId)
  const { data, isError, isFetching, isPlaceholderData, refetch } = query

  if (!data) {
    if (!isError) {
      return (
        <div className="flex justify-center p-10" role="status" aria-label={t('common.loading')}>
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      )
    }
    return (
      <div className="flex flex-col items-center gap-4 p-10 text-center">
        <AlertCircle className="h-10 w-10 text-destructive" aria-hidden="true" />
        <p className="text-sm text-foreground">{t('tipLog.loadFailed')}</p>
        <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {t('common.retry')}
        </Button>
      </div>
    )
  }
  if (!data.tipLog) {
    // Starts over when the client record was edited
    const key = `${data.setup.displayName}|${data.setup.phone}`
    return (
      <TipLogSetupForm
        key={key}
        clientId={clientId}
        setup={data.setup}
        onDone={store}
        onFailed={() => void refetch()}
      />
    )
  }
  return (
    <TipLogDetails
      tipLog={data.tipLog}
      isLoadingMonth={isPlaceholderData}
      onMonthChange={setMonth}
      store={store}
    />
  )
}

interface TipLogDetailsProps {
  tipLog: TipStaffLog
  isLoadingMonth: boolean
  onMonthChange: (month: string) => void
  store: (tipLog: TipStaffLog) => Promise<void>
}

function TipLogDetails({ tipLog, isLoadingMonth, onMonthChange, store }: TipLogDetailsProps) {
  const changes = useTipLogChanges(tipLog, store)
  return (
    <div className="space-y-4">
      <TipLogOverviewCard tipLog={tipLog} changes={changes} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(300px,1fr)]">
        <div className="min-w-0 space-y-4">
          <TipMonthCard
            tipLog={tipLog}
            changes={changes}
            isLoading={isLoadingMonth}
            onMonthChange={onMonthChange}
          />
          <TipHistoryCard tipLog={tipLog} />
        </div>
        <div className="min-w-0 space-y-4">
          <TipYearCard tipLog={tipLog} changes={changes} onMonthChange={onMonthChange} />
          <TipReportsCard tipLog={tipLog} />
          <TipWorkplacesCard tipLog={tipLog} changes={changes} />
        </div>
      </div>
    </div>
  )
}
