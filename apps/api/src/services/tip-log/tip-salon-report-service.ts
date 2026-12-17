/**
 * The reports a tech gives to a salon, so that the salon can put the tips on the 1099.
 *
 * Ella never contacts the salon. What is stored is that the tech opened a report to
 * share it, with the numbers it had; nobody knows whether the salon received it.
 */
import { createHash } from 'node:crypto'
import { Prisma, type TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import { localToday, yearOf } from './tip-dates'
import { tipFileName } from './tip-file-name'
import { renderTipReportPdf } from './tip-report-pdf'
import {
  buildTipReports,
  isYearPeriod,
  type TipReport,
  type TipReportMonth,
  type TipReportPeriodKey,
  type TipReportShare,
} from './tip-report-periods'

type OfLog<T> = T & { tipLogId: string }

/** Reports cover the years the tech can still change: this one and the last */
export const firstReportYear = (log: Pick<TipLog, 'timezone'>, now: Date) =>
  yearOf(localToday(now, log.timezone)) - 1

/**
 * Tips of each salon by month, and the last time each report was shared. Always two
 * queries, for any number of logs. Days without tips are left out: they change no number.
 */
export async function loadReportSources(
  organizationId: string,
  tipLogIds: string[],
  firstYear: number
): Promise<{ months: OfLog<TipReportMonth>[]; shares: OfLog<TipReportShare>[] }> {
  if (tipLogIds.length === 0) return { months: [], shares: [] }
  const ids = Prisma.join(tipLogIds)
  // Dates go in as text: a JS date would move by a day where the database is west of UTC
  const [months, shares] = await Promise.all([
    prisma.$queryRaw<OfLog<TipReportMonth>[]>`
      SELECT "tipLogId", "workplaceId", to_char("workDate", 'YYYY-MM') AS "month",
        SUM("cashAmount") AS "cash", SUM("cardAmount") AS "card",
        encode(sha256(convert_to(string_agg(
          concat_ws(' ', to_char("workDate", 'YYYY-MM-DD'), "cashAmount", "cardAmount"),
          ';' ORDER BY "workDate"
        ), 'UTF8')), 'hex') AS "entriesHash"
      FROM "TipEntry"
      WHERE "organizationId" = ${organizationId}
        AND "tipLogId" IN (${ids})
        AND "workDate" >= ${`${firstYear}-01-01`}::date
        AND ("cashAmount" > 0 OR "cardAmount" > 0)
      GROUP BY 1, 2, 3
    `,
    prisma.$queryRaw<OfLog<TipReportShare>[]>`
      SELECT DISTINCT ON (r."workplaceId", r."period", r."year", r."month")
        r."tipLogId", r."workplaceId", r."entriesHash", r."sharedAt",
        concat_ws('-', r."year", lpad(r."month"::text, 2, '0')) AS "period"
      FROM "TipSalonReport" r
      WHERE r."organizationId" = ${organizationId}
        AND r."tipLogId" IN (${ids})
        AND r."year" >= ${firstYear}
      ORDER BY r."workplaceId", r."period", r."year", r."month", r."sharedAt" DESC, r."id" DESC
    `,
  ])
  return { months, shares }
}

/** Latest first */
export async function loadTipReports(log: TipLog, now: Date = new Date()): Promise<TipReport[]> {
  const { months, shares } = await loadReportSources(
    log.organizationId,
    [log.id],
    firstReportYear(log, now)
  )
  return buildTipReports(months, shares, { timezone: log.timezone, now })
}

/**
 * Names exactly what a report says. A report is only made, or marked as shared, in the
 * version that is on screen.
 */
export function tipReportVersion(
  report: TipReport,
  { displayName }: Pick<TipLog, 'displayName'>,
  workplaceName: string | null
): string {
  const { period, through, entriesHash, yearToDate } = report
  const content = [
    displayName,
    workplaceName,
    period,
    through,
    entriesHash,
    yearToDate.cash.toFixed(2),
    yearToDate.card.toFixed(2),
  ]
  return createHash('sha256').update(JSON.stringify(content)).digest('hex')
}

export interface TipReportTarget {
  workplaceId: string
  period: TipReportPeriodKey
}

export type TipReportResult =
  | { status: 'OK'; report: TipReport; workplaceName: string; version: string }
  /** No salon of this log, or nothing to report for this period */
  | { status: 'NOT_FOUND' }
  | { status: 'SALON_NAME_MISSING' }

/** One report of one salon of this log */
export async function findTipReport(
  log: TipLog,
  { workplaceId, period }: TipReportTarget,
  now: Date = new Date()
): Promise<TipReportResult> {
  const [workplace, reports] = await Promise.all([
    prisma.tipWorkplace.findFirst({
      where: { id: workplaceId, tipLogId: log.id },
      select: { name: true },
    }),
    loadTipReports(log, now),
  ])
  const report = reports.find((item) => item.workplaceId === workplaceId && item.period === period)
  if (!workplace || !report) return { status: 'NOT_FOUND' }
  const { name } = workplace
  // A report has to say for whom it is
  if (!name) return { status: 'SALON_NAME_MISSING' }
  return { status: 'OK', report, workplaceName: name, version: tipReportVersion(report, log, name) }
}

/** "tip-report-2027-01-lan-nguyen.pdf" */
export const tipReportFileName = (displayName: string, period: TipReportPeriodKey): string =>
  `${tipFileName(`tip-report-${period}`, displayName)}.pdf`

export type TipReportFile =
  | { status: 'OK'; pdf: Buffer; fileName: string }
  | { status: 'CHANGED' | 'NOT_FOUND' | 'SALON_NAME_MISSING' }

/** With `version` only the report that is on screen is made, otherwise the one of now */
export async function makeTipReportFile(
  log: TipLog,
  { version, ...target }: TipReportTarget & { version?: string },
  now: Date = new Date()
): Promise<TipReportFile> {
  const found = await findTipReport(log, target, now)
  if (found.status !== 'OK') return { status: found.status }
  if (version !== undefined && version !== found.version) return { status: 'CHANGED' }
  const pdf = await renderTipReportPdf({
    displayName: log.displayName,
    workplaceName: found.workplaceName,
    report: found.report,
    madeOn: localToday(now, log.timezone),
  })
  return { status: 'OK', pdf, fileName: tipReportFileName(log.displayName, target.period) }
}

/**
 * Remembers that the tech opened a report to share. Sharing again adds a row.
 * CHANGED: the tips are no longer those of the report that was shared, so it does
 * not count and has to be shared again.
 */
export async function recordTipReportShare(
  log: TipLog,
  target: TipReportTarget & { version: string },
  now: Date = new Date()
): Promise<{ status: 'RECORDED' | 'CHANGED' | 'NOT_FOUND' | 'SALON_NAME_MISSING' }> {
  const found = await findTipReport(log, target, now)
  if (found.status !== 'OK') return { status: found.status }
  if (found.version !== target.version) return { status: 'CHANGED' }
  const { period, totals, entriesHash } = found.report
  const isYear = isYearPeriod(period)
  await prisma.tipSalonReport.create({
    data: {
      organizationId: log.organizationId,
      tipLogId: log.id,
      workplaceId: target.workplaceId,
      period: isYear ? 'YEAR' : 'MONTH',
      year: Number(period.slice(0, 4)),
      month: isYear ? null : Number(period.slice(5)),
      cashAmount: totals.cash,
      cardAmount: totals.card,
      entriesHash,
      sharedAt: now,
    },
  })
  return { status: 'RECORDED' }
}
