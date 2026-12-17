/**
 * STOP and START for tip texts.
 *
 * The opt-out is recorded per phone number, then copied to every tip log on that
 * phone so that sending code can filter on `TipLog.optedOutAt` alone.
 * Always change it here; never write `optedOutAt` directly.
 */
import type { Prisma } from '@ella/db'
import { prisma } from '../../lib/db'
import { lockTipPhone } from './tip-locks'

interface TipPhone {
  organizationId: string
  /** E.164 */
  phone: string
}

/** No more tip texts to this phone. Keeps and returns the first time when repeated. */
export async function recordTipOptOut({ organizationId, phone }: TipPhone): Promise<Date> {
  return prisma.$transaction(async (tx) => {
    await lockTipPhone(tx, organizationId, phone)
    const { optedOutAt } = await tx.tipPhoneOptOut.upsert({
      where: { organizationId_phone: { organizationId, phone } },
      create: { organizationId, phone, optedOutAt: new Date() },
      update: {},
    })
    await tx.tipLog.updateMany({ where: { organizationId, phone }, data: { optedOutAt } })
    return optedOutAt
  })
}

/** The person texted START from this phone */
export async function clearTipOptOut({ organizationId, phone }: TipPhone): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockTipPhone(tx, organizationId, phone)
    await tx.tipPhoneOptOut.deleteMany({ where: { organizationId, phone } })
    await tx.tipLog.updateMany({ where: { organizationId, phone }, data: { optedOutAt: null } })
  })
}

/**
 * STOP status of a phone that is about to be put on a tip log. Holds the phone
 * lock until the transaction ends, so a STOP arriving meanwhile is not missed.
 */
export async function lockAndReadTipOptOut(
  tx: Prisma.TransactionClient,
  { organizationId, phone }: TipPhone
): Promise<Date | null> {
  await lockTipPhone(tx, organizationId, phone)
  const optOut = await tx.tipPhoneOptOut.findUnique({
    where: { organizationId_phone: { organizationId, phone } },
    select: { optedOutAt: true },
  })
  return optOut?.optedOutAt ?? null
}
