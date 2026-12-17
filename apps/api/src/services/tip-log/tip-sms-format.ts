/**
 * Building blocks of tip texts. Everything stays within the basic SMS alphabet
 * without accents, so that 160 characters fit in one segment.
 */
import { Prisma, type Language } from '@ella/db'
import { monthOf, yearOf, type WorkDate } from './tip-dates'

export const SMS_SEGMENT_LENGTH = 160

const MONTH_NAMES = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

/** "$45", "$45.50", "$1,240" */
export function formatMoney(amount: string | Prisma.Decimal): string {
  const [dollars, cents] = new Prisma.Decimal(amount).toFixed(2).split('.')
  const grouped = dollars.replace(/\B(?=(\d{3})+$)/g, ',')
  return `$${grouped}${cents === '00' ? '' : `.${cents}`}`
}

/** "12/17", with the year when it is not the year of `today` */
export function formatDay(date: WorkDate, today: WorkDate): string {
  const day = `${monthOf(date)}/${Number(date.slice(8))}`
  return yearOf(date) === yearOf(today) ? day : `${day}/${yearOf(date)}`
}

/** "Jan" */
export const monthInWords = (date: WorkDate) => MONTH_NAMES[monthOf(date) - 1]

/** For questions about the date itself: "1/12" is January 12 for some and December 1 for others */
export function formatDayInWords(date: WorkDate, today: WorkDate, language: Language): string {
  const day = Number(date.slice(8))
  const month = monthOf(date)
  const isThisYear = yearOf(date) === yearOf(today)
  if (language === 'EN') {
    return `${monthInWords(date)} ${day}${isThisYear ? '' : `, ${yearOf(date)}`}`
  }
  return `${day} thang ${month}${isThisYear ? '' : ` nam ${yearOf(date)}`}`
}

/** A name as it can be sent: "Đặng Thị Lan" becomes "Dang Thi Lan". Empty when nothing is left. */
export function toPlainName(name: string | null | undefined, maxLength: number): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replaceAll('đ', 'd')
    .replaceAll('Đ', 'D')
    .replace(/[^A-Za-z0-9 .'&-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
    .trim()
}

/** "1 = Lan, 2 = Minh", every name shortened equally so that the list has at most `maxLength` */
export function formatOptions(names: string[], maxLength: number): string {
  const fixedLength = names.length * '1 = , '.length - 2
  const nameLength = Math.max(1, Math.floor((maxLength - fixedLength) / Math.max(1, names.length)))
  return names.map((name, index) => `${index + 1} = ${name.slice(0, nameLength).trim()}`).join(', ')
}

/** The first version that fits in one segment; list the fullest first */
export function firstThatFits(...versions: string[]): string {
  return (
    versions.find((version) => version.length <= SMS_SEGMENT_LENGTH) ??
    versions[versions.length - 1]
  )
}
