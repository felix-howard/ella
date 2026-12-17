/**
 * Transaction-scoped locks for tip writes. Order is always year, then day;
 * a phone lock is always taken before touching the TipLog rows on that phone.
 *
 * Entry writes share the year lock, so they run side by side. Anything that must
 * see a year standing still (locking or signing it) takes the year exclusively.
 */
import type { Prisma } from '@ella/db'
import type { WorkDate } from './tip-dates'

export async function lockTipYear(
  tx: Prisma.TransactionClient,
  tipLogId: string,
  year: number,
  mode: 'shared' | 'exclusive'
): Promise<void> {
  const key = `tip-year:${tipLogId}:${year}`
  if (mode === 'shared') {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${key}, 0))`
  } else {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
  }
}

/** Serializes everything that reads or changes the STOP status of a phone */
export async function lockTipPhone(
  tx: Prisma.TransactionClient,
  organizationId: string,
  phone: string
): Promise<void> {
  const key = `tip-phone:${organizationId}:${phone}`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
}

/** Serializes changes of one log and its salons. False when there is no such log. */
export async function lockTipLogRow(
  tx: Prisma.TransactionClient,
  organizationId: string,
  tipLogId: string
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "TipLog"
    WHERE "id" = ${tipLogId} AND "organizationId" = ${organizationId}
    FOR NO KEY UPDATE
  `
  return rows.length > 0
}

export async function lockTipDay(
  tx: Prisma.TransactionClient,
  workplaceId: string,
  workDate: WorkDate
): Promise<void> {
  const key = `tip-day:${workplaceId}:${workDate}`
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
}
