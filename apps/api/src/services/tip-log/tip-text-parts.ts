/** Finds the amounts, labels and dates in a text, before deciding what they mean */
import { parseTipAmount } from './tip-amounts'
import { POLITE_WORDS } from './tip-text-commands'
import { isDateLike, readMonthDay, readRelativeDay, type DateReading } from './tip-text-dates'
import { DOLLAR } from './tip-text-normalize'
import { unclear, type TipKind, type TipTextClock, type UnclearIntent } from './tip-text-intents'

const LABELS: ReadonlyMap<string, TipKind> = new Map([
  ['mat', 'cash'],
  ['cash', 'cash'],
  ['tm', 'cash'],
  ['the', 'card'],
  ['card', 'card'],
  ['credit', 'card'],
])
/** "do" is "đô", dollar */
const CURRENCY = new Set([DOLLAR, 'do', 'dollar', 'dollars'])
const JOINERS = new Set(['va', 'and'])
/** Words that may stand around amounts, but not between two amounts without labels */
const FILLERS = new Set(['tip', 'tips', 'tien', 'duoc', 'la', ...POLITE_WORDS])
const OFF_WORDS = new Set(['nghi', 'off'])
const DAYS_AGO: ReadonlyMap<string, number> = new Map([
  ['today', 0],
  ['yesterday', 1],
])
const MONTH_DAY = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/

export interface TextParts {
  /** The text in the order written: N amount, L label, D date, c currency, j "and", w filler */
  order: string
  amounts: string[]
  labels: TipKind[]
  dates: DateReading[]
  hasMonthDay: boolean
  isDayOff: boolean
}

type NumberReading = { amount: string } | { problem: 'AMBIGUOUS_NUMBER' | 'INVALID_AMOUNT' }

function readNumber(token: string): NumberReading {
  // Phone and account numbers
  if (token.replace(/\D/g, '').length > 6) return { problem: 'INVALID_AMOUNT' }
  const isThousands = /^[1-9]\d{0,2}(,\d{3})+(\.\d{1,2})?$/.test(token)
  const plain = isThousands ? token.replaceAll(',', '') : token
  // Nobody writes $45 as "045"; it is a piece of some other number
  if (!/^(0|[1-9]\d*)(\.\d{1,2})?$/.test(plain)) return { problem: 'AMBIGUOUS_NUMBER' }
  return parseTipAmount(plain) ? { amount: plain } : { problem: 'INVALID_AMOUNT' }
}

/** Null when the token is not a month and day */
function readDateToken(token: string, clock: TipTextClock): DateReading | null {
  const match = MONTH_DAY.exec(token)
  if (!match) return null
  const [first, second] = [Number(match[1]), Number(match[2])]
  if (!isDateLike(first, second)) return null
  const year = match[3] ? Number(match[3]) + (match[3].length === 2 ? 2000 : 0) : null
  return readMonthDay(first, second, year, clock)
}

export function collectParts(tokens: string[], clock: TipTextClock): TextParts | UnclearIntent {
  const parts: TextParts = {
    order: '',
    amounts: [],
    labels: [],
    dates: [],
    hasMonthDay: false,
    isDayOff: false,
  }
  let hasUnknown = false
  let hasInvalidAmount = false

  for (const token of tokens) {
    const label = LABELS.get(token)
    const daysAgo = DAYS_AGO.get(token)
    const monthDay = readDateToken(token, clock)

    if (label) {
      // "credit card", "cash tien mat": still one label
      if (/L[wc]*$/.test(parts.order) && parts.labels.at(-1) === label) continue
      parts.labels.push(label)
      parts.order += 'L'
    } else if (monthDay || daysAgo !== undefined) {
      parts.dates.push(monthDay ?? readRelativeDay(daysAgo ?? 0, clock))
      parts.hasMonthDay ||= monthDay !== null
      parts.order += 'D'
    } else if (/^[\d.,/]+$/.test(token)) {
      for (const number of token.split('/')) {
        const reading = readNumber(number)
        if ('amount' in reading) {
          parts.amounts.push(reading.amount)
          parts.order += 'N'
        } else if (reading.problem === 'AMBIGUOUS_NUMBER') {
          return unclear('AMBIGUOUS_NUMBER')
        } else {
          hasInvalidAmount = true
        }
      }
    } else if (OFF_WORDS.has(token)) {
      parts.isDayOff = true
    } else if (CURRENCY.has(token)) {
      parts.order += 'c'
    } else if (FILLERS.has(token)) {
      parts.order += 'w'
    } else if (JOINERS.has(token)) {
      parts.order += 'j'
    } else {
      hasUnknown = true
    }
  }

  if (hasUnknown) return unclear('NOT_UNDERSTOOD')
  return hasInvalidAmount ? unclear('INVALID_AMOUNT') : parts
}
