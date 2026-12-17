/**
 * Everything the tech's personal page shows, in one read: the day to log now,
 * one month with its missing days, the year, and the settings.
 *
 * Anyone holding the link sees this. Never add phone, email, client or case data.
 */
import type { Language, TipEntry, TipLog } from '@ella/db'
import { prisma } from '../../lib/db'
import {
  addDays,
  localToday,
  monthOf,
  monthRange,
  textToday,
  workDateFromDb,
  workDateToDb,
  yearOf,
  type WorkDate,
} from './tip-dates'
import { toSnapshot, type TipEntrySnapshot } from './tip-entry-values'
import {
  firstReportYear,
  loadReportSources,
  tipReportFileName,
  tipReportVersion,
} from './tip-salon-report-service'
import {
  buildTipReports,
  type TipReport,
  type TipReportPeriodKey,
  type TipReportStatus,
} from './tip-report-periods'
import { missingDays, monthTotals, trackedFrom, yearTotals, type TipTotals } from './tip-totals'
import { pageSignatures, type TipPageSignature } from './tip-year-signature'

/** A month written YYYY-MM */
export type TipMonth = string

export type TipReminderState =
  /** The phone said STOP: only START from that phone brings texts back */
  'STOPPED' | 'NOT_ACCEPTED' | 'PAUSED_BY_OFFICE' | 'OFF' | 'ON'

export interface MoneyTotals {
  cash: string
  card: string
  total: string
}

export interface TipPageEntry extends TipEntrySnapshot {
  date: WorkDate
  workplaceId: string
  total: string
}

/** A report for one salon, with everything it says */
export interface TipPageReport extends MoneyTotals {
  workplaceId: string
  /** YYYY-MM, or YYYY for a finished year */
  period: TipReportPeriodKey
  isOver: boolean
  /** Last day in it: today while the month is still running */
  through: WorkDate
  yearToDate: MoneyTotals
  status: TipReportStatus
  /** Last day it was opened to share; the salon may not have received it */
  sharedOn: WorkDate | null
  /** Sent back when the report is made or shared, so that it is the one on screen */
  version: string
  fileName: string
}

export interface TipPageView {
  displayName: string
  language: Language
  reminders: { state: TipReminderState; time: string }
  /** The calendar date for the tech now */
  today: WorkDate
  /** The day to log now: until 4 AM still the evening before, the same as for texts */
  logDate: WorkDate
  /** Months that can be opened */
  firstMonth: TipMonth
  lastMonth: TipMonth
  /** Years closed by the office; nothing in them can be changed */
  lockedYears: number[]
  /** Salons the tech works at, then former ones */
  workplaces: { id: string; name: string | null; isActive: boolean }[]
  /** Entries of `month` and of `logDate` */
  entries: TipPageEntry[]
  month: MoneyTotals & { month: TipMonth; missingDays: WorkDate[] }
  year: MoneyTotals & { year: number; months: (MoneyTotals & { month: number })[] }
  /** For the salons, of this year and last year, latest first */
  reports: TipPageReport[]
  /** This year and last year as far as there are tips to sign, latest first */
  signatures: TipPageSignature[]
}

const monthKey = (date: WorkDate): TipMonth => date.slice(0, 7)
export const moneyStrings = ({ cash, card, total }: TipTotals): MoneyTotals => ({
  cash: cash.toFixed(2),
  card: card.toFixed(2),
  total: total.toFixed(2),
})

export function reminderState(
  log: Pick<TipLog, 'optedOutAt' | 'consentAt' | 'status' | 'reminderEnabled'>
): TipReminderState {
  if (log.optedOutAt) return 'STOPPED'
  if (!log.consentAt) return 'NOT_ACCEPTED'
  if (log.status === 'PAUSED') return 'PAUSED_BY_OFFICE'
  return log.reminderEnabled ? 'ON' : 'OFF'
}

/** The log behind a personal link; null for unknown and replaced links and closed offices */
export async function findTipLogByToken(accessToken: string): Promise<TipLog | null> {
  try {
    return await prisma.tipLog.findFirst({
      where: { accessToken, organization: { isActive: true } },
    })
  } catch (error) {
    // The original error can quote the link, and errors are logged
    throw new Error(`Tip log lookup failed: ${error instanceof Error ? error.name : 'unknown'}`)
  }
}

export type TipPageResult =
  /** Besides `view`: what is behind it, for staff only */
  | {
      status: 'OK'
      view: TipPageView
      shownRows: TipEntry[]
      reports: TipReport[]
      hasDaysInYear: boolean
    }
  | { status: 'INVALID_MONTH' }

/**
 * `month` defaults to the month of the day to log now. `earliestMonth` opens older
 * months for reading; by default only those that can still be changed are shown.
 */
export async function loadTipPage(
  log: TipLog,
  month?: TipMonth,
  now: Date = new Date(),
  earliestMonth?: TipMonth
): Promise<TipPageResult> {
  const { organizationId, id: tipLogId, timezone } = log
  const today = localToday(now, timezone)
  const logDate = textToday(now, timezone)
  // The same limits as for saving a day
  const firstEditableMonth = `${yearOf(today) - 1}-01`
  const firstMonth =
    earliestMonth && earliestMonth < firstEditableMonth ? earliestMonth : firstEditableMonth
  const lastMonth = monthKey(today)
  const shownMonth = month ?? monthKey(logDate)
  if (shownMonth < firstMonth || shownMonth > lastMonth) return { status: 'INVALID_MONTH' }

  const monthStart = `${shownMonth}-01`
  const year = yearOf(monthStart)
  const { from, to } = monthRange(year, monthOf(monthStart))
  const isOfLog = { organizationId, tipLogId }
  const [rows, firstEntry, workplaces, tipYears, reportSources] = await Promise.all([
    prisma.tipEntry.findMany({
      where: {
        ...isOfLog,
        OR: [
          { workDate: { gte: workDateToDb(`${year}-01-01`), lte: workDateToDb(`${year}-12-31`) } },
          { workDate: workDateToDb(logDate) },
        ],
      },
      orderBy: [{ workDate: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.tipEntry.findFirst({
      where: isOfLog,
      orderBy: { workDate: 'asc' },
      select: { workDate: true },
    }),
    prisma.tipWorkplace.findMany({
      where: { tipLogId },
      // In the order of the texts; former salons last, so that "Salon 2" keeps its number
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, name: true, isActive: true },
    }),
    prisma.tipYear.findMany({
      where: { tipLogId },
      orderBy: { year: 'asc' },
      select: {
        year: true,
        lockedAt: true,
        signedName: true,
        signedAt: true,
        _count: { select: { formerSignatures: true } },
      },
    }),
    loadReportSources(organizationId, [tipLogId], firstReportYear(log, now)),
  ])

  const shownRows = rows.filter((row) => {
    const date = workDateFromDb(row.workDate)
    return monthKey(date) === shownMonth || date === logDate
  })
  const trackedSince = trackedFrom(log.createdAt, firstEntry?.workDate ?? null, timezone)
  const lastFinishedDay = addDays(logDate, -1)
  const totals = yearTotals(rows, year)
  const reports = buildTipReports(reportSources.months, reportSources.shares, { timezone, now })
  const nameOf = (id: string) => workplaces.find((workplace) => workplace.id === id)?.name ?? null

  return {
    status: 'OK',
    shownRows,
    reports,
    hasDaysInYear: rows.some((row) => yearOf(workDateFromDb(row.workDate)) === year),
    view: {
      displayName: log.displayName,
      language: log.language,
      reminders: { state: reminderState(log), time: log.reminderTime },
      today,
      logDate,
      firstMonth,
      lastMonth,
      lockedYears: tipYears.filter(({ lockedAt }) => lockedAt !== null).map(({ year }) => year),
      workplaces,
      entries: shownRows.map((row) => ({
        date: workDateFromDb(row.workDate),
        workplaceId: row.workplaceId,
        ...toSnapshot(row),
        total: row.cashAmount.plus(row.cardAmount).toFixed(2),
      })),
      month: {
        month: shownMonth,
        ...moneyStrings(monthTotals(rows, year, monthOf(monthStart))),
        missingDays: missingDays(
          shownRows,
          trackedSince > from ? trackedSince : from,
          lastFinishedDay < to ? lastFinishedDay : to
        ),
      },
      year: {
        year,
        ...moneyStrings(totals),
        months: totals.months.map((item) => ({ month: item.month, ...moneyStrings(item) })),
      },
      reports: reports.map((report) => ({
        workplaceId: report.workplaceId,
        period: report.period,
        isOver: report.isOver,
        through: report.through,
        ...moneyStrings(report.totals),
        yearToDate: moneyStrings(report.yearToDate),
        status: report.status,
        sharedOn: report.sharedOn,
        version: tipReportVersion(report, log, nameOf(report.workplaceId)),
        fileName: tipReportFileName(log.displayName, report.period),
      })),
      signatures: pageSignatures(
        new Set(reportSources.months.map((item) => yearOf(`${item.month}-01`))),
        tipYears,
        { timezone, now }
      ),
    },
  }
}
