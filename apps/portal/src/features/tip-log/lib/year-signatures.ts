/** Which year waits for a signature, and which one has it */
import type { TipPageData, TipYearSignature } from './tip-api'

export const SIGNATURE_SECTION_ID = 'tip-sign'

export const isSigned = ({ signedName }: TipYearSignature) => signedName !== null

/** Years that are over come first: they are the ones to sign now */
export const signaturesInOrder = ({ signatures }: Pick<TipPageData, 'signatures'>) =>
  [...signatures].sort((a, b) => Number(b.isYearOver) - Number(a.isYearOver) || b.year - a.year)

/**
 * The year to ask about at the top of the page. Not on December 31 yet, when the tips of
 * that evening are still to come, unless it was signed before and then changed.
 */
export const yearToAskFor = (data: Pick<TipPageData, 'signatures' | 'logDate'>) =>
  signaturesInOrder(data).find(
    (item) => !isSigned(item) && (item.isOutdated || data.logDate > `${item.year}-12-31`)
  )

/** Changing a day of such a year makes the signature count no more */
export const isSignedYear = ({ signatures }: Pick<TipPageData, 'signatures'>, year: number) =>
  signatures.some((item) => item.year === year && isSigned(item))
