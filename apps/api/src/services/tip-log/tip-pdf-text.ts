/** Words and dates of the tip log PDFs, in English and Vietnamese */
import { monthOf, yearOf, type WorkDate } from './tip-dates'

const LONGEST_WHOLE_WORD = 24
/**
 * English rules for splitting words break Vietnamese ones in the wrong place. Only a
 * word that cannot fit in a line is split.
 */
export const keepWhole = (word: string) =>
  word.length <= LONGEST_WHOLE_WORD ? [word] : (word.match(/.{1,12}/gsu) ?? [word])

/** "Jan 31, 2027" */
export const dayInEnglish = (date: WorkDate) =>
  new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`)
  )
/** "31 tháng 1, 2027": no doubt about which number is the month */
export const dayInVietnamese = (date: WorkDate) =>
  `${Number(date.slice(8))} tháng ${monthOf(date)}, ${yearOf(date)}`
