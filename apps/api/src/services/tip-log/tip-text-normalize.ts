/**
 * Brings a text to one plain form before it is read: no accents, lower case,
 * emoji and punctuation out of the way, words and numbers apart.
 */
import { isDateLike } from './tip-text-dates'

/** Long dashes, the minus sign and the hyphen that web pages use in phone numbers */
export const SPECIAL_DASHES = /[\u2010-\u2015\u2212]/g

/** ":)", "=))" and, standing alone, ":3", ":D", ":v" */
const SMILEYS = /[:;=]-?[()]+|(?<=^|\s):-?[03dpv](?=\s|$)/g
const QUOTES_AND_SEPARATORS = /["'`“”‘’„«»;|]/g
/** A minus sign: at the very start, or glued to the number but not to what stands before it */
const NEGATIVE_AMOUNT = /^\s*-\s*\$?\s*\d|[\s$:=]-\$?\d/
/** "12 - 15", "12 / 15": spaces make it two amounts, though it may still be a date */
const SPACED_PAIR =
  /(?<!\d|\d[.,/-])(\d{1,2})(?:\s+[/-]\s*|\s*[/-]\s+)(?=(\d{1,2})(?!\d|[.,/-]\d))/g
/** "12/15 - 17 30": the 15th to the 17th, or the 15th with amounts 17 and 30 */
const DATE_THEN_DASH = /\d[/-]\d{1,2}\s+-\s+(\d{1,2})(?!\d|[.,/-]\d)/g
/** "1/25-26": two days or a year; a real date uses one separator throughout */
const MIXED_SEPARATORS = /\d\/\d+-\d|\d-\d+\/\d/
/** "12/15" or "12-15", with the dollar signs that would rule out a date */
const TIGHT_PAIR = /(\$)?(\d[\d.,]*)(\$)?[/-](\$)?(\d[\d.,]*)(\$)?/g

const PHRASES: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:(?:hom|bua|toi) qua|hqua|last night)\b/g, 'yesterday'],
  [/\b(?:(?:hom|bua|toi) nay|hnay|tonight)\b/g, 'today'],
  [/\b(?:nghi lam|ngay nghi|day off)\b/g, 'off'],
  // "ngay 12/15": the word adds nothing in front of a full date, only there
  [/\b(?:ngay|hom|on) (?=\d{1,2}\/\d|yesterday\b|today\b)/g, ''],
]

/** Lower case without accents: "Tiền mặt" becomes "tien mat" */
export function foldText(text: string): string {
  return (
    text
      // Full-width letters and digits of Asian keyboards
      .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[❓❔⁉]/g, '?')
      .replaceAll('đ', 'd')
      .replace(SPECIAL_DASHES, '-')
  )
}

/**
 * Emoji are decoration, except the two that say which amount is which, and the
 * ones that say "no" or are a number: those stay, as words nobody knows.
 */
function replaceEmoji(text: string): string {
  return text
    .replaceAll('💵', ' cash ')
    .replaceAll('💳', ' card ')
    .replace(
      /(?![❌❎✖👎🚫⛔🔟])[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\p{Cf}]/gu,
      ' '
    )
}

/** The word that takes the place of every dollar sign */
export const DOLLAR = 'usd'

export interface PreparedText {
  tokens: string[]
  hasNegative: boolean
  hasDayRange: boolean
  /** Written in a way that should be checked with the tech before saving */
  isDoubtful: boolean
}

export function prepareText(folded: string): PreparedText {
  const plain = replaceEmoji(folded)
    .replace(SMILEYS, ' ')
    .replace(QUOTES_AND_SEPARATORS, ' ')
    .replaceAll('&', ' and ')
  const mayBeSpacedDate = [...plain.matchAll(SPACED_PAIR)].some(([, a, b]) =>
    isDateLike(Number(a), Number(b))
  )
  const mayBeDayRange = [...plain.matchAll(DATE_THEN_DASH)].some(([, day]) => Number(day) <= 31)

  let mayBePaidDate = false
  let text = plain
    .replace(/\$\s+(?=\d)/g, '$')
    .replace(TIGHT_PAIR, (_match, d1 = '', a: string, d2 = '', d3 = '', b: string, d4 = '') => {
      const dollars = `${d1}${d2}${d3}${d4}`.length
      if (!dollars) return `${a}/${b}`
      // "12/15$" may still be a date
      if (dollars === 1 && isDateLike(Number(a), Number(b))) mayBePaidDate = true
      return `${d1}${a}${d2} ${d3}${b}${d4}`
    })
    .replaceAll('$', ` ${DOLLAR} `)
    // The last dash of "12-15-2027"
    .replace(/(?<=\d)-(?=\d)/g, '/')
    // "1 = 45" is not two amounts: the sign stays, as a word nobody knows
    .replace(/(?<=\d)\s*=\s*(?=\d)/g, ' == ')
    // Separators count only between two digits; elsewhere they are punctuation
    .replace(/(?<!\d)[,:/-]|[,:/-](?!\d)|(?<!=)=(?!=)/g, ' ')
    .replace(/(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)/g, ' ')
    .replace(/\s+/g, ' ')
  for (const [pattern, replacement] of PHRASES) text = text.replace(pattern, replacement)

  return {
    tokens: text
      .split(' ')
      .map((token) => token.replace(/[.!?…]+$/, ''))
      .filter(Boolean),
    hasNegative: NEGATIVE_AMOUNT.test(plain),
    hasDayRange: MIXED_SEPARATORS.test(plain),
    isDoubtful: mayBeSpacedDate || mayBeDayRange || mayBePaidDate || folded.includes('?'),
  }
}
