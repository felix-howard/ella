/**
 * Money rules for the tip log. Amounts travel as decimal strings or Decimal,
 * never as JavaScript numbers.
 */
import { Prisma } from '@ella/db'

export type TipAmount = string | Prisma.Decimal

export const MAX_TIP_AMOUNT = new Prisma.Decimal('9999.99')
const AMOUNT_PATTERN = /^\d{1,4}(\.\d{1,2})?$/

/** Returns null unless the value is 0-9,999.99 with at most two decimals */
export function parseTipAmount(value: TipAmount): Prisma.Decimal | null {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return AMOUNT_PATTERN.test(trimmed) ? new Prisma.Decimal(trimmed) : null
  }
  if (!Prisma.Decimal.isDecimal(value)) return null
  if (!value.isFinite() || (value.isNegative() && !value.isZero())) return null
  if (value.greaterThan(MAX_TIP_AMOUNT) || value.decimalPlaces() > 2) return null
  return value
}
