/** The days of the shown month, and which of them staff can change */
import { monthOfDate, yearOfDate } from '@ella/shared/tip-log'
import type { TipStaffEntry, TipStaffLog } from '../../lib/tip-log-api'

export interface TipDayRow {
  date: string
  /** Missing days have none; with several salons a day can have several rows */
  entry: TipStaffEntry | null
}

/** Latest first */
export function listDays({ entries, month }: Pick<TipStaffLog, 'entries' | 'month'>): TipDayRow[] {
  const logged = entries
    .filter(({ date }) => monthOfDate(date) === month.month)
    .map((entry) => ({ date: entry.date, entry }))
  const missing = month.missingDays.map((date) => ({ date, entry: null }))
  return [...logged, ...missing].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/** The same limits as on the server */
export function canChangeDay(
  { editableFrom, today, lockedYears }: Pick<TipStaffLog, 'editableFrom' | 'today' | 'lockedYears'>,
  date: string
): boolean {
  return date >= editableFrom && date <= today && !lockedYears.includes(yearOfDate(date))
}

/** The day staff most likely want to add: the last missing one, or today */
export function dayToAdd(tipLog: Pick<TipStaffLog, 'month' | 'logDate'>): string {
  const { month, logDate } = tipLog
  return (
    month.missingDays.at(-1) ??
    (monthOfDate(logDate) === month.month ? logDate : `${month.month}-01`)
  )
}
