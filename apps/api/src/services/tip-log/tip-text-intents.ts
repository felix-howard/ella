/** What a text to the tip number asks for. Amounts are decimal strings such as "45.00". */
import { Prisma } from '@ella/db'
import { parseTipAmount } from './tip-amounts'
import type { WorkDate, WorkDateProblem } from './tip-dates'

/** Amounts above this are confirmed first */
const CONFIRM_ABOVE = new Prisma.Decimal(1000)

/** When the text was written, in the tech's own timezone */
export interface TipTextClock {
  now: Date
  timezone: string
}

/**
 * Why a text was not read. Only `NOT_UNDERSTOOD` may go to the AI: the others
 * are understood well enough to know that the tech has to say it again.
 */
export type UnclearReason =
  | 'NOT_UNDERSTOOD'
  /** "45,30": decimal comma or two numbers; "2 mat": a menu answer or an amount */
  | 'AMBIGUOUS_NUMBER'
  /** "12/15": a date or two amounts; also two different dates and a range of days */
  | 'AMBIGUOUS_DATE'
  /** Negative or above the highest amount of one day */
  | 'INVALID_AMOUNT'
  /** A phone's "Liked …" copy of one of our own texts; it says nothing new */
  | 'REACTION'
  | WorkDateProblem

/** `needsConfirmation`: save only after the tech answers yes to the amounts and the date */
export type TipDataIntent =
  | {
      type: 'LOG'
      cash: string
      card: string
      date: WorkDate
      note?: string
      needsConfirmation: boolean
    }
  | { type: 'DAY_OFF'; date: WorkDate; needsConfirmation: boolean }
  /** One amount without saying whether it was cash or card */
  | { type: 'ONE_NUMBER'; amount: string; date: WorkDate; needsConfirmation: boolean }

export type TipKind = 'cash' | 'card'

export type TipCommandIntent =
  | { type: 'TOTAL' | 'EDIT' | 'LINK' | 'HELP' | 'STOP' | 'START' | 'JOIN' }
  /** A bare digit 1-9 answers a menu. Without an open question it means nothing. */
  | { type: 'CHOICE'; n: number }
  /** "tien mat" or "1 = tien mat": answers "cash or card?". Means nothing without that question. */
  | { type: 'KIND'; kind: TipKind }

export type UnclearIntent = { type: 'UNCLEAR'; reason: UnclearReason }

export type TipTextIntent = TipDataIntent | TipCommandIntent | UnclearIntent

/** The AI can never produce a command, nor anything that is saved without a yes */
export type AiTipTextIntent = (TipDataIntent & { needsConfirmation: true }) | UnclearIntent

export function unclear(reason: UnclearReason): UnclearIntent {
  return { type: 'UNCLEAR', reason }
}

/** Amounts in their final form, or null when one is not allowed. Used for rules and AI alike. */
export function buildLog(
  amounts: { cash: string; card: string },
  date: WorkDate,
  isDoubtful: boolean
): Extract<TipDataIntent, { type: 'LOG' }> | null {
  const cash = parseTipAmount(amounts.cash)
  const card = parseTipAmount(amounts.card)
  if (!cash || !card) return null
  const isLarge = cash.greaterThan(CONFIRM_ABOVE) || card.greaterThan(CONFIRM_ABOVE)
  return {
    type: 'LOG',
    cash: cash.toFixed(2),
    card: card.toFixed(2),
    date,
    needsConfirmation: isDoubtful || isLarge,
  }
}

export function buildOneNumber(
  value: string,
  date: WorkDate,
  isDoubtful: boolean
): TipDataIntent | null {
  const amount = parseTipAmount(value)
  if (!amount) return null
  // Nothing is nothing, whichever way it was paid
  if (amount.isZero()) return buildLog({ cash: '0', card: '0' }, date, true)
  const needsConfirmation = isDoubtful || amount.greaterThan(CONFIRM_ABOVE)
  return { type: 'ONE_NUMBER', amount: amount.toFixed(2), date, needsConfirmation }
}
