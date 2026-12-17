/**
 * Which reports a tech can give to a salon, with their numbers, and which of them
 * the salon still needs. Pure functions: the service loads what they work on.
 *
 * One salon never sees the numbers of another: everything here is per workplace.
 */
import { createHash } from 'node:crypto'
import { Prisma } from '@ella/db'
import { localToday, monthOf, monthRange, textToday, yearOf, type WorkDate } from './tip-dates'
import type { TipTotals } from './tip-totals'

/** A month written YYYY-MM, or a whole year written YYYY */
export type TipReportPeriodKey = string

/** The tips of one salon in one month, added up by the database */
export interface TipReportMonth {
  workplaceId: string
  /** YYYY-MM */
  month: string
  cash: Prisma.Decimal
  card: Prisma.Decimal
  /** Changes with every day behind the sums */
  entriesHash: string
}

/** The last time one period was opened to share */
export interface TipReportShare {
  workplaceId: string
  period: TipReportPeriodKey
  entriesHash: string
  sharedAt: Date
}

export type TipReportStatus =
  | 'NOT_SHARED'
  /** Opened to share with the numbers of now. Nobody knows whether the salon got it. */
  | 'SHARED'
  /** Tips were changed afterwards, so the salon has old numbers */
  | 'CHANGED'

export interface TipReport {
  workplaceId: string
  period: TipReportPeriodKey
  /** The last day the report can contain: its end, or today while it is not over */
  through: WorkDate
  isOver: boolean
  totals: TipTotals
  /** From January 1 to the end of the period */
  yearToDate: TipTotals
  entriesHash: string
  status: TipReportStatus
  /** Day of the tech on which it was last opened to share */
  sharedOn: WorkDate | null
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
/** A month without tips */
const NO_ENTRIES_HASH = sha256('')

export const isYearPeriod = (period: TipReportPeriodKey) => period.length === 4

export function sumTipMonths(months: Pick<TipReportMonth, 'cash' | 'card'>[]): TipTotals {
  let cash = new Prisma.Decimal(0)
  let card = new Prisma.Decimal(0)
  for (const month of months) {
    cash = cash.plus(month.cash)
    card = card.plus(month.card)
  }
  return { cash, card, total: cash.plus(card) }
}

const hashOfYear = (months: TipReportMonth[]) =>
  sha256(
    months
      .map(({ month, entriesHash }) => `${month} ${entriesHash}`)
      .sort()
      .join(';')
  )

/**
 * What the salon got last decides. After a change in a year that was shared as a whole,
 * all its months need another report: which of them changed is not known.
 */
function findLastShare(sources: { share: TipReportShare | undefined; hash: string }[]) {
  const shared = sources.flatMap(({ share, hash }) =>
    share ? [{ sharedAt: share.sharedAt, isCurrent: share.entriesHash === hash }] : []
  )
  return shared.sort((a, b) => b.sharedAt.getTime() - a.sharedAt.getTime())[0]
}

/**
 * Every month with tips and every finished year, latest first. A period that was
 * shared stays even when its tips were all removed: the salon has to hear about it.
 */
export function buildTipReports(
  months: TipReportMonth[],
  shares: TipReportShare[],
  { timezone, now }: { timezone: string; now: Date }
): TipReport[] {
  const today = localToday(now, timezone)
  // Until 4 AM the tech is still writing down the day, month and year before
  const logDate = textToday(now, timezone)

  const reportsOfSalon = (workplaceId: string): TipReport[] => {
    const ownMonths = months.filter((month) => month.workplaceId === workplaceId)
    const ownShares = shares.filter((share) => share.workplaceId === workplaceId)
    const shareOf = (key: TipReportPeriodKey) => ownShares.find(({ period }) => period === key)
    const monthsOfYear = (year: string) => ownMonths.filter(({ month }) => month.startsWith(year))

    const describe = (
      period: TipReportPeriodKey,
      end: WorkDate,
      isOver: boolean,
      ownTips: TipReportMonth[],
      entriesHash: string,
      lastShare: ReturnType<typeof findLastShare> | undefined
    ): TipReport => ({
      workplaceId,
      period,
      through: end < today ? end : today,
      isOver,
      totals: sumTipMonths(ownTips),
      yearToDate: sumTipMonths(
        monthsOfYear(period.slice(0, 4)).filter(({ month }) => month <= end.slice(0, 7))
      ),
      entriesHash,
      status: !lastShare ? 'NOT_SHARED' : lastShare.isCurrent ? 'SHARED' : 'CHANGED',
      sharedOn: lastShare ? localToday(lastShare.sharedAt, timezone) : null,
    })

    const reportOfMonth = (period: string): TipReport => {
      const ownTips = ownMonths.filter(({ month }) => month === period)
      const entriesHash = ownTips[0]?.entriesHash ?? NO_ENTRIES_HASH
      const year = period.slice(0, 4)
      return describe(
        period,
        monthRange(yearOf(period), monthOf(period)).to,
        period < logDate.slice(0, 7),
        ownTips,
        entriesHash,
        findLastShare([
          { share: shareOf(period), hash: entriesHash },
          // The report of the whole year contains this month
          { share: shareOf(year), hash: hashOfYear(monthsOfYear(year)) },
        ])
      )
    }
    const reportOfYear = (period: string): TipReport => {
      const ownTips = monthsOfYear(period)
      const entriesHash = hashOfYear(ownTips)
      return describe(
        period,
        `${period}-12-31`,
        true,
        ownTips,
        entriesHash,
        findLastShare([{ share: shareOf(period), hash: entriesHash }])
      )
    }

    const known = [...ownMonths.map(({ month }) => month), ...ownShares.map((x) => x.period)]
    const monthKeys = new Set(known.filter((period) => !isYearPeriod(period)))
    const yearKeys = new Set(known.map((period) => period.slice(0, 4)))
    return [
      ...[...monthKeys].map(reportOfMonth),
      ...[...yearKeys].filter((year) => Number(year) < yearOf(logDate)).map(reportOfYear),
    ]
  }

  const workplaceIds = new Set([...months, ...shares].map(({ workplaceId }) => workplaceId))
  return [...workplaceIds]
    .flatMap(reportsOfSalon)
    .sort((a, b) => b.through.localeCompare(a.through) || b.period.localeCompare(a.period))
}

export interface TipReportSummary {
  /** Latest month that was opened to share, for any salon */
  lastSharedMonth: string | null
  /** Finished months some salon was not given, or only with old numbers; latest first */
  openMonths: string[]
}

export function summarizeTipReports(reports: TipReport[]): TipReportSummary {
  // Latest first, like the reports
  const months = reports.filter(({ period }) => !isYearPeriod(period))
  const open = months.filter(({ isOver, status }) => isOver && status !== 'SHARED')
  return {
    lastSharedMonth: months.find(({ sharedOn }) => sharedOn)?.period ?? null,
    openMonths: [...new Set(open.map(({ period }) => period))],
  }
}
