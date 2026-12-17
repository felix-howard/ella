/**
 * Calendar dates of the tip page. The server says which day it is for the tech;
 * the clock and timezone of this phone are never used.
 */

const LOCALES: Record<string, string> = { vi: 'vi-VN', en: 'en-US' }

/** `language` is the language of the page: "vi" or "en" */
function format(date: string, language: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALES[language] ?? LOCALES.en, {
    ...options,
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`))
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** "Thứ Năm, 17 tháng 12" / "Thursday, December 17" */
export function formatDay(date: string, language: string): string {
  return capitalize(format(date, language, { weekday: 'long', day: 'numeric', month: 'long' }))
}

/** "Th 5" / "Thu" */
export function formatWeekday(date: string, language: string): string {
  return format(date, language, { weekday: 'short' })
}

/** "Thứ 5, 17 thg 12" / "Thu, Dec 17", for tables; the year only when it is not `year` */
export function formatShortDay(date: string, language: string, year?: number): string {
  return format(date, language, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(year === undefined || year === yearOfDate(date) ? {} : { year: 'numeric' }),
  })
}

/** "Tháng 12/2026" / "December 2026"; `month` is YYYY-MM */
export function formatMonth(month: string, language: string): string {
  if (language === 'vi') return `Tháng ${Number(month.slice(5))}/${month.slice(0, 4)}`
  return format(`${month}-01`, language, { month: 'long', year: 'numeric' })
}

/** "Th 12" / "Dec", for narrow tables */
export function formatShortMonth(month: string, language: string): string {
  if (language === 'vi') return `Th ${Number(month.slice(5))}`
  return format(`${month}-01`, language, { month: 'short' })
}

/** "20:30" -> "8:30 PM" */
export function formatTime(time: string): string {
  const [hours, minutes] = time.split(':')
  const hour = Number(hours)
  return `${hour % 12 || 12}:${minutes} ${hour < 12 ? 'AM' : 'PM'}`
}

export const monthOfDate = (date: string) => date.slice(0, 7)
export const yearOfDate = (date: string) => Number(date.slice(0, 4))

/** The month `offset` months after `month` (YYYY-MM) */
export function shiftMonth(month: string, offset: number): string {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7)
}

/** Days of a month up to `lastDay`, latest first */
export function daysOfMonth(month: string, lastDay: string): string[] {
  const [year, number] = month.split('-').map(Number)
  const length = new Date(Date.UTC(year, number, 0)).getUTCDate()
  const days = Array.from(
    { length },
    (_, index) => `${month}-${String(length - index).padStart(2, '0')}`
  )
  return days.filter((day) => day <= lastDay)
}

/** Every half hour texts may go out, plus the current choice when it is another time */
export function reminderTimes(current: string): string[] {
  const times = Array.from({ length: 27 }, (_, index) => {
    const minutes = 8 * 60 + index * 30
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${minutes % 60 ? '30' : '00'}`
  })
  return times.includes(current) ? times : [...times, current].sort()
}

/** Days in a row, first and last included */
export interface DayRange {
  from: string
  to: string
}

/** Joins days in a row; `dates` are in order */
export function groupDays(dates: readonly string[]): DayRange[] {
  const ranges: DayRange[] = []
  for (const date of dates) {
    const last = ranges[ranges.length - 1]
    const dayBefore = new Date(Date.parse(`${date}T00:00:00Z`) - 24 * 60 * 60 * 1000)
    if (last && last.to === dayBefore.toISOString().slice(0, 10)) last.to = date
    else ranges.push({ from: date, to: date })
  }
  return ranges
}
