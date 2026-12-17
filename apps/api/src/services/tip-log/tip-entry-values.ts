/**
 * The values of one tip day: how a save combines with what is already there,
 * and how they are written to history.
 */
import type { Prisma, TipEntry } from '@ella/db'
import { MAX_TIP_AMOUNT } from './tip-amounts'
import { textLength } from './tip-text-input'

export const MAX_TIP_NOTE_LENGTH = 500

export interface TipEntryValues {
  cashAmount: Prisma.Decimal
  cardAmount: Prisma.Decimal
  isDayOff: boolean
  note: string | null
}

/** A requested change. `note` undefined keeps the current note, null clears it. */
export type TipEntryChange = Omit<TipEntryValues, 'note'> & { note?: string | null }

/** History form of the values; amounts are exact strings such as "45.00" */
export type TipEntrySnapshot = {
  cashAmount: string
  cardAmount: string
  isDayOff: boolean
  note: string | null
}

/**
 * - `create`: only for a day that has nothing yet; a different existing entry is a conflict
 * - `replace`: the new values win
 * - `add`: amounts go on top of the existing ones
 */
export type TipSaveMode = 'create' | 'replace' | 'add'

export function toSnapshot(values: TipEntryValues): TipEntrySnapshot {
  return {
    cashAmount: values.cashAmount.toFixed(2),
    cardAmount: values.cardAmount.toFixed(2),
    isDayOff: values.isDayOff,
    note: values.note,
  }
}

export function sameValues(a: TipEntryValues, b: TipEntryValues): boolean {
  return (
    a.cashAmount.equals(b.cashAmount) &&
    a.cardAmount.equals(b.cardAmount) &&
    a.isDayOff === b.isDayOff &&
    a.note === b.note
  )
}

/** Whether the day still holds what someone was shown; null means it was empty */
export function matchesSnapshot(
  existing: TipEntryValues | null,
  shown: TipEntrySnapshot | null
): boolean {
  if (!existing || !shown) return !existing && !shown
  const current = toSnapshot(existing)
  return (
    current.cashAmount === shown.cashAmount &&
    current.cardAmount === shown.cardAmount &&
    current.isDayOff === shown.isDayOff &&
    current.note === shown.note
  )
}

export type CombinedValues =
  | { ok: true; values: TipEntryValues }
  | { ok: false; code: 'INVALID_AMOUNT' | 'NOTE_TOO_LONG' }

/** Values the day will hold after applying `change` on top of `existing` */
export function combineValues(
  mode: TipSaveMode,
  existing: TipEntry | null,
  change: TipEntryChange
): CombinedValues {
  let values: TipEntryValues = {
    ...change,
    note: change.note === undefined ? (existing?.note ?? null) : change.note,
  }

  if (mode === 'add' && existing) {
    values = {
      cashAmount: existing.cashAmount.plus(change.cashAmount),
      cardAmount: existing.cardAmount.plus(change.cardAmount),
      isDayOff: change.isDayOff,
      // Adding never loses the earlier note
      note: [existing.note, change.note].filter(Boolean).join('\n') || null,
    }
  }

  if (
    values.cashAmount.greaterThan(MAX_TIP_AMOUNT) ||
    values.cardAmount.greaterThan(MAX_TIP_AMOUNT)
  ) {
    return { ok: false, code: 'INVALID_AMOUNT' }
  }
  if (values.note && textLength(values.note) > MAX_TIP_NOTE_LENGTH) {
    return { ok: false, code: 'NOTE_TOO_LONG' }
  }
  return { ok: true, values }
}
