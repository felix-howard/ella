/**
 * Reads a text with fixed rules, no AI and no database.
 *
 * Every word must be known. One unknown word may change the meaning ("khong",
 * "mai"), so the text is then not understood instead of partly read. When two
 * readings are possible, the tech is asked.
 */
import { readCommand, readConsentWord } from './tip-text-commands'
import { defaultDate, isDateLike } from './tip-text-dates'
import {
  buildLog,
  buildOneNumber,
  unclear,
  type TipKind,
  type TipTextClock,
  type TipTextIntent,
  type UnclearIntent,
} from './tip-text-intents'
import { foldText, prepareText } from './tip-text-normalize'
import { collectParts, type TextParts } from './tip-text-parts'

/** Longer texts are not tips; also the most the AI may see */
export const MAX_TIP_TEXT_LENGTH = 300

/** iPhone and Android send reactions as a text quoting ours: Liked “Da ghi 12/17 ...” */
const REACTION =
  /^\W*(?:liked|loved|disliked|laughed at|emphasized|questioned|reacted .{1,20} to|removed an? .{1,20} from|da (?:yeu |khong )?thich|da (?:cuoi|nhan manh|hoi|phan ung|bay to cam xuc)(?: [a-z]+)?|to) ?["“]/

/** Options of the question "cash or card?": 1 = cash, 2 = card */
const KIND_OPTION: Readonly<Record<TipKind, string>> = { cash: '1', card: '2' }

interface AmountReading {
  cash: string
  card: string
  isDoubtful: boolean
}

/** Cash first, then card, with nothing in between */
function readPair({ amounts, order }: TextParts): AmountReading {
  const [cash, card] = amounts
  const [dollars, cents] = cash.split('.')
  const isDoubtful =
    // "45 do 50" may be $45.50; "45 do 30 do" and "$45 $30" are two amounts
    /(?<!c)Nc+j?N(?!c)/.test(order) ||
    // "1. 45" may answer a menu
    /^[12]$/.test(cash) ||
    // "3 200" may be 3,200
    (/^[3-9]$/.test(cash) && /^\d{3}$/.test(card)) ||
    // "12.15 45" may be Dec 15
    (cents?.length === 2 && isDateLike(Number(dollars), Number(cents)))
  return { cash, card, isDoubtful }
}

/**
 * "1 tien mat" and "2 the" repeat our own menu. They answer it, and must not
 * become a $1 or $2 tip.
 */
function readMenuKind(parts: TextParts, words: string): TipTextIntent | null {
  const { amounts, labels, dates, order } = parts
  const options = Object.values(KIND_OPTION)
  const looksLikeMenu =
    words.startsWith('NL') &&
    !order.includes('c') &&
    amounts.every((amount) => options.includes(amount))
  if (!looksLikeMenu) return null
  const isAnswer = words === 'NL' && !dates.length && KIND_OPTION[labels[0]] === amounts[0]
  return isAnswer ? { type: 'KIND', kind: labels[0] } : unclear('AMBIGUOUS_NUMBER')
}

/** Null when the amounts cannot be matched to cash and card in exactly one way */
function readLabelled({ amounts, labels }: TextParts, words: string): AmountReading | null {
  // "mat 0" says nothing about the card; "mat 1" may be an answer to a menu
  const isDoubtful =
    (amounts.length === 1 && Number(amounts[0]) === 0) ||
    amounts.every((amount) => /^[12]$/.test(amount))
  const read = { cash: '0', card: '0', isDoubtful, [labels[0]]: amounts[0] }
  if (words === 'LN' || words === 'NL') return read
  // Each label stands next to its own amount: "mat 45 the 30", "45 cash 30 card"
  if (['LNLN', 'NLNL', 'LNNL', 'NLLN'].includes(words) && labels[0] !== labels[1]) {
    return { ...read, [labels[1]]: amounts[1] }
  }
  return null
}

/** "the tips 75": the English article, which looks like "thẻ" (card) without its accent */
function hasEnglishThe(text: string, folded: string): boolean {
  return /\bthe tips?\b/.test(folded) && !/thẻ/i.test(text.normalize('NFC'))
}

function readDay(
  { dates }: TextParts,
  clock: TipTextClock
): { date: string; needsConfirmation: boolean } | UnclearIntent {
  const result = { date: dates.length ? '' : defaultDate(clock), needsConfirmation: false }
  for (const reading of dates) {
    if (!reading.ok) return unclear(reading.problem)
    if (result.date && result.date !== reading.date) return unclear('AMBIGUOUS_DATE')
    result.date = reading.date
    result.needsConfirmation ||= reading.needsConfirmation
  }
  return result
}

export function readTipTextByRules(text: string, clock: TipTextClock): TipTextIntent {
  const folded = foldText(text).trim()
  // Before refusals: our own quoted text may contain the word STOP
  if (REACTION.test(folded)) return unclear('REACTION')
  const consent = readConsentWord(text, folded)
  if (consent) return consent
  if (folded.length > MAX_TIP_TEXT_LENGTH) return unclear('NOT_UNDERSTOOD')

  const prepared = prepareText(folded)
  const command = readCommand(folded, prepared.tokens)
  if (command) return command
  if (prepared.hasNegative) return unclear('INVALID_AMOUNT')

  const parts = collectParts(prepared.tokens, clock)
  if ('type' in parts) return parts
  if (prepared.hasDayRange) return unclear('AMBIGUOUS_DATE')

  const { order, amounts, labels, dates, isDayOff } = parts
  if (isDayOff ? amounts.length || labels.length : !amounts.length) {
    if (isDayOff) return unclear('NOT_UNDERSTOOD')
    if (parts.hasMonthDay) return unclear('AMBIGUOUS_DATE')
    const isOnlyLabel = labels.length === 1 && !dates.length
    return isOnlyLabel ? { type: 'KIND', kind: labels[0] } : unclear('NOT_UNDERSTOOD')
  }

  const day = readDay(parts, clock)
  if ('type' in day) return day
  const { date } = day
  const isDoubtful =
    prepared.isDoubtful ||
    day.needsConfirmation ||
    // "1/25 va 26 60": two days?
    order.includes('Dj') ||
    (labels.length === 1 && hasEnglishThe(text, folded))
  if (isDayOff) return { type: 'DAY_OFF', date, needsConfirmation: isDoubtful }

  const core = order.replace(/^[Dwcj]+|[Dwcj]+$/g, '')
  if (core === 'N') {
    return buildOneNumber(amounts[0], date, isDoubtful) ?? unclear('INVALID_AMOUNT')
  }
  // "45 hom qua 30": which amount belongs to yesterday?
  if (core.includes('D') && amounts.length > 1) return unclear('NOT_UNDERSTOOD')

  const words = core.replace(/[Dwcj]/g, '')
  const menuAnswer = readMenuKind(parts, words)
  if (menuAnswer) return menuAnswer
  const isPair = /^N[cj]*N$/.test(core)
  const read = isPair ? readPair(parts) : labels.length ? readLabelled(parts, words) : null
  if (!read) return unclear('NOT_UNDERSTOOD')
  return buildLog(read, date, isDoubtful || read.isDoubtful) ?? unclear('INVALID_AMOUNT')
}
