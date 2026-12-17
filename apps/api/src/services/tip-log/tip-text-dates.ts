/** Turning the day a text mentions into a calendar date */
import {
  addDays,
  checkWorkDate,
  daysBetween,
  isWorkDate,
  localToday,
  textToday,
  yearOf,
  type WorkDate,
  type WorkDateProblem,
} from './tip-dates'
import type { TipTextClock } from './tip-text-intents'

/** Older days are confirmed: in January people still write last year's number */
const CONFIRM_OLDER_THAN_DAYS = 31

export type DateReading =
  | { ok: true; date: WorkDate; needsConfirmation: boolean }
  | { ok: false; problem: WorkDateProblem }

/** Could this pair of numbers be a day, written either the US or the Vietnamese way? */
export function isDateLike(a: number, b: number): boolean {
  return a >= 1 && b >= 1 && Math.min(a, b) <= 12 && Math.max(a, b) <= 31
}

/** The day of a text that does not mention one */
export function defaultDate({ now, timezone }: TipTextClock): WorkDate {
  return textToday(now, timezone)
}

/**
 * "hom nay" (0) or "hom qua" (1). After midnight people mean either the shift
 * that just ended or the calendar, so the day is then confirmed.
 */
export function readRelativeDay(daysAgo: number, clock: TipTextClock): DateReading {
  const base = defaultDate(clock)
  const needsConfirmation = base !== localToday(clock.now, clock.timezone)
  return { ok: true, date: addDays(base, -daysAgo), needsConfirmation }
}

/**
 * Without a year, the occurrence closest to today. On Dec 17, "12/18" is then
 * tomorrow (a typo to ask about) and not silently a day of last year.
 */
function toWorkDate(
  month: number,
  day: number,
  year: number | null,
  today: WorkDate
): WorkDate | null {
  const thisYear = yearOf(today)
  const years = year === null ? [thisYear - 1, thisYear, thisYear + 1] : [year]
  const pad = (value: number) => String(value).padStart(2, '0')
  const dates = years.map((y) => `${y}-${pad(month)}-${pad(day)}`).filter(isWorkDate)
  const distance = (date: WorkDate) => Math.abs(daysBetween(date, today))
  return dates.sort((a, b) => distance(a) - distance(b))[0] ?? null
}

/**
 * "12/15" is month/day. Vietnamese day/month is used only when month/day is
 * impossible, and is confirmed. So is a month/day that lies further back than
 * the same numbers read as day/month: "1/2" sent on Feb 1.
 */
export function readMonthDay(
  first: number,
  second: number,
  year: number | null,
  clock: TipTextClock
): DateReading {
  const today = localToday(clock.now, clock.timezone)
  const check = (date: WorkDate | null): WorkDateProblem | null =>
    date ? checkWorkDate(date, clock.now, clock.timezone) : 'INVALID_DATE'

  const monthDay = toWorkDate(first, second, year, today)
  const dayMonth = toWorkDate(second, first, year, today)
  const monthDayProblem = check(monthDay)
  const dayMonthProblem = check(dayMonth)

  if (monthDay && !monthDayProblem) {
    const dayMonthIsCloser = dayMonth !== null && !dayMonthProblem && dayMonth > monthDay
    const isOld = daysBetween(monthDay, today) > CONFIRM_OLDER_THAN_DAYS
    return { ok: true, date: monthDay, needsConfirmation: dayMonthIsCloser || isOld }
  }
  if (dayMonth && !dayMonthProblem) return { ok: true, date: dayMonth, needsConfirmation: true }

  const problem = (monthDay ? monthDayProblem : dayMonthProblem) ?? 'INVALID_DATE'
  return { ok: false, problem }
}
