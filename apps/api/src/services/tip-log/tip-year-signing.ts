/**
 * The tech signs a year. Signing holds the year still, so a signature always belongs to
 * exactly the days that were on screen.
 */
import { randomUUID } from 'node:crypto'
import type { TipEntry, TipLog, TipYear } from '@ella/db'
import { MAX_SIGNED_NAME_LENGTH, MIN_SIGNED_NAME_LENGTH } from '@ella/shared/tip-log'
import { prisma } from '../../lib/db'
import { deleteFile, uploadFile } from '../storage'
import { localToday } from './tip-dates'
import { lockTipYear } from './tip-locks'
import { logTipLogActivity } from './tip-log-service'
import { readSignatureImage } from './tip-signature-image'
import { cleanText, textLength, truncateText } from './tip-text-input'
import { yearTotals } from './tip-totals'
import { readTipYear } from './tip-year-service'
import {
  clearYearSignature,
  isSignableYear,
  isYearOver,
  signatureOf,
  tipEntriesHash,
  type TipYearSignature,
} from './tip-year-signature'

const MAX_USER_AGENT_LENGTH = 500

export interface SignTipYearInput {
  year: number
  /** Of the days that were on screen */
  version: string
  signedName: string
  signaturePngDataUrl: string
  /** Signing before December 31: no more tips will come this year */
  hasStoppedWorking: boolean
  ipAddress: string | null
  userAgent: string | null
}

export type SignTipYearResult = {
  status:
    | 'SIGNED'
    /** A day was changed after the tech looked at the year */
    | 'CHANGED'
    | 'INVALID_YEAR'
    | 'YEAR_NOT_OVER'
    | 'NOTHING_TO_SIGN'
    | 'INVALID_SIGNED_NAME'
    | 'INVALID_SIGNATURE'
    /** The drawing could not be stored, so nothing is signed */
    | 'SIGNATURE_NOT_STORED'
}

const isAlreadySigned = (tipYear: TipYear | null, version: string) =>
  signatureOf(tipYear)?.signedEntriesHash === version

/** Private storage; the key is never given to the page */
async function storeDrawing(log: TipLog, year: number, drawing: Buffer): Promise<string | null> {
  const key = `clients/${log.clientId}/tip-log/signatures/${year}-${randomUUID()}.png`
  try {
    const { url } = await uploadFile(key, drawing, 'image/png')
    return url ? key : null
  } catch {
    return null
  }
}

/** Safe to repeat: the same days are signed once. A closed year can still be signed. */
export async function signTipYear(
  log: TipLog,
  input: SignTipYearInput,
  now: Date = new Date()
): Promise<SignTipYearResult> {
  const { year, version } = input
  const today = localToday(now, log.timezone)
  if (!isSignableYear(year, today)) return { status: 'INVALID_YEAR' }
  if (!isYearOver(year, today) && !input.hasStoppedWorking) return { status: 'YEAR_NOT_OVER' }
  const signedName = cleanText(input.signedName).replace(/\s+/g, ' ')
  const nameLength = textLength(signedName)
  if (nameLength < MIN_SIGNED_NAME_LENGTH || nameLength > MAX_SIGNED_NAME_LENGTH) {
    return { status: 'INVALID_SIGNED_NAME' }
  }

  /** Null when the days are still the ones that were on screen */
  const findProblem = (entries: TipEntry[]): SignTipYearResult | null => {
    if (tipEntriesHash(entries) !== version) return { status: 'CHANGED' }
    return yearTotals(entries, year).total.isZero() ? { status: 'NOTHING_TO_SIGN' } : null
  }

  // First without the lock, so that no drawing is stored for nothing
  const before = await readTipYear(prisma, log, year)
  const problemBefore = findProblem(before.entries)
  if (problemBefore) return problemBefore
  if (isAlreadySigned(before.tipYear, version)) return { status: 'SIGNED' }

  const drawing = await readSignatureImage(input.signaturePngDataUrl)
  if (!drawing) return { status: 'INVALID_SIGNATURE' }
  const signaturePngKey = await storeDrawing(log, year, drawing)
  if (!signaturePngKey) return { status: 'SIGNATURE_NOT_STORED' }

  // When this fails, the answer of the database may be lost although it did store the
  // signature. So the drawing stays: one too many is harmless, a missing one is not.
  const { status, isStored } = await prisma.$transaction(
    async (tx): Promise<SignTipYearResult & { isStored: boolean }> => {
      // Waits for saves in progress; later ones find the signature and clear it
      await lockTipYear(tx, log.id, year, 'exclusive')
      const { entries, tipYear } = await readTipYear(tx, log, year)
      const problem = findProblem(entries)
      if (problem) return { ...problem, isStored: false }
      if (isAlreadySigned(tipYear, version)) return { status: 'SIGNED', isStored: false }
      // Every change clears the signature, so there is none left here. Should that ever
      // fail, the old one goes to the history and is not overwritten.
      await clearYearSignature(tx, tipYear, { source: 'PORTAL', staffId: null })

      const { cash, card } = yearTotals(entries, year)
      const userAgent = input.userAgent && cleanText(input.userAgent)
      const signature = {
        signedName,
        signaturePngKey,
        signedAt: now,
        signerIpAddress: input.ipAddress,
        signerUserAgent: userAgent && truncateText(userAgent, MAX_USER_AGENT_LENGTH),
        signedCashTotal: cash,
        signedCardTotal: card,
        signedEntriesHash: version,
      } satisfies TipYearSignature
      await tx.tipYear.upsert({
        where: { tipLogId_year: { tipLogId: log.id, year } },
        create: { tipLogId: log.id, year, ...signature },
        update: signature,
      })
      return { status: 'SIGNED', isStored: true }
    }
  )
  if (isStored) {
    await logTipLogActivity(log, { type: 'TECH' }, 'YEAR_SIGNED', 'Signed a tip log year', {
      year,
      isYearOver: isYearOver(year, today),
    })
  } else {
    await deleteFile(signaturePngKey)
  }
  return { status }
}
