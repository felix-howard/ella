/**
 * Totals and completeness of a tip log. Pure functions: callers load the entries.
 * With several workplaces a day can have several entries; sums include them all
 * and a day counts as logged once any of them exists.
 */
import { Prisma } from '@ella/db'
import {
  addDays,
  daysBetween,
  localToday,
  monthOf,
  workDateFromDb,
  yearOf,
  type WorkDate,
} from './tip-dates'

const ON_TIME_WITHIN_DAYS = 2

export interface TipAmountRow {
  workDate: Date
  cashAmount: Prisma.Decimal
  cardAmount: Prisma.Decimal
}

export interface TipTotals {
  cash: Prisma.Decimal
  card: Prisma.Decimal
  total: Prisma.Decimal
}

export interface TipYearTotals extends TipTotals {
  /** Always 12 items, January first */
  months: (TipTotals & { month: number })[]
}

export function sumTips(rows: Pick<TipAmountRow, 'cashAmount' | 'cardAmount'>[]): TipTotals {
  let cash = new Prisma.Decimal(0)
  let card = new Prisma.Decimal(0)
  for (const row of rows) {
    cash = cash.plus(row.cashAmount)
    card = card.plus(row.cardAmount)
  }
  return { cash, card, total: cash.plus(card) }
}

export function monthTotals(rows: TipAmountRow[], year: number, month: number): TipTotals {
  return sumTips(
    rows.filter((row) => {
      const date = workDateFromDb(row.workDate)
      return yearOf(date) === year && monthOf(date) === month
    })
  )
}

export function yearTotals(rows: TipAmountRow[], year: number): TipYearTotals {
  const byMonth: TipAmountRow[][] = Array.from({ length: 12 }, () => [])
  for (const row of rows) {
    const date = workDateFromDb(row.workDate)
    if (yearOf(date) === year) byMonth[monthOf(date) - 1].push(row)
  }
  return {
    ...sumTips(byMonth.flat()),
    months: byMonth.map((monthRows, index) => ({ month: index + 1, ...sumTips(monthRows) })),
  }
}

/**
 * The first day a tech is expected to have logged: the day the log was set up, or
 * the first logged day when the tech filled in earlier ones.
 */
export function trackedFrom(
  logCreatedAt: Date,
  firstEntryDate: Date | null,
  timezone: string
): WorkDate {
  const setUpOn = localToday(logCreatedAt, timezone)
  const firstLogged = firstEntryDate ? workDateFromDb(firstEntryDate) : setUpOn
  return firstLogged < setUpOn ? firstLogged : setUpOn
}

/** Days from `from` to `to`, both included, with neither tips nor a day off */
export function missingDays(
  rows: Pick<TipAmountRow, 'workDate'>[],
  from: WorkDate,
  to: WorkDate
): WorkDate[] {
  const logged = new Set(rows.map((row) => workDateFromDb(row.workDate)))
  const missing: WorkDate[] = []
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (!logged.has(date)) missing.push(date)
  }
  return missing
}

/** Written down within two days of the work day, on the calendar of the tech */
export function isLoggedOnTime(
  row: { workDate: Date; firstLoggedAt: Date },
  timezone: string
): boolean {
  const loggedOn = localToday(row.firstLoggedAt, timezone)
  return daysBetween(workDateFromDb(row.workDate), loggedOn) <= ON_TIME_WITHIN_DAYS
}

export interface OnTimeLogging {
  loggedDays: number
  onTimeDays: number
  /** 0-1, or null when nothing is logged yet */
  share: number | null
}

/**
 * How many logged days were first written down within two days of the work day.
 * With several workplaces the day is on time only when every entry was.
 */
export function onTimeLogging(
  rows: { workDate: Date; firstLoggedAt: Date }[],
  timezone: string
): OnTimeLogging {
  const days = new Map<WorkDate, boolean>()
  for (const row of rows) {
    const date = workDateFromDb(row.workDate)
    days.set(date, (days.get(date) ?? true) && isLoggedOnTime(row, timezone))
  }
  const loggedDays = days.size
  const onTimeDays = [...days.values()].filter(Boolean).length
  return { loggedDays, onTimeDays, share: loggedDays === 0 ? null : onTimeDays / loggedDays }
}
