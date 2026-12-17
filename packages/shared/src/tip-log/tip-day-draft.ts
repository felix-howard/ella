/** What the tech typed for one day, before it is saved */
import {
  amountToCents,
  amountToInput,
  centsToAmount,
  isWithinLimit,
  parseAmount,
} from './tip-money'

export const MAX_NOTE_LENGTH = 500

/** Amounts are exact decimal strings such as "45.00" */
export interface TipDayValues {
  cashAmount: string
  cardAmount: string
  isDayOff: boolean
  note: string | null
}

export interface DayDraft {
  cash: string
  card: string
  note: string
  /** The day as it was when typing started; tells the server what may be replaced */
  expected: TipDayValues | null
}

export type DraftProblem = 'EMPTY' | 'INVALID_CASH' | 'INVALID_CARD'

export function toDayValues(entry: TipDayValues | undefined): TipDayValues | null {
  if (!entry) return null
  const { cashAmount, cardAmount, isDayOff, note } = entry
  return { cashAmount, cardAmount, isDayOff, note }
}

export function draftFromValues(values: TipDayValues | null): DayDraft {
  const hasAmounts = values && !values.isDayOff
  return {
    cash: hasAmounts ? amountToInput(values.cashAmount) : '',
    card: hasAmounts ? amountToInput(values.cardAmount) : '',
    note: values?.note ?? '',
    expected: values,
  }
}

/** Nothing typed, or still exactly what was logged */
export function isUntouchedDraft(draft: DayDraft): boolean {
  const { cash, card, note } = draftFromValues(draft.expected)
  return draft.cash === cash && draft.card === card && draft.note === note
}

export function isSameDay(a: TipDayValues | null, b: TipDayValues | null): boolean {
  if (!a || !b) return a === b
  return (
    a.cashAmount === b.cashAmount &&
    a.cardAmount === b.cardAmount &&
    a.isDayOff === b.isDayOff &&
    a.note === b.note
  )
}

export const isBlankDraft = ({ cash, card, note }: DayDraft) =>
  !cash.trim() && !card.trim() && !note.trim()

/** One empty field means zero; two empty fields are not a day without tips */
export function readDraft(
  draft: DayDraft
): { ok: true; values: TipDayValues } | { ok: false; problem: DraftProblem } {
  if (!draft.cash.trim() && !draft.card.trim()) return { ok: false, problem: 'EMPTY' }
  const cash = draft.cash.trim() ? parseAmount(draft.cash) : 0
  if (cash === null) return { ok: false, problem: 'INVALID_CASH' }
  const card = draft.card.trim() ? parseAmount(draft.card) : 0
  if (card === null) return { ok: false, problem: 'INVALID_CARD' }
  return {
    ok: true,
    values: {
      cashAmount: centsToAmount(cash),
      cardAmount: centsToAmount(card),
      isDayOff: false,
      note: draft.note.trim() || null,
    },
  }
}

/** The sum, shown while typing; null as long as it is not clear what would be saved */
export function draftTotal(draft: DayDraft): string | null {
  const read = readDraft(draft)
  return read.ok ? dayTotal(read.values) : null
}

export function dayTotal({ cashAmount, cardAmount }: TipDayValues): string {
  return centsToAmount(amountToCents(cashAmount) + amountToCents(cardAmount))
}

/**
 * Both amounts and notes together, for a day that was logged twice. Null when the
 * result would be too large for one day.
 */
export function addDayValues(current: TipDayValues, typed: TipDayValues): TipDayValues | null {
  const cash = amountToCents(current.cashAmount) + amountToCents(typed.cashAmount)
  const card = amountToCents(current.cardAmount) + amountToCents(typed.cardAmount)
  const note = [current.note, typed.note].filter(Boolean).join('\n') || null
  if (!isWithinLimit(cash) || !isWithinLimit(card)) return null
  if (note && note.length > MAX_NOTE_LENGTH) return null
  return {
    cashAmount: centsToAmount(cash),
    cardAmount: centsToAmount(card),
    isDayOff: false,
    note,
  }
}
