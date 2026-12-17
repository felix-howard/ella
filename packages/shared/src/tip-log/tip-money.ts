/** Tip amounts as whole cents, so that sums on the page are exact */

const MAX_CENTS = 999_999

/**
 * Reads what was typed: "45", "45.5", "$1,200". A phone set to Vietnamese has a
 * comma on the number keys instead of a dot, so "45,50" is 45.50. Null when it is
 * not an amount from 0 to 9,999.99, or could mean two things ("1.200").
 */
export function parseAmount(input: string): number | null {
  // Only around the number: "45 30" is cash and card in one field, not 4,530
  const typed = input.trim().replace(/^\$\s*/, '')
  const text = /^\d,\d{3}(\.\d{0,2})?$/.test(typed)
    ? typed.replace(',', '')
    : typed.replace(/^(\d*),(\d{0,2})$/, '$1.$2')
  const match = /^(\d{0,4})(?:\.(\d{0,2}))?$/.exec(text)
  if (!match) return null
  const [, dollars, decimals = ''] = match
  if (!dollars && !decimals) return null
  return Number(dollars || 0) * 100 + Number(decimals.padEnd(2, '0'))
}

/** 4550 -> "45.50", the form the API uses */
export function centsToAmount(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

/** "45.50" -> 4550 */
export function amountToCents(amount: string): number {
  const [dollars, decimals = ''] = amount.split('.')
  return Number(dollars) * 100 + Number(decimals.padEnd(2, '0'))
}

export function isWithinLimit(cents: number): boolean {
  return cents <= MAX_CENTS
}

/** "1234.50" -> "1,234.50" */
export function formatAmount(amount: string): string {
  const [dollars, decimals = ''] = amount.split('.')
  return `${dollars.replace(/\B(?=(\d{3})+$)/g, ',')}.${decimals.padEnd(2, '0')}`
}

/** "1234.50" -> "$1,234.50" */
export function formatMoney(amount: string): string {
  return `$${formatAmount(amount)}`
}

/** "45.00" -> "45", "45.50" stays: how a saved amount appears in an input */
export function amountToInput(amount: string): string {
  return amount.replace(/\.00$/, '')
}
