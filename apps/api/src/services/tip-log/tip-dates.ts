/**
 * Calendar dates for the tip log.
 *
 * A work date is a plain calendar day ("2027-01-31") in the tech's own timezone,
 * never an instant. Every "today" and every conversion to or from the database
 * goes through this file so that server, portal and staff agree on the day.
 */

/** Calendar date formatted YYYY-MM-DD */
export type WorkDate = string

/** Texts sent before this local hour belong to the evening before (late closing shift) */
const TEXT_DAY_STARTS_AT_HOUR = 4

const WORK_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const IANA_ZONE_PATTERN = /^(UTC|[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+)$/
const DAY_MS = 24 * 60 * 60 * 1000

const formatters = new Map<string, Intl.DateTimeFormat>()

function getFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timezone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    formatters.set(timezone, formatter)
  }
  return formatter
}

export function isValidTimezone(timezone: string): boolean {
  if (!IANA_ZONE_PATTERN.test(timezone)) return false
  try {
    getFormatter(timezone)
    return true
  } catch {
    return false
  }
}

/** Wall-clock date and time in a timezone */
export function localDateTime(
  now: Date,
  timezone: string
): { date: WorkDate; hour: number; minute: number } {
  const parts: Record<string, string> = {}
  for (const part of getFormatter(timezone).formatToParts(now)) parts[part.type] = part.value
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  }
}

/** The real calendar date right now for the tech */
export function localToday(now: Date, timezone: string): WorkDate {
  return localDateTime(now, timezone).date
}

/**
 * The day a text without a date is about. Between 00:00 and 04:00 the tech is
 * still reporting the shift that just ended, so it is the previous date.
 */
export function textToday(now: Date, timezone: string): WorkDate {
  const { date, hour } = localDateTime(now, timezone)
  return hour < TEXT_DAY_STARTS_AT_HOUR ? addDays(date, -1) : date
}

/** True only for a real calendar day written as YYYY-MM-DD */
export function isWorkDate(value: string): boolean {
  const match = WORK_DATE_PATTERN.exec(value)
  if (!match) return false
  const year = Number(match[1])
  if (year < 1000) return false
  const date = new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[3])))
  return date.toISOString().slice(0, 10) === value
}

/** Value for a Prisma `@db.Date` column: midnight UTC of that calendar day */
export function workDateToDb(date: WorkDate): Date {
  if (!isWorkDate(date)) throw new RangeError('Invalid work date')
  return new Date(`${date}T00:00:00.000Z`)
}

export function workDateFromDb(value: Date): WorkDate {
  return value.toISOString().slice(0, 10)
}

export function addDays(date: WorkDate, days: number): WorkDate {
  return workDateFromDb(new Date(workDateToDb(date).getTime() + days * DAY_MS))
}

/** Whole calendar days from `from` to `to`; negative when `to` is earlier */
export function daysBetween(from: WorkDate, to: WorkDate): number {
  return Math.round((workDateToDb(to).getTime() - workDateToDb(from).getTime()) / DAY_MS)
}

export function yearOf(date: WorkDate): number {
  return Number(date.slice(0, 4))
}

export function monthOf(date: WorkDate): number {
  return Number(date.slice(5, 7))
}

/** First and last calendar day of a month (month is 1-12) */
export function monthRange(year: number, month: number): { from: WorkDate; to: WorkDate } {
  const from = workDateFromDb(new Date(Date.UTC(year, month - 1, 1)))
  const to = workDateFromDb(new Date(Date.UTC(year, month, 0)))
  return { from, to }
}

export type WorkDateProblem = 'INVALID_DATE' | 'FUTURE_DATE' | 'DATE_TOO_OLD'

/** Tips may be logged from Jan 1 of last year up to today, both in the tech's timezone */
export function checkWorkDate(date: WorkDate, now: Date, timezone: string): WorkDateProblem | null {
  if (!isWorkDate(date)) return 'INVALID_DATE'
  const today = localToday(now, timezone)
  // ISO dates compare correctly as strings
  if (date > today) return 'FUTURE_DATE'
  if (date < `${yearOf(today) - 1}-01-01`) return 'DATE_TOO_OLD'
  return null
}
