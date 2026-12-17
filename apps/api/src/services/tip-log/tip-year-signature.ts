/**
 * The signature of a tech under one year of the tip log. It belongs to the exact days
 * that were signed: the hash names them, and any later change moves the signature to
 * the history.
 */
import { createHash } from 'node:crypto'
import type { Prisma, TipEntry, TipSource, TipYear } from '@ella/db'
import { localToday, workDateFromDb, yearOf, type WorkDate } from './tip-dates'

/** Earlier years were kept in the Excel files of the office; here they are not complete */
export const FIRST_SIGNED_YEAR = 2027

type SignedDay = Pick<
  TipEntry,
  'workDate' | 'workplaceId' | 'cashAmount' | 'cardAmount' | 'isDayOff' | 'note'
>

/** Changes with every value of every day */
export function tipEntriesHash(entries: SignedDay[]): string {
  const days = entries
    .map((entry) =>
      JSON.stringify([
        workDateFromDb(entry.workDate),
        entry.workplaceId,
        entry.cashAmount.toFixed(2),
        entry.cardAmount.toFixed(2),
        entry.isDayOff,
        entry.note,
      ])
    )
    // Starts with the date, so this is the order of the days
    .sort()
  return createHash('sha256').update(days.join('\n')).digest('hex')
}

export interface TipYearSignature {
  signedName: string
  signaturePngKey: string
  signedAt: Date
  signerIpAddress: string | null
  signerUserAgent: string | null
  signedCashTotal: Prisma.Decimal
  signedCardTotal: Prisma.Decimal
  signedEntriesHash: string
}

/** Null when the year is not signed (any more) */
export function signatureOf(tipYear: TipYear | null): TipYearSignature | null {
  if (!tipYear) return null
  const { signedName, signaturePngKey, signedAt, signedCashTotal, signedCardTotal } = tipYear
  const { signedEntriesHash, signerIpAddress, signerUserAgent } = tipYear
  if (
    signedName === null ||
    signaturePngKey === null ||
    signedAt === null ||
    signedCashTotal === null ||
    signedCardTotal === null ||
    signedEntriesHash === null
  ) {
    return null
  }
  return {
    signedName,
    signaturePngKey,
    signedAt,
    signerIpAddress,
    signerUserAgent,
    signedCashTotal,
    signedCardTotal,
    signedEntriesHash,
  }
}

const NO_SIGNATURE = {
  signedName: null,
  signaturePngKey: null,
  signedAt: null,
  signerIpAddress: null,
  signerUserAgent: null,
  signedCashTotal: null,
  signedCardTotal: null,
  signedEntriesHash: null,
} satisfies Prisma.TipYearUncheckedUpdateInput

/**
 * Moves the signature to the history. `tipYear` was read while holding the lock of the
 * year, so the signature cannot be a newer one by now. Two days changed at the same
 * time share that lock: only the first one finds the signature still there.
 */
export async function clearYearSignature(
  tx: Prisma.TransactionClient,
  tipYear: TipYear | null,
  by: { source: TipSource; staffId: string | null }
): Promise<void> {
  const signature = signatureOf(tipYear)
  if (!tipYear || !signature) return
  const { count } = await tx.tipYear.updateMany({
    where: { id: tipYear.id, signedAt: { not: null } },
    data: NO_SIGNATURE,
  })
  if (count === 0) return
  await tx.tipYearFormerSignature.create({
    data: {
      ...signature,
      tipYearId: tipYear.id,
      clearedAt: new Date(),
      clearedSource: by.source,
      clearedByStaffId: by.staffId,
    },
  })
}

/** From December 31 on: that day can be the last one of work */
export const isYearOver = (year: number, today: WorkDate) => today >= `${year}-12-31`

/** This year and the last one, the years the tech can still change */
export function isSignableYear(year: number, today: WorkDate): boolean {
  const thisYear = yearOf(today)
  return year >= FIRST_SIGNED_YEAR && (year === thisYear || year === thisYear - 1)
}

export interface TipPageSignature {
  year: number
  /** Until then only a tech who no longer works can sign */
  isYearOver: boolean
  signedName: string | null
  signedOn: WorkDate | null
  /** Was signed, and changed afterwards */
  isOutdated: boolean
}

/** Years with tips the tech can sign, or has signed; latest first */
export function pageSignatures(
  yearsWithTips: Set<number>,
  tipYears: (Pick<TipYear, 'year' | 'signedName' | 'signedAt'> & {
    _count: { formerSignatures: number }
  })[],
  { timezone, now }: { timezone: string; now: Date }
): TipPageSignature[] {
  const today = localToday(now, timezone)
  return [...yearsWithTips]
    .filter((year) => isSignableYear(year, today))
    .sort((a, b) => b - a)
    .map((year) => {
      const tipYear = tipYears.find((item) => item.year === year)
      const signedAt = tipYear?.signedAt ?? null
      return {
        year,
        isYearOver: isYearOver(year, today),
        signedName: signedAt ? (tipYear?.signedName ?? null) : null,
        signedOn: signedAt ? localToday(signedAt, timezone) : null,
        isOutdated: !signedAt && (tipYear?._count.formerSignatures ?? 0) > 0,
      }
    })
}
