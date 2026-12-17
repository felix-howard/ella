/**
 * The report for a salon: choose the month, look at it, share it. Ella cannot know
 * whether the salon received it, so nothing here may say "sent".
 */
import { useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { formatMonth, formatShortDay, yearOfDate } from '@ella/shared/tip-log'
import type { TipPageState } from '../hooks/use-tip-page'
import {
  countOpenMonths,
  findReport,
  isYearReport,
  nextReport,
  type ReportChoice,
} from '../lib/salon-reports'
import type { TipPageData, TipReport } from '../lib/tip-api'
import { SalonNameForm } from './salon-name-form'
import { SalonReportPreview } from './salon-report-preview'
import { TipButton, TipCard, TipNotice } from './tip-button'

export const REPORT_SECTION_ID = 'tip-report'
/** End of the link in the text about last month */
export const REPORT_LINK_HASH = '#r'

interface SelectFieldProps {
  label: string
  value: string
  onChange: (value: string) => void
  children: ReactNode
}

function SelectField({ label, value, onChange, children }: SelectFieldProps) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-base font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={({ target }) => onChange(target.value)}
        className="min-h-12 w-full rounded-xl border-2 border-slate-500 bg-white px-3 text-base font-semibold text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-700"
      >
        {children}
      </select>
    </div>
  )
}

interface SalonReportSectionProps {
  token: string
  data: TipPageData
  page: TipPageState
}

export function SalonReportSection({ token, data, page }: SalonReportSectionProps) {
  const { t, i18n } = useTranslation()
  const [choice, setChoice] = useState<ReportChoice | null>(null)
  const [isPreviewOpen, setIsPreviewOpen] = useState(false)
  /** The form for the name disappears once it is saved: the next button takes the focus */
  const [isNaming, setIsNaming] = useState(false)
  const { reports, workplaces } = data
  const report = findReport(reports, choice)
  // Nothing to report before the first tips
  if (!report) return null

  const salons = workplaces.filter(({ id }) => reports.some((item) => item.workplaceId === id))
  const numberOf = (id: string) => workplaces.findIndex((salon) => salon.id === id) + 1
  const salonName = (id: string) =>
    workplaces.find((salon) => salon.id === id)?.name ||
    t('tips.unnamedSalon', { number: numberOf(id) })
  const periodName = (item: TipReport) =>
    isYearReport(item)
      ? t('tips.report.wholeYear', { year: item.period })
      : formatMonth(item.period, i18n.language)
  const hasName = Boolean(workplaces.find(({ id }) => id === report.workplaceId)?.name)
  const openMonths = countOpenMonths(reports)

  const choose = (next: ReportChoice) => {
    setChoice(next)
    setIsPreviewOpen(false)
    setIsNaming(false)
  }

  return (
    <TipCard id={REPORT_SECTION_ID} title={t('tips.report.title')}>
      <p className="text-base leading-relaxed text-slate-700">{t('tips.report.intro')}</p>
      {openMonths > 0 && (
        <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-base font-medium text-amber-950">
          {t('tips.report.open', { count: openMonths })}
        </p>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4">
        {salons.length > 1 && (
          <SelectField
            label={t('tips.report.salon')}
            value={report.workplaceId}
            onChange={(workplaceId) => {
              const next = nextReport(reports.filter((item) => item.workplaceId === workplaceId))
              if (next) choose(next)
            }}
          >
            {salons.map(({ id }) => (
              <option key={id} value={id}>
                {salonName(id)}
              </option>
            ))}
          </SelectField>
        )}
        <SelectField
          label={t('tips.report.period')}
          value={report.period}
          onChange={(period) => choose({ workplaceId: report.workplaceId, period })}
        >
          {reports
            .filter(({ workplaceId }) => workplaceId === report.workplaceId)
            .map((item) => (
              <option key={item.period} value={item.period}>
                {t(`tips.report.option.${item.status}`, { period: periodName(item) })}
              </option>
            ))}
        </SelectField>

        <div aria-live="polite">
          <TipNotice tone={report.status === 'CHANGED' ? 'warning' : 'info'}>
            {t(`tips.report.status.${report.status}`, {
              date:
                report.sharedOn &&
                formatShortDay(report.sharedOn, i18n.language, yearOfDate(data.today)),
            })}
          </TipNotice>
        </div>

        {!hasName ? (
          <SalonNameForm
            key={report.workplaceId}
            onSave={(name) => {
              setIsNaming(true)
              return page.nameWorkplace(report.workplaceId, name)
            }}
          />
        ) : isPreviewOpen ? (
          <SalonReportPreview
            // Notices belong to one report; new numbers keep them
            key={`${report.workplaceId} ${report.period}`}
            token={token}
            page={page}
            report={report}
            displayName={data.displayName}
            salonName={salonName(report.workplaceId)}
            periodName={periodName(report)}
          />
        ) : (
          <TipButton
            className="w-full"
            autoFocus={isNaming}
            onClick={() => {
              // From now on this one, also when it stops being the next to share
              setChoice(report)
              setIsPreviewOpen(true)
            }}
          >
            {t('tips.report.preview')}
          </TipButton>
        )}
      </div>
    </TipCard>
  )
}
