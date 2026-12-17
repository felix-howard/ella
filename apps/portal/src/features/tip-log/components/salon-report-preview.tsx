/** Everything the PDF says, and the button that hands it to another app */
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Download, Loader2, Share2 } from 'lucide-react'
import { formatDay, formatMoney } from '@ella/shared/tip-log'
import { useReportSharing } from '../hooks/use-report-sharing'
import type { TipPageState } from '../hooks/use-tip-page'
import { isYearReport } from '../lib/salon-reports'
import type { TipReport } from '../lib/tip-api'
import { TipButton, TipNotice } from './tip-button'

interface SalonReportPreviewProps {
  token: string
  page: TipPageState
  report: TipReport
  displayName: string
  salonName: string
  periodName: string
}

export function SalonReportPreview({
  token,
  page,
  report,
  displayName,
  salonName,
  periodName,
}: SalonReportPreviewProps) {
  const { t, i18n } = useTranslation()
  const sharing = useReportSharing(token, report, page)
  const { notice, recordAgain } = sharing
  const headingRef = useRef<HTMLHeadingElement>(null)
  const focusHeading = () => headingRef.current?.focus({ preventScroll: true })
  // The button that opened this is gone
  useEffect(focusHeading, [])
  /** For buttons that disappear when they are used */
  const leaveFor = (action: () => void) => () => {
    focusHeading()
    action()
  }
  const isYear = isYearReport(report)
  const facts = [
    { label: t('tips.report.name'), value: displayName },
    { label: t('tips.report.salon'), value: salonName },
    { label: t('tips.report.period'), value: periodName },
  ]
  const columns = [
    { key: 'own', label: t(isYear ? 'tips.report.year' : 'tips.report.month'), totals: report },
    ...(isYear
      ? []
      : [{ key: 'year', label: t('tips.report.yearToDate'), totals: report.yearToDate }]),
  ]
  const lines = [
    { key: 'cash', label: t('tips.cash') },
    { key: 'card', label: t('tips.card') },
    { key: 'total', label: t('tips.totalColumn') },
  ] as const

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="rounded-xl border border-slate-300 p-4">
        <h3 ref={headingRef} tabIndex={-1} className="text-base font-bold outline-none">
          {t('tips.report.content')}
        </h3>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-base">
          {facts.map(({ label, value }) => (
            <div key={label} className="contents">
              <dt className="text-slate-600">{label}</dt>
              <dd className="font-semibold [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        {!report.isOver && (
          <p className="mt-2 text-base text-slate-700">
            {t('tips.report.running', { day: formatDay(report.through, i18n.language) })}
          </p>
        )}
        {/* Scrolls on its own when the text is enlarged; the page never moves sideways */}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-sm tabular-nums min-[375px]:text-base">
            <thead>
              <tr className="border-b-2 border-slate-300 align-bottom text-sm text-slate-700">
                <td />
                {columns.map(({ key, label }) => (
                  <th key={key} scope="col" className="py-1 pl-2 text-right font-semibold">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map(({ key, label }) => (
                <tr
                  key={key}
                  className={`border-b border-slate-200 last:border-b-0 ${key === 'total' ? 'font-bold' : 'font-normal'}`}
                >
                  <th scope="row" className="py-2 text-left [font-weight:inherit]">
                    {label}
                  </th>
                  {columns.map((column) => (
                    <td key={column.key} className="py-2 pl-2 text-right">
                      {formatMoney(column.totals[key])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div role="status" className="empty:hidden">
        {notice === 'closed' && <TipNotice tone="info">{t('tips.report.closed')}</TipNotice>}
      </div>
      {notice === 'notDownloaded' && (
        <TipNotice tone="error">{t('tips.error.reportNotDownloaded')}</TipNotice>
      )}
      {notice === 'changed' && <TipNotice tone="error">{t('tips.error.reportChanged')}</TipNotice>}
      {recordAgain && (
        <TipNotice tone="error">
          <p>{t('tips.error.reportNotRecorded')}</p>
          <TipButton
            className="mt-3 w-full"
            isBusy={sharing.isBusy}
            onClick={leaveFor(recordAgain)}
          >
            {t('tips.report.recordAgain')}
          </TipButton>
        </TipNotice>
      )}

      {sharing.isPreparing ? (
        <TipButton className="w-full" isBusy>
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          {t('tips.report.preparing')}
        </TipButton>
      ) : sharing.hasNoPdf ? (
        <TipNotice tone="error">
          <p>{t('tips.error.reportNotMade')}</p>
          <TipButton className="mt-3 w-full" onClick={leaveFor(sharing.prepareAgain)}>
            {t('common.tryAgain')}
          </TipButton>
        </TipNotice>
      ) : sharing.share ? (
        <TipButton className="w-full" isBusy={sharing.isBusy} onClick={sharing.share}>
          <Share2 className="h-5 w-5" aria-hidden="true" />
          {t('tips.report.share')}
        </TipButton>
      ) : (
        <div>
          <p className="mb-3 text-base text-slate-700">{t('tips.report.downloadHint')}</p>
          <TipButton className="w-full" isBusy={sharing.isBusy} onClick={sharing.download}>
            <Download className="h-5 w-5" aria-hidden="true" />
            {t('tips.report.download')}
          </TipButton>
        </div>
      )}
    </div>
  )
}
