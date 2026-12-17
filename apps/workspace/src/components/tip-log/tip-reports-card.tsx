/** What the tech shared with the salons in the shown year, and the same PDFs for staff */
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { Download, Loader2, Send } from 'lucide-react'
import { formatMoney, formatMonth, formatShortDay, yearOfDate } from '@ella/shared/tip-log'
import { Button, Card, cn } from '@ella/ui'
import { tipLogApi, type TipSalonReport, type TipStaffLog } from '../../lib/tip-log-api'
import { toast } from '../../stores/toast-store'
import { tipLogErrorText } from './tip-log-errors'
import { workplaceLabel } from './tip-log-labels'

const keyOf = ({ workplaceId, period }: TipSalonReport) => `${workplaceId} ${period}`

function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function TipReportsCard({ tipLog }: { tipLog: TipStaffLog }) {
  const { t, i18n } = useTranslation()
  const { language } = i18n
  const { workplaces, salonReports } = tipLog
  const shownYear = String(tipLog.year.year)
  const reports = tipLog.reports.filter(({ period }) => period.startsWith(shownYear))
  const hasSeveralSalons = workplaces.length > 1
  const hasUnnamed = reports.some(
    ({ workplaceId }) => !workplaces.find(({ id }) => id === workplaceId)?.name
  )

  const download = useMutation({
    mutationFn: async (report: TipSalonReport) =>
      saveFile(await tipLogApi.reportPdf(tipLog.id, report), report.fileName),
    onError: (error) => toast.error(tipLogErrorText(error)),
  })

  const periodName = (period: string) =>
    period.length === 4
      ? t('tipLog.reports.wholeYear', { year: period })
      : formatMonth(period, language)
  const day = (date: string) => formatShortDay(date, language, yearOfDate(tipLog.today))
  const statusText = ({ status, isOver, sharedOn }: TipSalonReport) => {
    if (sharedOn) return t(`tipLog.reports.status.${status}`, { date: day(sharedOn) })
    return t(isOver ? 'tipLog.reports.status.NOT_SHARED' : 'tipLog.reports.status.running')
  }

  return (
    <Card className="p-4 sm:p-5">
      <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
        <Send className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        {t('tipLog.reports.title')}
      </h3>
      <p className="mt-1 text-xs text-muted-foreground">{t('tipLog.reports.hint')}</p>
      <dl className="mt-3 space-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{t('tipLog.reports.lastShared')}</dt>
          <dd className="text-foreground">
            {salonReports.lastSharedMonth
              ? formatMonth(salonReports.lastSharedMonth, language)
              : t('tipLog.reports.none')}
          </dd>
        </div>
        {salonReports.openMonths.length > 0 && (
          <div>
            <dt className="text-xs text-muted-foreground">{t('tipLog.reports.open')}</dt>
            <dd className="text-amber-700 dark:text-amber-400">
              {salonReports.openMonths.map((month) => formatMonth(month, language)).join(', ')}
            </dd>
          </div>
        )}
      </dl>
      {reports.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {tipLog.year.year < yearOfDate(tipLog.today) - 1
            ? t('tipLog.reports.tooOld')
            : t('tipLog.reports.empty', { year: shownYear })}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-border/60 border-t border-border/60">
          {reports.map((report) => {
            const salon = workplaceLabel(workplaces, report.workplaceId, t)
            const period = periodName(report.period)
            const isNamed = Boolean(workplaces.find(({ id }) => id === report.workplaceId)?.name)
            const isLoading = download.isPending && keyOf(download.variables) === keyOf(report)
            return (
              <li key={keyOf(report)} className="flex items-center gap-2 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap justify-between gap-x-2 text-foreground">
                    <span className="font-medium">{period}</span>
                    <span className="tabular-nums">{formatMoney(report.total)}</span>
                  </p>
                  {hasSeveralSalons && (
                    <p className="break-words text-xs text-muted-foreground">{salon}</p>
                  )}
                  <p
                    className={cn(
                      'text-xs',
                      report.isOver && report.status !== 'SHARED'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-muted-foreground'
                    )}
                  >
                    {statusText(report)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  aria-label={t('tipLog.reports.download', { period, salon })}
                  disabled={!isNamed || download.isPending}
                  onClick={() => download.mutate(report)}
                >
                  {isLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                </Button>
              </li>
            )
          })}
        </ul>
      )}
      {hasUnnamed && (
        <p className="mt-2 text-xs text-muted-foreground">{t('tipLog.reports.nameFirst')}</p>
      )}
    </Card>
  )
}
