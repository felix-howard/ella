/** Choosing among the reports for the salons. They come latest first. */
import type { TipReport } from './tip-api'

export interface ReportChoice {
  workplaceId: string
  period: string
}

export const isYearReport = ({ period }: ReportChoice) => period.length === 4

const isOpenMonth = (report: TipReport) =>
  !isYearReport(report) && report.isOver && report.status !== 'SHARED'

/** Finished months some salon still has to get; a month counts once, whatever the salons */
export const countOpenMonths = (reports: TipReport[]) =>
  new Set(reports.filter(isOpenMonth).map(({ period }) => period)).size

/**
 * What the tech most likely wants to share now. After a change in a year that was shared
 * as a whole, that one report puts all its months right.
 */
export const nextReport = (reports: TipReport[]): TipReport | undefined =>
  reports.find((report) => isYearReport(report) && report.status === 'CHANGED') ??
  reports.find(isOpenMonth) ??
  reports[0]

/** The chosen report, or the closest one when it does not exist (any more) */
export function findReport(
  reports: TipReport[],
  choice: ReportChoice | null
): TipReport | undefined {
  if (!choice) return nextReport(reports)
  const ofSalon = reports.filter(({ workplaceId }) => workplaceId === choice.workplaceId)
  return (
    ofSalon.find(({ period }) => period === choice.period) ??
    nextReport(ofSalon) ??
    nextReport(reports)
  )
}
