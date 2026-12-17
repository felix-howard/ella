/**
 * Closing a year of a tip log. Nobody can change a closed year: not the tech, not staff.
 * Closing and reopening change no day, so a signature stays valid; the first change after
 * reopening clears it.
 */
import { prisma } from '../../lib/db'
import { localToday, yearOf } from './tip-dates'
import { lockTipYear } from './tip-locks'
import { logTipLogActivity } from './tip-log-service'

export type TipYearLockResult =
  | { status: 'UPDATED' }
  | { status: 'NOT_FOUND' }
  | { status: 'REJECTED'; code: 'INVALID_YEAR' }

export async function setTipYearLock(input: {
  organizationId: string
  tipLogId: string
  staffId: string
  year: number
  isLocked: boolean
  now?: Date
}): Promise<TipYearLockResult> {
  const { organizationId, tipLogId, staffId, year, isLocked, now = new Date() } = input
  const tipLog = await prisma.tipLog.findFirst({ where: { id: tipLogId, organizationId } })
  if (!tipLog) return { status: 'NOT_FOUND' }

  const thisYear = yearOf(localToday(now, tipLog.timezone))
  // Older years can no longer be changed anyway, later ones have not started
  if (isLocked && (year > thisYear || year < thisYear - 1)) {
    return { status: 'REJECTED', code: 'INVALID_YEAR' }
  }

  const hasChanged = await prisma.$transaction(async (tx) => {
    // Waits for saves in progress; later ones see the lock
    await lockTipYear(tx, tipLogId, year, 'exclusive')
    const tipYear = await tx.tipYear.findUnique({ where: { tipLogId_year: { tipLogId, year } } })
    if (Boolean(tipYear?.lockedAt) === isLocked) return false
    const lock = isLocked
      ? { lockedAt: new Date(), lockedById: staffId }
      : { lockedAt: null, lockedById: null }
    await tx.tipYear.upsert({
      where: { tipLogId_year: { tipLogId, year } },
      create: { tipLogId, year, ...lock },
      update: lock,
    })
    return true
  })
  if (hasChanged) {
    await logTipLogActivity(
      tipLog,
      { type: 'STAFF', staffId },
      isLocked ? 'YEAR_LOCKED' : 'YEAR_UNLOCKED',
      isLocked ? 'Closed a tip log year' : 'Reopened a tip log year',
      { year }
    )
  }
  return { status: 'UPDATED' }
}
